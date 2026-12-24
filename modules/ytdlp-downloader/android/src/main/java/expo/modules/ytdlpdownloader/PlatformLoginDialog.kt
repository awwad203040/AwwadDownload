package expo.modules.ytdlpdownloader

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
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

object PlatformLoginDialog {
  @SuppressLint("SetJavaScriptEnabled")
  fun show(activity: Activity, platformKey: String, onComplete: (Map<String, Boolean>) -> Unit) {
    val spec = CookieSyncManager.findPlatform(platformKey) ?: CookieSyncManager.PLATFORMS.first()
    val appCtx = activity.applicationContext

    val dialog = Dialog(activity, android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen)
    dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

    val density = activity.resources.displayMetrics.density
    fun dp(value: Int): Int = (value * density).toInt()

    val root = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.WHITE)
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
      fitsSystemWindows = true
    }

    val header = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setBackgroundColor(Color.parseColor("#0D3B31"))
      setPadding(dp(12), dp(10), dp(12), dp(10))
    }

    val closeBtn = Button(activity).apply {
      text = "إغلاق"
      setTextColor(Color.WHITE)
      textSize = 13f
      isAllCaps = false
      background = GradientDrawable().apply {
        cornerRadius = dp(10).toFloat()
        setColor(Color.parseColor("#24584C"))
      }
      setPadding(dp(12), dp(6), dp(12), dp(6))
      setOnClickListener { dialog.dismiss() }
    }

    val titleCol = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
        marginStart = dp(10)
        marginEnd = dp(10)
      }
    }

    val titleView = TextView(activity).apply {
      text = "منح سماح لـ ${spec.label}"
      setTextColor(Color.WHITE)
      textSize = 15f
      setTypeface(null, Typeface.BOLD)
      gravity = Gravity.END
    }

    val statusLabel = TextView(activity).apply {
      text = "سجّل الدخول ثم اضغط «حفظ والعودة»"
      setTextColor(Color.parseColor("#BFE6D7"))
      textSize = 11f
      gravity = Gravity.END
    }

    titleCol.addView(titleView)
    titleCol.addView(statusLabel)

    val saveBtn = Button(activity).apply {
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
      setOnClickListener { dialog.dismiss() }
    }

    header.addView(closeBtn)
    header.addView(titleCol)
    header.addView(saveBtn)

    val progressBar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
      max = 100
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
    }

    val webView = WebView(activity).apply {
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
        CookieSyncManager.syncFromWebView(appCtx)
        if (CookieSyncManager.isPlatformConnected(appCtx, spec)) {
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
    dialog.setContentView(root)

    dialog.setOnKeyListener { _, keyCode, event ->
      if (keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP && webView.canGoBack()) {
        webView.goBack()
        true
      } else {
        false
      }
    }

    var completed = false
    dialog.setOnDismissListener {
      if (completed) return@setOnDismissListener
      completed = true
      try {
        CookieSyncManager.syncFromWebView(appCtx)
        webView.destroy()
      } catch (_: Throwable) {
      }
      onComplete(CookieSyncManager.getConnectedPlatformsMap(appCtx))
    }

    dialog.show()
    webView.loadUrl(spec.loginUrl)
  }
}
