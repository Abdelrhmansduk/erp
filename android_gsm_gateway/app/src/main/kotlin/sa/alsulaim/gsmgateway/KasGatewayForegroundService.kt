package sa.alsulaim.gsmgateway

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.telecom.TelecomManager
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

object FallbackCallCoordinator {
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    var lastKnownIncomingNumber: String = "unknown"

    @Volatile
    private var lastObservedDirection: String = "inbound"

    fun onCallStateObserved(context: Context, stateStr: String, incomingNumber: String?) {
        if (!incomingNumber.isNullOrBlank()) {
            lastKnownIncomingNumber = incomingNumber
        }
        if (!GatewayPrefs.isServiceEnabled(context)) return

        val tm = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
        val isDefaultPhoneApp = tm?.defaultDialerPackage == context.packageName

        when (stateStr) {
            TelephonyManager.EXTRA_STATE_RINGING -> {
                // If KasGsmInCallService is Default Phone App, let InCallService handle ringing & STATE_ACTIVE cleanly!
                if (isDefaultPhoneApp || KasGsmInCallService.activeCallsCount > 0) return
                lastObservedDirection = "inbound"
                if (GatewayPrefs.currentCallState == "IDLE") {
                    GatewayPrefs.currentCallState = "RINGING_IN"
                    GatewayPrefs.activeRemotePhone = lastKnownIncomingNumber
                    GatewayPrefs.activeDirection = "inbound"
                    GatewayPrefs.addLog("رصد رنين وارد على الشريحة (${lastKnownIncomingNumber}) — جار فتح الخط تلقائيا...")
                    KasGatewayForegroundService.triggerImmediateSync()
                }
                mainHandler.postDelayed({
                    if (!AiCallEngine.sessionActive && GatewayPrefs.currentCallState == "RINGING_IN") {
                        autoAnswerViaTelecomManager(context)
                    }
                }, 1600L)
            }

            TelephonyManager.EXTRA_STATE_OFFHOOK -> {
                // CRITICAL: When KasGsmInCallService is active/default, NEVER trigger on OFFHOOK (which fires during ringing before customer answers!).
                if (isDefaultPhoneApp || KasGsmInCallService.activeCallsCount > 0) return
                val waitMs = if (lastObservedDirection == "outbound") 5000L else 600L
                mainHandler.postDelayed({
                    if (!AiCallEngine.sessionActive &&
                        KasGsmInCallService.activeCallsCount == 0 &&
                        GatewayPrefs.currentCallState != "IDLE"
                    ) {
                        AiCallEngine.onCallConnected(
                            context = context.applicationContext,
                            phone = lastKnownIncomingNumber,
                            direction = lastObservedDirection
                        )
                        KasGatewayForegroundService.triggerImmediateSync()
                    }
                }, waitMs)
            }

            TelephonyManager.EXTRA_STATE_IDLE -> {
                lastKnownIncomingNumber = "unknown"
                lastObservedDirection = "inbound"
                if (KasGsmInCallService.activeCallsCount == 0) {
                    AiCallEngine.onCallDisconnected(context.applicationContext)
                    KasGatewayForegroundService.triggerImmediateSync()
                }
            }
        }
    }

    fun markOutboundStarted(targetPhone: String) {
        lastKnownIncomingNumber = targetPhone
        lastObservedDirection = "outbound"
        GatewayPrefs.currentCallState = "DIALING_OUT"
    }

    private fun autoAnswerViaTelecomManager(context: Context) {
        val hasPerm = context.checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) ==
            PackageManager.PERMISSION_GRANTED
        if (!hasPerm) {
            GatewayPrefs.addLog("تنبيه هام: إذن (الرد على المكالمات ANSWER_PHONE_CALLS) غير ممنوح بعد! اضغط زر منح الأذونات في شاشة التطبيق.")
            return
        }
        try {
            val tm = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            @Suppress("DEPRECATION", "MissingPermission")
            tm?.acceptRingingCall()
            GatewayPrefs.addLog("تم فتح خط المكالمة الواردة تلقائيا عبر TelecomManager.")
        } catch (e: Throwable) {
            GatewayPrefs.addLog("تعذر فتح الخط تلقائيا (تحقق من الإعدادات المقيدة في ضبط سامسونج): ${e.message}")
        }
    }
}

class PhoneStateFallbackReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        @Suppress("DEPRECATION")
        val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
        FallbackCallCoordinator.onCallStateObserved(context, state, number)
    }
}

class KasGatewayForegroundService : Service() {

    companion object {
        @Volatile
        private var liveInstance: KasGatewayForegroundService? = null

        fun triggerImmediateSync() {
            val svc = liveInstance ?: return
            try {
                svc.scheduler?.execute { svc.pollOnce() }
            } catch (_: Throwable) {
            }
        }
    }

    private var scheduler: ScheduledExecutorService? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var telephonyCallbackObj: Any? = null
    @Suppress("DEPRECATION")
    private var legacyPhoneListener: PhoneStateListener? = null

    override fun onCreate() {
        super.onCreate()
        liveInstance = this
        AiCallEngine.ensureInitialized(applicationContext)
        startAsForeground()
        acquireLocks()
        registerUniversalTelephonyListener()
        startPollingLoop()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startAsForeground()
        return START_STICKY
    }

    private fun registerUniversalTelephonyListener() {
        if (checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            GatewayPrefs.addLog("تنبيه: إذن READ_PHONE_STATE غير ممنوح بعد لمراقبة المكالمات.")
            return
        }
        val tm = getSystemService(TELEPHONY_SERVICE) as? TelephonyManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                    override fun onCallStateChanged(state: Int) {
                        val stateStr = when (state) {
                            TelephonyManager.CALL_STATE_RINGING -> TelephonyManager.EXTRA_STATE_RINGING
                            TelephonyManager.CALL_STATE_OFFHOOK -> TelephonyManager.EXTRA_STATE_OFFHOOK
                            else -> TelephonyManager.EXTRA_STATE_IDLE
                        }
                        FallbackCallCoordinator.onCallStateObserved(applicationContext, stateStr, null)
                    }
                }
                tm.registerTelephonyCallback(mainExecutor, cb)
                telephonyCallbackObj = cb
                GatewayPrefs.addLog("مراقب الشريحة العام (Android 12-15 TelephonyCallback) مفعل ونشط.")
            } else {
                @Suppress("DEPRECATION")
                val listener = object : PhoneStateListener() {
                    @Deprecated("Deprecated in Java")
                    override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                        val stateStr = when (state) {
                            TelephonyManager.CALL_STATE_RINGING -> TelephonyManager.EXTRA_STATE_RINGING
                            TelephonyManager.CALL_STATE_OFFHOOK -> TelephonyManager.EXTRA_STATE_OFFHOOK
                            else -> TelephonyManager.EXTRA_STATE_IDLE
                        }
                        FallbackCallCoordinator.onCallStateObserved(applicationContext, stateStr, phoneNumber)
                    }
                }
                @Suppress("DEPRECATION")
                tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
                legacyPhoneListener = listener
                GatewayPrefs.addLog("مراقب الشريحة العام (Android 8-11 PhoneStateListener) مفعل ونشط.")
            }
        } catch (e: Throwable) {
            GatewayPrefs.addLog("تعذر تسجيل مراقب الشريحة: ${e.message}")
        }
    }

    private fun unregisterUniversalTelephonyListener() {
        val tm = getSystemService(TELEPHONY_SERVICE) as? TelephonyManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && telephonyCallbackObj != null) {
            try {
                tm?.unregisterTelephonyCallback(telephonyCallbackObj as TelephonyCallback)
            } catch (_: Throwable) {
            }
            telephonyCallbackObj = null
        }
        if (legacyPhoneListener != null) {
            try {
                @Suppress("DEPRECATION")
                tm?.listen(legacyPhoneListener, PhoneStateListener.LISTEN_NONE)
            } catch (_: Throwable) {
            }
            legacyPhoneListener = null
        }
    }

    private fun startAsForeground() {
        val channelId = "kas_gsm_gateway_channel"
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val chan = NotificationChannel(
                channelId,
                "مقسم السليم الذكي (24/7)",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(chan)
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("مقسم السليم الذكي يعمل ومستعد للمكالمات")
            .setContentText("يراقب الشريحة وبوابة kas-erp.com على مدار الساعة")
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
        startForeground(4401, notif)
    }

    private fun acquireLocks() {
        try {
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kas:GsmGatewayWakeLock").apply {
                setReferenceCounted(false)
                acquire()
            }
            val wm = applicationContext.getSystemService(WIFI_SERVICE) as WifiManager
            @Suppress("DEPRECATION")
            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "kas:GsmGatewayWifiLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Throwable) {
        }
    }

    private fun startPollingLoop() {
        scheduler?.shutdownNow()
        val exec = Executors.newSingleThreadScheduledExecutor()
        scheduler = exec
        exec.scheduleWithFixedDelay({ pollOnce() }, 0L, 2800L, TimeUnit.MILLISECONDS)
    }

    private fun pollOnce() {
        val secret = GatewayPrefs.getDeviceSecret(applicationContext)
        if (secret.isBlank()) return

        val bm = getSystemService(BATTERY_SERVICE) as? BatteryManager
        val battery = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: 100
        val prefMode = GatewayPrefs.getPreferredAudioMode(applicationContext)
        val audioMode = when {
            prefMode == "pc_bridge" -> "pc_acoustic_bridge"
            prefMode == "wired_noroot" -> "wired_aux_noroot"
            prefMode == "speaker_noroot" -> "speaker_half_duplex_noroot"
            RootIncallAudioRouter.cachedHalSupported -> "root_incall_hal"
            RootIncallAudioRouter.cachedRootGranted -> "root_adaptive"
            else -> "pc_acoustic_bridge"
        }

        val permsObj = JSONObject()
            .put("callPhone", checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED)
            .put("answerCalls", checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED)
            .put("readPhoneState", checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED)
            .put("recordAudio", checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            .put("overlay", Settings.canDrawOverlays(applicationContext))

        val logsArr = org.json.JSONArray()
        for (line in GatewayPrefs.getLogsSnapshot().take(6)) {
            logsArr.put(line)
        }

        val origin = GatewayPrefs.getServerOrigin(applicationContext)
        val payload = JSONObject()
            .put("appVersion", "1.6.0")
            .put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
            .put("chipset", RootIncallAudioRouter.cachedChipset)
            .put("rootGranted", RootIncallAudioRouter.cachedRootGranted)
            .put("audioMode", audioMode)
            .put("batteryPct", battery)
            .put("callState", GatewayPrefs.currentCallState)
            .put("activeCallSid", GatewayPrefs.activeCallSid)
            .put("activeRemotePhone", GatewayPrefs.activeRemotePhone)
            .put("activeDirection", GatewayPrefs.activeDirection)
            .put("permissions", permsObj)
            .put("recentLogs", logsArr)

        val resp = CloudGatewayApi.postJson("$origin/api/gsm-gateway/poll", payload, secret)
        val cmd = resp.optJSONObject("command") ?: return
        val targetPhone = cmd.optString("targetPhoneE164", "")
        if (targetPhone.isBlank()) return

        if (targetPhone == "__HANGUP__") {
            GatewayPrefs.addLog("استلام أمر إنهاء المكالمة من السحابة.")
            AiCallEngine.requestImmediateHangup()
            return
        }

        GatewayPrefs.pendingOpeningPromptAr = cmd.optString("openingPromptAr", "").ifBlank { null }
        GatewayPrefs.addLog("استلام أمر اتصال صادر من السحابة إلى ($targetPhone)...")
        placeCellularOutboundCall(targetPhone)
    }

    private fun placeCellularOutboundCall(phoneE164: String) {
        if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            GatewayPrefs.addLog("[خطأ] إذن إجراء المكالمات (CALL_PHONE) غير ممنوح على الهاتف! افتح التطبيق واضغط زر منح الأذونات.")
            return
        }
        FallbackCallCoordinator.markOutboundStarted(phoneE164)

        // 1. If MainActivity is currently open on screen, execute directly from foreground Activity!
        val fgAct = MainActivity.activeInstance
        if (fgAct != null) {
            fgAct.runOnUiThread {
                fgAct.executeDirectCallFromActivity(phoneE164)
            }
            return
        }

        // 2. Wake & launch MainActivity to foreground (via Overlay permission or FullScreenIntent) so Android 14 never blocks BAL
        val launchIntent = Intent(applicationContext, MainActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            )
            putExtra("kas_auto_dial_phone", phoneE164)
        }

        if (Settings.canDrawOverlays(applicationContext)) {
            try {
                startActivity(launchIntent)
                return
            } catch (_: Throwable) {
            }
        }

        // Fallback: Try TelecomManager directly AND fire FullScreenIntent call notification
        try {
            val uri = Uri.fromParts("tel", phoneE164, null)
            val tm = getSystemService(TELECOM_SERVICE) as? TelecomManager
            tm?.placeCall(uri, Bundle())
            GatewayPrefs.addLog("تم إرسال طلب الاتصال المباشر لمدير المكالمات ($phoneE164).")
        } catch (e: Throwable) {
            GatewayPrefs.addLog("منع أندرويد الاتصال من الخلفية: فعّل (الظهور فوق التطبيقات) أو أبقِ شاشة التطبيق مفتوحة (${e.message}).")
        }

        try {
            val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            val callChanId = "kas_outbound_fullscreen"
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                nm.createNotificationChannel(
                    NotificationChannel(callChanId, "تنفيذ المكالمات الآلية", NotificationManager.IMPORTANCE_HIGH)
                )
            }
            val pi = PendingIntent.getActivity(
                this,
                991,
                launchIntent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val notif = Notification.Builder(this, callChanId)
                .setContentTitle("جار الاتصال بالعميل تلقائيا")
                .setContentText("اتصال صادر إلى $phoneE164")
                .setSmallIcon(android.R.drawable.sym_action_call)
                .setFullScreenIntent(pi, true)
                .setAutoCancel(true)
                .build()
            nm.notify(4402, notif)
        } catch (_: Throwable) {
        }
    }

    override fun onDestroy() {
        if (liveInstance === this) {
            liveInstance = null
        }
        unregisterUniversalTelephonyListener()
        scheduler?.shutdownNow()
        try {
            wakeLock?.release()
            wifiLock?.release()
        } catch (_: Throwable) {
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}

class BootStartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action == Intent.ACTION_BOOT_COMPLETED && GatewayPrefs.isServiceEnabled(context)) {
            val svc = Intent(context, KasGatewayForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(svc)
            } else {
                context.startService(svc)
            }
        }
    }
}
