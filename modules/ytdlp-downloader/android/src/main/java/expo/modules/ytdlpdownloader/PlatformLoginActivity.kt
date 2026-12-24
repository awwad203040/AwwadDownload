package expo.modules.ytdlpdownloader

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

class PlatformLoginActivity : Activity() {
  private var platformKey: String = "instagram"
  private lateinit var webView: WebView
  private lateinit var statusLabel: TextView
  private lateinit var progressBar: ProgressBar
  private lateinit var saveBtn: Button

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    platformKey = intent.getStringExtra(EXTRA_PLATFORM) ?: "instagram"
    val spec = CookieSyncManager.findPlatform(platformKey) ?: CookieSyncManager.PLATFORMS.first()

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.WHITE)
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
      fitsSystemWindows = true
    }

    val header = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setBackgroundColor(Color.parseColor("#0D3B31"))
      setPadding(dp(12), dp(10), dp(12), dp(10))
    }

    val closeBtn = Button(this).apply {
      text = "إغلاق"
      setTextColor(Color.WHITE)
      textSize = 13f
      isAllCaps = false
      background = GradientDrawable().apply {
        cornerRadius = dp(10).toFloat()
        setColor(Color.parseColor("#24584C"))
      }
      setPadding(dp(12), dp(6), dp(12), dp(6))
      setOnClickListener { finishAndSave() }
    }

    val titleCol = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
        marginStart = dp(10)
        marginEnd = dp(10)
      }
    }

    val titleView = TextView(this).apply {
      text = "منح سماح لـ ${spec.label}"
      setTextColor(Color.WHITE)
      textSize = 15f
      setTypeface(null, Typeface.BOLD)
      gravity = Gravity.END
    }

    statusLabel = TextView(this).apply {
      text = "سجّل الدخول ثم اضغط «حفظ والعودة»"
      setTextColor(Color.parseColor("#BFE6D7"))
      textSize = 11f
      gravity = Gravity.END
    }

    titleCol.addView(titleView)
    titleCol.addView(statusLabel)

    saveBtn = Button(this).apply {
      text = "حفظ والعودة"
      setTextColor(Color.WHITE)
      textSize = 13f
      setTypeface(null, Typeface.BOLD)
      isAllCaps = false
      background = GradientDrawable().apply {
        cornerRadius = dp(10).toFloat()
        setColor(Color.parseColor("#18886E"))
      }
      setPadding(dp(14), dp(6), dp(14), dp(6))
      setOnClickListener { finishAndSave() }
    }

    header.addView(closeBtn)
    header.addView(titleCol)
    header.addView(saveBtn)

    progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
      max = 100
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
    }

    webView = WebView(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        0,
        1f
      )
      settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        databaseEnabled = true
        useWideViewPort = true
        loadWithOverviewMode = true
        mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        userAgentString =
          "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
      }
    }

    val cookieManager = CookieManager.getInstance()
    cookieManager.setAcceptCookie(true)
    cookieManager.setAcceptThirdPartyCookies(webView, true)

    webView.webChromeClient = object : WebChromeClient() {
      override fun onProgressChanged(view: WebView?, newProgress: Int) {
        if (newProgress in 1..99) {
          progressBar.visibility = View.VISIBLE
          progressBar.progress = newProgress
        } else {
          progressBar.visibility = View.GONE
        }
      }
    }

    webView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
        val url = request?.url?.toString() ?: return false
        return !(url.startsWith("https://") || url.startsWith("http://"))
      }

      override fun onPageFinished(view: WebView?, url: String?) {
        super.onPageFinished(view, url)
        CookieSyncManager.syncFromWebView(applicationContext)
        if (CookieSyncManager.isPlatformConnected(applicationContext, spec)) {
          statusLabel.text = "تم ربط حساب ${spec.label} بنجاح ✓ اضغط «حفظ والعودة»"
          statusLabel.setTextColor(Color.parseColor("#86EFAC"))
          saveBtn.text = "تم ✓ حفظ والعودة"
          saveBtn.background = GradientDrawable().apply {
            cornerRadius = dp(10).toFloat()
            setColor(Color.parseColor("#16A34A"))
          }
        }
      }
    }

    root.addView(header)
    root.addView(progressBar)
    root.addView(webView)
    setContentView(root)

    webView.loadUrl(spec.loginUrl)
  }

  private fun finishAndSave() {
    CookieSyncManager.syncFromWebView(applicationContext)
    setResult(RESULT_OK)
    finish()
  }

  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    if (this::webView.isInitialized && webView.canGoBack()) {
      webView.goBack()
    } else {
      finishAndSave()
    }
  }

  override fun onDestroy() {
    if (this::webView.isInitialized) {
      try {
        CookieSyncManager.syncFromWebView(applicationContext)
        webView.destroy()
      } catch (_: Throwable) {
      }
    }
    super.onDestroy()
  }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

  companion object {
    const val EXTRA_PLATFORM = "platform"
  }
}
