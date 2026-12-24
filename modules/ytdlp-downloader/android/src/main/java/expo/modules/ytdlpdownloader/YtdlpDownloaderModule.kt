package expo.modules.ytdlpdownloader

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

class YtdlpDownloaderModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val executor = Executors.newCachedThreadPool()
  private val initLock = Any()
  @Volatile
  private var initialized = false
  @Volatile
  private var pendingLoginPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("YtdlpDownloader")

    Events("onDownloadProgress")

    OnDestroy {
      try {
        executor.shutdownNow()
      } catch (_: Throwable) {
      }
      pendingLoginPromise = null
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == LOGIN_REQUEST_CODE) {
        val promise = pendingLoginPromise
        pendingLoginPromise = null
        val appCtx = appContext.reactContext?.applicationContext
        if (appCtx != null) {
          CookieSyncManager.syncFromWebView(appCtx)
          promise?.resolve(CookieSyncManager.getConnectedPlatformsMap(appCtx))
        } else {
          promise?.resolve(emptyMap<String, Boolean>())
        }
      }
    }

    AsyncFunction("getConnectedPlatforms") { promise: Promise ->
      try {
        val appCtx = context.applicationContext
        promise.resolve(CookieSyncManager.getConnectedPlatformsMap(appCtx))
      } catch (_: Throwable) {
        promise.resolve(emptyMap<String, Boolean>())
      }
    }

    AsyncFunction("disconnectPlatform") { platform: String, promise: Promise ->
      try {
        val appCtx = context.applicationContext
        promise.resolve(CookieSyncManager.clearPlatform(appCtx, platform))
      } catch (t: Throwable) {
        promise.reject("YTDLP_COOKIE_ERROR", t.message ?: "تعذّر إلغاء ربط المنصة.", t)
      }
    }

    AsyncFunction("openPlatformLogin") { platform: String, promise: Promise ->
      val activity = appContext.activityProvider?.currentActivity
      if (activity == null) {
        promise.reject("YTDLP_ACTIVITY_ERROR", "تعذّر فتح شاشة تسجيل الدخول الآن.", null)
        return@AsyncFunction
      }
      Handler(Looper.getMainLooper()).post {
        try {
          pendingLoginPromise?.resolve(CookieSyncManager.getConnectedPlatformsMap(activity.applicationContext))
          pendingLoginPromise = promise
          val intent = Intent(activity, PlatformLoginActivity::class.java).apply {
            putExtra(PlatformLoginActivity.EXTRA_PLATFORM, platform)
          }
          activity.startActivityForResult(intent, LOGIN_REQUEST_CODE)
        } catch (t: Throwable) {
          pendingLoginPromise = null
          promise.reject("YTDLP_LOGIN_ERROR", t.message ?: "تعذّر فتح نافذة تسجيل الدخول.", t)
        }
      }
    }

    AsyncFunction("getEngineVersion") { promise: Promise ->
      if (!initialized) {
        promise.resolve("")
        return@AsyncFunction
      }
      executor.execute {
        try {
          val appCtx = appContext.reactContext?.applicationContext
          val version = if (appCtx != null) {
            YoutubeDL.getInstance().version(appCtx) ?: ""
          } else {
            ""
          }
          promise.resolve(version)
        } catch (_: Throwable) {
          promise.resolve("")
        }
      }
    }

    AsyncFunction("updateEngine") { channel: String, promise: Promise ->
      executor.execute {
        try {
          ensureInitialized()
          val updateChannel = if (channel.equals("nightly", ignoreCase = true)) {
            YoutubeDL.UpdateChannel.NIGHTLY
          } else {
            YoutubeDL.UpdateChannel.STABLE
          }
          val status = YoutubeDL.getInstance().updateYoutubeDL(context.applicationContext, updateChannel)
          val version = YoutubeDL.getInstance().version(context.applicationContext) ?: ""
          promise.resolve(
            mapOf(
              "status" to (status?.name ?: "DONE"),
              "version" to version
            )
          )
        } catch (t: Throwable) {
          promise.reject("YTDLP_UPDATE_ERROR", friendlyError(t), t)
        }
      }
    }

    AsyncFunction("inspectVideo") { rawUrl: String, promise: Promise ->
      executor.execute {
        try {
          ensureInitialized()
          val appCtx = context.applicationContext
          val cookieFile = CookieSyncManager.syncFromWebView(appCtx)
          val resolvedUrl = cleanSocialUrl(resolveShareRedirectIfNeeded(rawUrl.trim()))

          val mapped = try {
            val info = fetchInfoWithFallbacks(resolvedUrl, cookieFile)
            val heights = (info.formats ?: emptyList())
              .filter { f -> f.vcodec != "none" && f.height > 0 }
              .map { it.height }
              .distinct()
              .sortedDescending()
            mapOf(
              "title" to (info.title?.takeIf { it.isNotBlank() } ?: "فيديو"),
              "duration" to info.duration.toDouble(),
              "thumbnail" to (info.thumbnail ?: ""),
              "uploader" to (info.uploader ?: ""),
              "extractor" to (info.extractorKey ?: info.extractor ?: ""),
              "resolvedUrl" to resolvedUrl,
              "heights" to heights
            )
          } catch (primaryErr: Throwable) {
            when {
              isTikTokUrl(resolvedUrl) -> tryTikWmInspectFallback(resolvedUrl) ?: throw primaryErr
              isInstagramUrl(resolvedUrl) -> tryInstagramEmbedInspectFallback(resolvedUrl) ?: throw primaryErr
              else -> throw primaryErr
            }
          }

          promise.resolve(mapped)
        } catch (t: Throwable) {
          promise.reject("YTDLP_INSPECT_ERROR", friendlyError(t), t)
        }
      }
    }

    AsyncFunction("downloadVideo") { rawUrl: String, quality: String, outputDir: String, processId: String, promise: Promise ->
      executor.execute {
        try {
          ensureInitialized()
          val appCtx = context.applicationContext
          val cookieFile = CookieSyncManager.syncFromWebView(appCtx)

          val dirPath = outputDir.removePrefix("file://").trimEnd('/')
          val dir = File(dirPath)
          if (!dir.exists()) dir.mkdirs()

          cleanupProcessFiles(dir, processId)

          val resolvedUrl = cleanSocialUrl(resolveShareRedirectIfNeeded(rawUrl.trim()))
          val outputTemplate = File(dir, "$processId.%(ext)s").absolutePath

          val outputFile = try {
            val response = executeDownloadWithFallbacks(resolvedUrl, quality, outputTemplate, processId, cookieFile)
            findOutputFile(dir, processId, response.out)
          } catch (primaryErr: Throwable) {
            if (isCancelledError(primaryErr)) throw primaryErr
            cleanupProcessFiles(dir, processId)
            when {
              isTikTokUrl(resolvedUrl) -> tryTikWmDownloadFallback(resolvedUrl, quality, dir, processId) ?: throw primaryErr
              isInstagramUrl(resolvedUrl) -> tryInstagramEmbedDownloadFallback(resolvedUrl, dir, processId) ?: throw primaryErr
              else -> throw primaryErr
            }
          }

          if (outputFile == null || !outputFile.exists() || outputFile.length() <= 0L) {
            throw IllegalStateException("لم يكتمل حفظ ملف الفيديو على الهاتف. جرّب جودة أخرى أو حدّث محرك التحميل.")
          }

          promise.resolve(
            mapOf(
              "filePath" to "file://${outputFile.absolutePath}",
              "filename" to outputFile.name,
              "extension" to outputFile.extension.lowercase(),
              "size" to outputFile.length().toDouble()
            )
          )
        } catch (t: Throwable) {
          try {
            val dirPath = outputDir.removePrefix("file://").trimEnd('/')
            cleanupProcessFiles(File(dirPath), processId)
          } catch (_: Throwable) {
          }
          promise.reject("YTDLP_DOWNLOAD_ERROR", friendlyError(t), t)
        }
      }
    }

    AsyncFunction("cancelDownload") { processId: String, promise: Promise ->
      try {
        val stopped = YoutubeDL.getInstance().destroyProcessById(processId)
        promise.resolve(stopped)
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }

    AsyncFunction("getClipboardText") { promise: Promise ->
      Handler(Looper.getMainLooper()).post {
        try {
          val ctx = appContext.reactContext
          val clipboard = ctx?.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
          val clip = clipboard?.primaryClip
          val text = if (ctx != null && clip != null && clip.itemCount > 0) {
            clip.getItemAt(0).coerceToText(ctx)?.toString()?.trim() ?: ""
          } else {
            ""
          }
          promise.resolve(text)
        } catch (_: Throwable) {
          promise.resolve("")
        }
      }
    }
  }

  private fun getAppVersionCode(appCtx: Context): Long {
    return try {
      val info = appCtx.packageManager.getPackageInfo(appCtx.packageName, 0)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    } catch (_: Throwable) {
      0L
    }
  }

  private fun syncBundledYtdlpIfUpgraded(appCtx: Context) {
    try {
      val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val currentCode = getAppVersionCode(appCtx)
      val syncedCode = prefs.getLong(KEY_SYNCED_VERSION_CODE, -1L)
      if (currentCode > 0 && syncedCode == currentCode) return

      val ytdlpDir = File(File(appCtx.noBackupFilesDir, YoutubeDL.baseName), YoutubeDL.ytdlpDirName)
      if (!ytdlpDir.exists()) ytdlpDir.mkdirs()
      val ytdlpBinary = File(ytdlpDir, YoutubeDL.ytdlpBin)
      val resId = appCtx.resources.getIdentifier("ytdlp", "raw", appCtx.packageName)
      if (resId != 0) {
        appCtx.resources.openRawResource(resId).use { input ->
          FileOutputStream(ytdlpBinary, false).use { out ->
            input.copyTo(out)
          }
        }
        ytdlpBinary.setExecutable(true)
        prefs.edit().putLong(KEY_SYNCED_VERSION_CODE, currentCode).apply()
      }
    } catch (_: Throwable) {
    }
  }

  private fun maybeAutoUpdateYtdlp(appCtx: Context) {
    try {
      val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val lastAttempt = prefs.getLong(KEY_LAST_AUTO_UPDATE_MS, 0L)
      val now = System.currentTimeMillis()
      if (now - lastAttempt < 12 * 3600 * 1000L) return

      val currentVersion = YoutubeDL.getInstance().version(appCtx) ?: ""
      val needsFreshUpdate = currentVersion.isBlank() || currentVersion.startsWith("2025.") || currentVersion < "2026.12"
      if (!needsFreshUpdate) return

      prefs.edit().putLong(KEY_LAST_AUTO_UPDATE_MS, now).apply()
      YoutubeDL.getInstance().updateYoutubeDL(appCtx, YoutubeDL.UpdateChannel.STABLE)
    } catch (_: Throwable) {
    }
  }

  private fun ensureInitialized() {
    if (initialized) return
    synchronized(initLock) {
      if (initialized) return
      val appCtx = context.applicationContext
      syncBundledYtdlpIfUpgraded(appCtx)
      try {
        YoutubeDL.getInstance().init(appCtx)
      } catch (t: Throwable) {
        val msg = t.message?.lowercase() ?: ""
        if ("already" !in msg && "exist" !in msg) throw t
      }
      try {
        FFmpeg.getInstance().init(appCtx)
      } catch (_: Throwable) {
        // Basic downloads without muxing/transcoding can still proceed
      }
      maybeAutoUpdateYtdlp(appCtx)
      initialized = true
    }
  }

  private fun isYouTubeUrl(url: String): Boolean {
    val lower = url.lowercase()
    return "youtube.com" in lower || "youtu.be" in lower || "youtube-nocookie.com" in lower
  }

  private fun isTikTokUrl(url: String): Boolean {
    val lower = url.lowercase()
    return "tiktok.com" in lower
  }

  private fun isInstagramUrl(url: String): Boolean {
    val lower = url.lowercase()
    return "instagram.com" in lower || "instagr.am" in lower
  }

  private fun fetchInfoWithFallbacks(url: String, cookieFile: File) = try {
    YoutubeDL.getInstance().getInfo(buildInfoRequest(url, null, cookieFile, clearCache = false))
  } catch (firstError: Throwable) {
    if (isYouTubeUrl(url)) {
      try {
        YoutubeDL.getInstance().getInfo(
          buildInfoRequest(url, "youtube:player_client=android_vr", cookieFile, clearCache = true)
        )
      } catch (_: Throwable) {
        YoutubeDL.getInstance().getInfo(
          buildInfoRequest(url, "youtube:player_client=mweb,tv_simply", cookieFile, clearCache = true)
        )
      }
    } else {
      throw firstError
    }
  }

  private fun buildInfoRequest(
    url: String,
    extractorArgs: String?,
    cookieFile: File,
    clearCache: Boolean
  ): YoutubeDLRequest {
    return YoutubeDLRequest(url).apply {
      addOption("--no-playlist")
      addOption("--no-warnings")
      addOption("--cookies", cookieFile.absolutePath)
      addOption("--socket-timeout", "15")
      if (clearCache) {
        addOption("--rm-cache-dir")
      }
      if (isYouTubeUrl(url)) {
        addOption("--remote-components", "ejs:github")
      }
      if (isTikTokUrl(url)) {
        addOption("--add-header", "Referer:https://www.tiktok.com/")
      }
      if (!extractorArgs.isNullOrBlank()) {
        addOption("--extractor-args", extractorArgs)
      }
    }
  }

  private fun emitProgress(processId: String, progress: Float, etaInSeconds: Long, line: String) {
    try {
      sendEvent(
        "onDownloadProgress",
        mapOf(
          "processId" to processId,
          "progress" to progress.toDouble(),
          "etaSeconds" to etaInSeconds.toDouble(),
          "line" to line
        )
      )
    } catch (_: Throwable) {
    }
  }

  private fun executeDownloadWithFallbacks(
    url: String,
    quality: String,
    outputTemplate: String,
    processId: String,
    cookieFile: File
  ) = try {
    val req = buildDownloadRequest(url, quality, outputTemplate, null, cookieFile, clearCache = false)
    YoutubeDL.getInstance().execute(req, processId) { progress, etaInSeconds, line ->
      emitProgress(processId, progress, etaInSeconds, line)
    }
  } catch (firstError: Throwable) {
    if (isYouTubeUrl(url) && !isCancelledError(firstError)) {
      val fallbackFormat = if (quality == "audio-mp3" || quality == "audio-m4a") quality else "fallback-mp4"
      try {
        val retryVr = buildDownloadRequest(
          url,
          quality,
          outputTemplate,
          "youtube:player_client=android_vr",
          cookieFile,
          clearCache = true
        )
        YoutubeDL.getInstance().execute(retryVr, processId) { progress, etaInSeconds, line ->
          emitProgress(processId, progress, etaInSeconds, line)
        }
      } catch (vrError: Throwable) {
        if (isCancelledError(vrError)) throw vrError
        try {
          val retryMweb = buildDownloadRequest(
            url,
            quality,
            outputTemplate,
            "youtube:player_client=mweb,tv_simply",
            cookieFile,
            clearCache = true
          )
          YoutubeDL.getInstance().execute(retryMweb, processId) { progress, etaInSeconds, line ->
            emitProgress(processId, progress, etaInSeconds, line)
          }
        } catch (mwebError: Throwable) {
          if (isCancelledError(mwebError)) throw mwebError
          val retryCompat = buildDownloadRequest(
            url,
            fallbackFormat,
            outputTemplate,
            "youtube:player_client=default,-ios",
            cookieFile,
            clearCache = true
          )
          YoutubeDL.getInstance().execute(retryCompat, processId) { progress, etaInSeconds, line ->
            emitProgress(processId, progress, etaInSeconds, line)
          }
        }
      }
    } else {
      throw firstError
    }
  }

  private fun buildDownloadRequest(
    url: String,
    quality: String,
    outputTemplate: String,
    extractorArgs: String?,
    cookieFile: File,
    clearCache: Boolean
  ): YoutubeDLRequest {
    return YoutubeDLRequest(url).apply {
      addOption("--no-playlist")
      addOption("--no-warnings")
      addOption("--no-mtime")
      addOption("--cookies", cookieFile.absolutePath)
      addOption("--socket-timeout", "20")
      addOption("--retries", "3")
      addOption("--fragment-retries", "3")
      addOption("--print", "after_move:filepath")
      addOption("-o", outputTemplate)

      if (clearCache) {
        addOption("--rm-cache-dir")
      }
      if (isYouTubeUrl(url)) {
        addOption("--remote-components", "ejs:github")
      }
      if (isTikTokUrl(url)) {
        addOption("--add-header", "Referer:https://www.tiktok.com/")
      }

      when (quality) {
        "audio-mp3" -> {
          addOption("-x")
          addOption("--audio-format", "mp3")
          addOption("--audio-quality", "0")
        }
        "audio-m4a" -> {
          addOption("-x")
          addOption("--audio-format", "m4a")
          addOption("--audio-quality", "0")
        }
        "fallback-mp4" -> {
          addOption("-f", "18/best[ext=mp4]/best")
        }
        "360", "480", "720", "1080", "1440", "2160" -> {
          if (isTikTokUrl(url)) {
            addOption(
              "-f",
              "best[format_id!*=download][height<=$quality][vcodec^=avc]/best[format_id!*=download][height<=$quality]/best[format_id!*=download][vcodec^=avc]/best[format_id!*=download]/best"
            )
          } else {
            addOption(
              "-f",
              "bestvideo[height<=$quality][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=$quality]+bestaudio/best[height<=$quality][ext=mp4]/best[height<=$quality]/best"
            )
            addOption("--merge-output-format", "mp4")
          }
        }
        else -> {
          if (isTikTokUrl(url)) {
            addOption("-f", "best[format_id!*=download][vcodec^=avc]/best[format_id!*=download]/best")
          } else {
            addOption(
              "-f",
              "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best"
            )
            addOption("--merge-output-format", "mp4")
          }
        }
      }

      if (!extractorArgs.isNullOrBlank()) {
        addOption("--extractor-args", extractorArgs)
      }
    }
  }

  private fun fetchTikWmJson(videoUrl: String): JSONObject? {
    val encoded = URLEncoder.encode(videoUrl, "UTF-8")
    val conn = (URL("https://www.tikwm.com/api/?url=$encoded&hd=1").openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 20_000
      requestMethod = "GET"
      setRequestProperty("User-Agent", MOBILE_USER_AGENT)
    }
    return try {
      if (conn.responseCode !in 200..299) return null
      val body = conn.inputStream.bufferedReader().use { it.readText() }
      val root = JSONObject(body)
      if (root.optInt("code", -1) != 0) return null
      root.optJSONObject("data")
    } catch (_: Throwable) {
      null
    } finally {
      conn.disconnect()
    }
  }

  private fun tryTikWmInspectFallback(videoUrl: String): Map<String, Any>? {
    val data = fetchTikWmJson(videoUrl) ?: return null
    val play = data.optString("hdplay").ifBlank { data.optString("play") }
    if (play.isBlank()) return null
    val author = data.optJSONObject("author")
    return mapOf(
      "title" to data.optString("title").ifBlank { "فيديو TikTok" },
      "duration" to data.optDouble("duration", 0.0),
      "thumbnail" to data.optString("cover", ""),
      "uploader" to (author?.optString("nickname")?.ifBlank { author.optString("unique_id") } ?: ""),
      "extractor" to "tiktok-fallback",
      "resolvedUrl" to videoUrl,
      "heights" to listOf(1080, 720, 480)
    )
  }

  private fun tryTikWmDownloadFallback(videoUrl: String, quality: String, dir: File, processId: String): File? {
    val data = fetchTikWmJson(videoUrl) ?: return null
    val isAudio = quality == "audio-mp3" || quality == "audio-m4a"
    val directUrl = when {
      isAudio -> data.optString("music").ifBlank { data.optString("play") }
      quality == "360" || quality == "480" -> data.optString("play").ifBlank { data.optString("hdplay") }
      else -> data.optString("hdplay").ifBlank { data.optString("play") }
    }
    if (directUrl.isBlank()) return null
    val ext = if (isAudio && directUrl.contains(".mp3", ignoreCase = true)) "mp3" else if (isAudio) "m4a" else "mp4"
    val target = File(dir, "$processId.$ext")
    return downloadDirectStream(directUrl, target, processId, "https://www.tiktok.com/")
  }

  private fun extractInstagramEmbedInfo(videoUrl: String): Pair<String, String?>? {
    val match = Regex("""instagram\.com/(reel|reels|p|tv)/([A-Za-z0-9_-]+)""", RegexOption.IGNORE_CASE).find(videoUrl)
      ?: return null
    val type = match.groupValues[1].lowercase().let { if (it == "reels") "reel" else it }
    val code = match.groupValues[2]
    val embedUrl = "https://www.instagram.com/$type/$code/embed/captioned/"
    val conn = (URL(embedUrl).openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 15_000
      requestMethod = "GET"
      setRequestProperty("User-Agent", DESKTOP_USER_AGENT)
      try {
        val cookie = CookieManager.getInstance().getCookie("https://www.instagram.com")
        if (!cookie.isNullOrBlank()) setRequestProperty("Cookie", cookie)
      } catch (_: Throwable) {
      }
    }
    return try {
      if (conn.responseCode !in 200..299) return null
      val html = conn.inputStream.bufferedReader().use { it.readText() }
      val rawVideo = Regex(""""video_url"\s*:\s*"([^"]+)"""").find(html)?.groupValues?.get(1) ?: return null
      val unescaped = rawVideo
        .replace("\\/", "/")
        .replace("\\u0026", "&")
        .replace("\\u0025", "%")
      if (!unescaped.startsWith("https://")) return null
      val rawThumb = Regex("""class="EmbeddedMediaImage"[^>]*src="([^"]+)"""").find(html)?.groupValues?.get(1)
        ?.replace("&amp;", "&")
      unescaped to rawThumb
    } catch (_: Throwable) {
      null
    } finally {
      conn.disconnect()
    }
  }

  private fun tryInstagramEmbedInspectFallback(videoUrl: String): Map<String, Any>? {
    val (_, thumb) = extractInstagramEmbedInfo(videoUrl) ?: return null
    return mapOf(
      "title" to "فيديو Instagram",
      "duration" to 0.0,
      "thumbnail" to (thumb ?: ""),
      "uploader" to "Instagram",
      "extractor" to "instagram-embed",
      "resolvedUrl" to videoUrl,
      "heights" to listOf(1080, 720, 480)
    )
  }

  private fun tryInstagramEmbedDownloadFallback(videoUrl: String, dir: File, processId: String): File? {
    val (streamUrl, _) = extractInstagramEmbedInfo(videoUrl) ?: return null
    val target = File(dir, "$processId.mp4")
    return downloadDirectStream(streamUrl, target, processId, "https://www.instagram.com/")
  }

  private fun downloadDirectStream(streamUrl: String, target: File, processId: String, referer: String): File? {
    val conn = (URL(streamUrl).openConnection() as HttpURLConnection).apply {
      instanceFollowRedirects = true
      connectTimeout = 15_000
      readTimeout = 30_000
      requestMethod = "GET"
      setRequestProperty("User-Agent", MOBILE_USER_AGENT)
      setRequestProperty("Referer", referer)
    }
    return try {
      if (conn.responseCode !in 200..299) return null
      val total = conn.contentLengthLong.coerceAtLeast(0L)
      var downloaded = 0L
      val buf = ByteArray(16 * 1024)
      BufferedInputStream(conn.inputStream).use { input ->
        FileOutputStream(target).use { output ->
          while (true) {
            val read = input.read(buf)
            if (read <= 0) break
            output.write(buf, 0, read)
            downloaded += read
            val pct = if (total > 0L) ((downloaded * 100f) / total).coerceIn(1f, 99f) else 50f
            emitProgress(processId, pct, 0L, "")
          }
        }
      }
      emitProgress(processId, 100f, 0L, "")
      if (target.exists() && target.length() > 0L) target else null
    } catch (_: Throwable) {
      target.delete()
      null
    } finally {
      conn.disconnect()
    }
  }

  private fun findOutputFile(dir: File, processId: String, stdout: String?): File? {
    val printed = stdout
      ?.lineSequence()
      ?.map { it.trim() }
      ?.filter { it.isNotEmpty() }
      ?.lastOrNull()
    if (!printed.isNullOrBlank()) {
      val candidate = File(printed)
      if (candidate.exists() && candidate.length() > 0L) return candidate
    }
    return dir.listFiles()?.firstOrNull { file ->
      file.isFile &&
        file.name.startsWith("$processId.") &&
        !file.name.endsWith(".part") &&
        !file.name.endsWith(".ytdl") &&
        !file.name.endsWith(".temp")
    }
  }

  private fun cleanupProcessFiles(dir: File, processId: String) {
    if (!dir.exists()) return
    dir.listFiles()?.forEach { file ->
      if (file.name.startsWith("$processId.")) {
        file.delete()
      }
    }
  }

  private fun cleanSocialUrl(rawUrl: String): String {
    if (!isInstagramUrl(rawUrl)) return rawUrl
    return try {
      val uri = Uri.parse(rawUrl)
      val trackingKeys = setOf("bqrl", "igsh", "igshid", "utm_source", "utm_medium", "utm_campaign", "fbclid")
      val kept = uri.queryParameterNames.filter { it.lowercase() !in trackingKeys }
      val builder = uri.buildUpon().clearQuery()
      for (key in kept) {
        uri.getQueryParameters(key).forEach { v -> builder.appendQueryParameter(key, v) }
      }
      builder.build().toString()
    } catch (_: Throwable) {
      rawUrl
    }
  }

  /**
   * Resolve short/share redirect URLs (Facebook share/r & fb.watch, Instagram /share/, TikTok vm/vt, t.co)
   * before passing to yt-dlp so shared links resolve reliably on-device.
   */
  private fun resolveShareRedirectIfNeeded(rawUrl: String): String {
    val lower = rawUrl.lowercase()
    val needsResolve =
      "fb.watch" in lower ||
        "fbwat.ch" in lower ||
        "/share/v/" in lower ||
        "/share/r/" in lower ||
        "/share/p/" in lower ||
        "instagram.com/share/" in lower ||
        "l.instagram.com" in lower ||
        "l.facebook.com" in lower ||
        "vm.tiktok.com" in lower ||
        "vt.tiktok.com" in lower ||
        "tiktok.com/t/" in lower ||
        "://t.co/" in lower
    if (!needsResolve) return rawUrl

    var current = rawUrl
    try {
      for (i in 0 until 8) {
        val conn = (URL(current).openConnection() as HttpURLConnection).apply {
          instanceFollowRedirects = false
          connectTimeout = 10_000
          readTimeout = 10_000
          requestMethod = "GET"
          setRequestProperty("User-Agent", MOBILE_USER_AGENT)
        }
        val code = conn.responseCode
        val location = conn.getHeaderField("Location")
        conn.disconnect()
        if (code in listOf(301, 302, 303, 307, 308) && !location.isNullOrBlank()) {
          val next = URL(URL(current), location).toString()
          if (!next.startsWith("https://")) return current
          if ("facebook.com/login" in next.lowercase() || "instagram.com/accounts/login" in next.lowercase()) {
            return current
          }
          current = next
          continue
        }
        break
      }
    } catch (_: Throwable) {
      return current
    }
    return current
  }

  private fun isCancelledError(e: Throwable): Boolean {
    val msg = e.message?.lowercase() ?: ""
    return "cancel" in msg || "destroy" in msg || "sigkill" in msg || "sigterm" in msg || "interrupted" in msg
  }

  private fun friendlyError(e: Throwable): String {
    if (e is OutOfMemoryError) {
      return "الذاكرة المتاحة غير كافية أثناء تجهيز الفيديو. أغلق التطبيقات المفتوحة ثم أعد المحاولة."
    }
    if (e is LinkageError) {
      return "تعذّر تهيئة مكتبة التحميل على هذا الجهاز."
    }
    val msg = e.message ?: ""
    val lower = msg.lowercase()
    return when {
      isCancelledError(e) -> "تم إلغاء التنزيل."
      "403" in lower || "forbidden" in lower ->
        "رفضت المنصة تحميل الفيديو (HTTP 403). جرّب جودة أخرى، أو افتح المنصة من قسم «تصاريح السوشيال ميديا» لمنح الصلاحية ثم أعد المحاولة."
      "530" in lower || "429" in lower || "too many requests" in lower ->
        "قيّدت المنصة الطلب مؤقتًا (HTTP 429/530). انتظر لحظة أو اربط حساب المنصة من «تصاريح السوشيال ميديا» ثم أعد المحاولة."
      "private" in lower || "login" in lower || "sign in" in lower || "cookies" in lower || "checkpoint" in lower || "granting access" in lower ->
        "هذا الفيديو خاص أو يتطلب تسجيل الدخول في المنصة. امنح التطبيق الصلاحية من «تصاريح السوشيال ميديا» بالأسفل ثم أعد المحاولة."
      "unsupported url" in lower ->
        "هذا الرابط غير مدعوم حاليًا. تأكد من نسخ رابط الفيديو نفسه ثم جرّب تحديث محرك التحميل."
      "unavailable" in lower || "not available" in lower || "removed" in lower || "404" in lower ->
        "الفيديو غير متاح أو تم حذفه من المنصة."
      "unable to download webpage" in lower || "timed out" in lower || "network" in lower || "resolve host" in lower ->
        "تعذّر الاتصال بالمنصة. تحقق من الإنترنت ثم حاول مجددًا."
      else -> msg.takeIf { it.isNotBlank() && it.length < 180 }
        ?: "تعذّر جلب أو تحميل الفيديو. جرّب ربط حساب المنصة أو تحديث محرك التحميل (yt-dlp) ثم أعد المحاولة."
    }
  }

  companion object {
    private const val LOGIN_REQUEST_CODE = 24091
    private const val PREFS_NAME = "ytdlp_module_prefs"
    private const val KEY_SYNCED_VERSION_CODE = "synced_version_code"
    private const val KEY_LAST_AUTO_UPDATE_MS = "last_auto_update_ms"
    private const val MOBILE_USER_AGENT =
      "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
    private const val DESKTOP_USER_AGENT =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  }
}
