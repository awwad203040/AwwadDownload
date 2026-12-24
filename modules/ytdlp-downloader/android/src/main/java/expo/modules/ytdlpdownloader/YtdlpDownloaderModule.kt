package expo.modules.ytdlpdownloader

import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class YtdlpDownloaderModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val executor = Executors.newCachedThreadPool()
  private val initLock = Any()
  @Volatile
  private var initialized = false

  override fun definition() = ModuleDefinition {
    Name("YtdlpDownloader")

    Events("onDownloadProgress")

    OnDestroy {
      try {
        executor.shutdownNow()
      } catch (_: Throwable) {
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
          val resolvedUrl = resolveShareRedirectIfNeeded(rawUrl.trim())
          val info = fetchInfoWithFallbacks(resolvedUrl)
          val heights = (info.formats ?: emptyList())
            .filter { f -> f.vcodec != "none" && f.height > 0 }
            .map { it.height }
            .distinct()
            .sortedDescending()

          promise.resolve(
            mapOf(
              "title" to (info.title?.takeIf { it.isNotBlank() } ?: "فيديو"),
              "duration" to info.duration.toDouble(),
              "thumbnail" to (info.thumbnail ?: ""),
              "uploader" to (info.uploader ?: ""),
              "extractor" to (info.extractorKey ?: info.extractor ?: ""),
              "resolvedUrl" to resolvedUrl,
              "heights" to heights
            )
          )
        } catch (t: Throwable) {
          promise.reject("YTDLP_INSPECT_ERROR", friendlyError(t), t)
        }
      }
    }

    AsyncFunction("downloadVideo") { rawUrl: String, quality: String, outputDir: String, processId: String, promise: Promise ->
      executor.execute {
        try {
          ensureInitialized()
          val dirPath = outputDir.removePrefix("file://").trimEnd('/')
          val dir = File(dirPath)
          if (!dir.exists()) dir.mkdirs()

          // Clean any previous partial/output files for this processId
          cleanupProcessFiles(dir, processId)

          val resolvedUrl = resolveShareRedirectIfNeeded(rawUrl.trim())
          val outputTemplate = File(dir, "$processId.%(ext)s").absolutePath
          val response = executeDownloadWithFallbacks(resolvedUrl, quality, outputTemplate, processId)

          val outputFile = findOutputFile(dir, processId, response.out)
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

  private fun ensureInitialized() {
    if (initialized) return
    synchronized(initLock) {
      if (initialized) return
      val appCtx = context.applicationContext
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
      initialized = true
    }
  }

  private fun isYouTubeUrl(url: String): Boolean {
    val lower = url.lowercase()
    return "youtube.com" in lower || "youtu.be" in lower || "youtube-nocookie.com" in lower
  }

  private fun fetchInfoWithFallbacks(url: String) = try {
    YoutubeDL.getInstance().getInfo(buildInfoRequest(url, null))
  } catch (firstError: Exception) {
    if (isYouTubeUrl(url)) {
      YoutubeDL.getInstance().getInfo(buildInfoRequest(url, "youtube:player_client=android_vr,web_safari,ios"))
    } else {
      throw firstError
    }
  }

  private fun buildInfoRequest(url: String, extractorArgs: String?): YoutubeDLRequest {
    return YoutubeDLRequest(url).apply {
      addOption("--no-playlist")
      addOption("--no-warnings")
      addOption("--no-cookies")
      addOption("--no-cookies-from-browser")
      addOption("--socket-timeout", "15")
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
    processId: String
  ) = try {
    val req = buildDownloadRequest(url, quality, outputTemplate, null)
    YoutubeDL.getInstance().execute(req, processId) { progress, etaInSeconds, line ->
      emitProgress(processId, progress, etaInSeconds, line)
    }
  } catch (firstError: Throwable) {
    if (isYouTubeUrl(url) && !isCancelledError(firstError)) {
      val fallbackFormat = if (quality == "audio-mp3" || quality == "audio-m4a") quality else "fallback-mp4"
      val retryReq = buildDownloadRequest(
        url,
        fallbackFormat,
        outputTemplate,
        "youtube:player_client=android_vr,web_safari,ios"
      )
      YoutubeDL.getInstance().execute(retryReq, processId) { progress, etaInSeconds, line ->
        emitProgress(processId, progress, etaInSeconds, line)
      }
    } else {
      throw firstError
    }
  }

  private fun buildDownloadRequest(
    url: String,
    quality: String,
    outputTemplate: String,
    extractorArgs: String?
  ): YoutubeDLRequest {
    return YoutubeDLRequest(url).apply {
      addOption("--no-playlist")
      addOption("--no-warnings")
      addOption("--no-mtime")
      addOption("--no-cookies")
      addOption("--no-cookies-from-browser")
      addOption("--socket-timeout", "20")
      addOption("--retries", "3")
      addOption("--fragment-retries", "3")
      addOption("--print", "after_move:filepath")
      addOption("-o", outputTemplate)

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
          addOption(
            "-f",
            "bestvideo[height<=$quality][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=$quality]+bestaudio/best[height<=$quality][ext=mp4]/best[height<=$quality]/best"
          )
          addOption("--merge-output-format", "mp4")
        }
        else -> {
          addOption(
            "-f",
            "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best"
          )
          addOption("--merge-output-format", "mp4")
        }
      }

      if (!extractorArgs.isNullOrBlank()) {
        addOption("--extractor-args", extractorArgs)
      }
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

  /**
   * Resolve short/share redirect URLs (Facebook share/r & fb.watch, TikTok vm/vt, t.co)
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
        "vm.tiktok.com" in lower ||
        "vt.tiktok.com" in lower ||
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
          setRequestProperty(
            "User-Agent",
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
          )
        }
        val code = conn.responseCode
        val location = conn.getHeaderField("Location")
        conn.disconnect()
        if (code in listOf(301, 302, 303, 307, 308) && !location.isNullOrBlank()) {
          val next = URL(URL(current), location).toString()
          if (!next.startsWith("https://")) return current
          if ("facebook.com/login" in next.lowercase()) return current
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
      "private" in lower || "login" in lower || "sign in" in lower || "cookies" in lower || "checkpoint" in lower ->
        "هذا الفيديو خاص أو يتطلب تسجيل الدخول في المنصة؛ لا يمكن تحميله بدون صلاحية عامة."
      "unsupported url" in lower ->
        "هذا الرابط غير مدعوم حاليًا. تأكد من نسخ رابط الفيديو نفسه ثم جرّب تحديث محرك التحميل."
      "unavailable" in lower || "not available" in lower || "removed" in lower || "404" in lower ->
        "الفيديو غير متاح أو تم حذفه من المنصة."
      "unable to download webpage" in lower || "timed out" in lower || "network" in lower || "resolve host" in lower ->
        "تعذّر الاتصال بالمنصة. تحقق من الإنترنت ثم حاول مجددًا."
      else -> msg.takeIf { it.isNotBlank() && it.length < 180 }
        ?: "تعذّر جلب أو تحميل الفيديو. جرّب تحديث محرك التحميل (yt-dlp) من أسفل الشاشة ثم أعد المحاولة."
    }
  }
}
