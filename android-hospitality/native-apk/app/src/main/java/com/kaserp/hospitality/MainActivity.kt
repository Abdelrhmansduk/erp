package com.kaserp.hospitality

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

class KeepAliveWebView(context: Context) : WebView(context) {
    var keepAliveInBackground: Boolean = true

    override fun onWindowVisibilityChanged(visibility: Int) {
        if (keepAliveInBackground && visibility != View.VISIBLE) {
            // Prevent Chromium from freezing JS timers, WebSockets, and Web Audio alarms in background
            super.onWindowVisibilityChanged(View.VISIBLE)
        } else {
            super.onWindowVisibilityChanged(visibility)
        }
    }
}

class MainActivity : Activity() {

    private lateinit var webView: KeepAliveWebView
    private var pendingCameraPermissionRequest: PermissionRequest? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var hadMainFrameError: Boolean = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#141414")
        window.navigationBarColor = Color.parseColor("#FFFFFF")
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        ensureHighPriorityAlertChannel()
        requestNotificationPermissionIfNeeded()

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        webView = KeepAliveWebView(this).apply {
            setBackgroundColor(Color.WHITE)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        configureWebView(webView)
        root.addView(webView)
        setContentView(root)

        startKeepAliveService("ضيافة مجموعة خالد السليم")
        registerConnectivityAutoRecover()

        val targetUrl = resolveLaunchUrl(intent) ?: BASE_ORIGIN
        webView.loadUrl(targetUrl)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepUrl = resolveLaunchUrl(intent)
        if (!deepUrl.isNullOrBlank()) {
            webView.loadUrl(deepUrl)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(wv: KeepAliveWebView) {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(wv, true)

        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadsImagesAutomatically = true
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString KasHospitalityApk/1.2.0"
        }

        wv.addJavascriptInterface(KasNativeBridge(), "KasNativeApk")

        wv.setDownloadListener { url, _, _, _, _ ->
            try {
                if (!url.isNullOrBlank() && (url.startsWith("https://") || url.startsWith("http://"))) {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
            } catch (_: Throwable) {
            }
        }

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: ""
                if (scheme == "kashosp") {
                    val mapped = mapCustomSchemeUri(uri)
                    if (mapped != null) {
                        view?.loadUrl(mapped)
                    }
                    return true
                }
                if (scheme == "https" || scheme == "http") {
                    val host = uri.host?.lowercase() ?: ""
                    if (host.endsWith("kas-erp.com")) {
                        return false
                    }
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Throwable) {
                    }
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (!url.isNullOrBlank() && url.startsWith("https://")) {
                    hadMainFrameError = false
                    CookieManager.getInstance().flush()
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    val failingUrl = request.url?.toString() ?: ""
                    if (failingUrl.startsWith(BASE_ORIGIN)) {
                        hadMainFrameError = true
                        view?.loadDataWithBaseURL(
                            BASE_ORIGIN,
                            buildOfflineFallbackHtml(),
                            "text/html",
                            "UTF-8",
                            null
                        )
                    }
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                if (wantsCamera) {
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        pendingCameraPermissionRequest = request
                        requestPermissions(arrayOf(Manifest.permission.CAMERA), REQ_CAMERA)
                    }
                } else {
                    request.deny()
                }
            }
        }
    }

    private fun resolveLaunchUrl(intent: Intent?): String? {
        val data = intent?.data ?: return null
        val scheme = data.scheme?.lowercase() ?: return null
        if (scheme == "kashosp") {
            return mapCustomSchemeUri(data)
        }
        if ((scheme == "https" || scheme == "http") && data.host?.lowercase()?.endsWith("kas-erp.com") == true) {
            return data.toString()
        }
        return null
    }

    private fun mapCustomSchemeUri(uri: Uri): String? {
        val code = uri.getQueryParameter("code") ?: uri.getQueryParameter("pair")
        val dt = uri.getQueryParameter("dt") ?: uri.fragment?.removePrefix("dt=")
        val builder = Uri.parse(BASE_ORIGIN).buildUpon()
        if (!code.isNullOrBlank()) {
            builder.appendQueryParameter("pair", code.trim())
        }
        var built = builder.build().toString()
        if (!dt.isNullOrBlank()) {
            built = "$built#dt=${Uri.encode(dt.trim())}"
        }
        return built
    }

    private fun buildOfflineFallbackHtml(): String {
        return """
            <!doctype html>
            <html lang="ar" dir="rtl">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width, initial-scale=1" />
              <style>
                body { margin: 0; height: 100vh; display: flex; align-items: center; justify-content: center; background: #ffffff; color: #141414; font-family: sans-serif; text-align: center; padding: 24px; }
                .card { max-width: 420px; background: #f3f3f3; border: 1px solid #e0e0e0; border-radius: 24px; padding: 32px 24px; }
                h1 { font-size: 20px; margin: 0 0 10px; }
                p { font-size: 14px; color: #707070; line-height: 1.6; margin: 0 0 20px; }
                button { background: #141414; color: #ffffff; border: 0; border-radius: 999px; padding: 12px 28px; font-size: 14px; font-weight: 700; }
              </style>
            </head>
            <body>
              <div class="card">
                <h1>تطبيق ضيافة مجموعة خالد السليم</h1>
                <p>بانتظار اتصال الشبكة.. سيتم إعادة الاتصال تلقائياً فور توفر الواي فاي أو البيانات.</p>
                <button onclick="window.location.replace('$BASE_ORIGIN')">إعادة المحاولة الآن</button>
              </div>
            </body>
            </html>
        """.trimIndent()
    }

    private fun registerConnectivityAutoRecover() {
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (hadMainFrameError) {
                        runOnUiThread {
                            hadMainFrameError = false
                            webView.loadUrl(BASE_ORIGIN)
                        }
                    }
                }
            }
            cm.registerDefaultNetworkCallback(cb)
            networkCallback = cb
        } catch (_: Throwable) {
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS)
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_CAMERA) {
            val req = pendingCameraPermissionRequest
            pendingCameraPermissionRequest = null
            if (req != null) {
                if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    req.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                } else {
                    req.deny()
                }
            }
        }
    }

    private fun ensureHighPriorityAlertChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(ALERT_CHANNEL_ID) == null) {
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val ch = NotificationChannel(
                ALERT_CHANNEL_ID,
                "تنبيهات طلبات الضيافة والمطبخ الفورية",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "إشعارات صوتية وفورية عند وصول طلبات المطبخ أو جاهزية ضيافة العميل"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 350, 150, 350)
                setSound(soundUri, attrs)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun startKeepAliveService(roleTitle: String) {
        try {
            val svcIntent = Intent(this, HospKeepAliveService::class.java).apply {
                action = HospKeepAliveService.ACTION_START
                putExtra(HospKeepAliveService.EXTRA_ROLE_TITLE, roleTitle)
            }
            startForegroundService(svcIntent)
        } catch (_: Throwable) {
        }
    }

    private fun stopKeepAliveService() {
        try {
            val svcIntent = Intent(this, HospKeepAliveService::class.java).apply {
                action = HospKeepAliveService.ACTION_STOP
            }
            startService(svcIntent)
        } catch (_: Throwable) {
        }
    }

    override fun onPause() {
        try {
            CookieManager.getInstance().flush()
        } catch (_: Throwable) {
        }
        super.onPause()
        // Intentionally do NOT call webView.onPause() or pauseTimers() when background mode is active!
        if (!webView.keepAliveInBackground) {
            webView.onPause()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (this::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
            return
        }
        // Minimize to background instead of killing the activity so background alerts stay active
        moveTaskToBack(true)
    }

    override fun onDestroy() {
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            networkCallback?.let { cm.unregisterNetworkCallback(it) }
        } catch (_: Throwable) {
        }
        super.onDestroy()
    }

    inner class KasNativeBridge {
        @JavascriptInterface
        fun isNativeApk(): Boolean = true

        @JavascriptInterface
        fun getApkVersion(): String = "1.2.0"

        @JavascriptInterface
        fun setBackgroundServiceEnabled(enabled: Boolean, roleTitle: String?) {
            runOnUiThread {
                webView.keepAliveInBackground = enabled
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    startKeepAliveService(roleTitle?.takeIf { it.isNotBlank() } ?: "ضيافة مجموعة خالد السليم")
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    stopKeepAliveService()
                }
            }
        }

        @JavascriptInterface
        fun showNativeNotification(title: String?, body: String?, tag: String?) {
            val safeTitle = title?.takeIf { it.isNotBlank() } ?: "تنبيه ضيافة السليم"
            val safeBody = body ?: ""
            val notifId = (tag?.hashCode() ?: System.currentTimeMillis().toInt()) and 0x7FFFFFFF

            try {
                ensureHighPriorityAlertChannel()
                val openIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                val pendingOpen = PendingIntent.getActivity(
                    this@MainActivity,
                    notifId % 10000,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val notif = Notification.Builder(this@MainActivity, ALERT_CHANNEL_ID)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(safeTitle)
                    .setContentText(safeBody)
                    .setStyle(Notification.BigTextStyle().bigText(safeBody))
                    .setAutoCancel(true)
                    .setContentIntent(pendingOpen)
                    .build()

                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.notify(notifId.coerceAtLeast(5000), notif)
            } catch (_: Throwable) {
            }
        }

        @JavascriptInterface
        fun requestBatteryExemption() {
            try {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                    val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                        data = Uri.parse("package:$packageName")
                    }
                    startActivity(i)
                }
            } catch (_: Throwable) {
            }
        }
    }

    companion object {
        private const val BASE_ORIGIN = "https://cafe.kas-erp.com/"
        private const val ALERT_CHANNEL_ID = "kas_hosp_order_alerts"
        private const val REQ_CAMERA = 7101
        private const val REQ_NOTIFICATIONS = 7102
    }
}
