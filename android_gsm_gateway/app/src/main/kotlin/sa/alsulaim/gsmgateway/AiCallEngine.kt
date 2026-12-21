package sa.alsulaim.gsmgateway

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.telecom.TelecomManager
import org.json.JSONObject
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Shared AI Voice Call Session Controller for Samsung One UI 6 / Android 10-15.
 *
 * Works whether the call was intercepted by:
 *   - Engine A (`KasGsmInCallService` — Default Phone App), OR
 *   - Engine B (`TelephonyCallback` + `TelecomManager.acceptRingingCall()` — even when Samsung Dialer is still default!).
 */
object AiCallEngine {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioPool = Executors.newSingleThreadExecutor()
    private var appCtx: Context? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var ttsArabicSupported = false
    private var cloudMediaPlayer: MediaPlayer? = null
    private var speechRecognizer: SpeechRecognizer? = null

    @Volatile
    var sessionActive: Boolean = false

    private var activeCallSid: String = ""
    private var activeDirection: String = "inbound"
    private var remotePhone: String = "unknown"
    private var callStartedMs: Long = 0L
    private var pendingHangupAfterSpeech = false
    private var turnCount = 0
    private var speechErrorRetries = 0
    private var hangupCallback: (() -> Unit)? = null

    fun ensureInitialized(context: Context) {
        val ctx = context.applicationContext
        appCtx = ctx
        if (tts != null) return
        tts = TextToSpeech(ctx) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val arSa = Locale("ar", "SA")
                var res = tts?.setLanguage(arSa)
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    res = tts?.setLanguage(Locale("ar"))
                }
                ttsArabicSupported =
                    res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED
                tts?.setSpeechRate(0.97f)
                tts?.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        mainHandler.post { onAgentSpeechFinished() }
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        mainHandler.post { onAgentSpeechFinished() }
                    }
                })
                ttsReady = true
            }
        }
    }

    /**
     * Enables loudspeaker on Android 12-15 (`setCommunicationDevice`) + legacy fallback.
     */
    fun applyAudioRouting(context: Context) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val prefMode = GatewayPrefs.getPreferredAudioMode(context)

        if (prefMode == "wired_noroot") {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val wired = am.availableCommunicationDevices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                        it.type == AudioDeviceInfo.TYPE_USB_HEADSET
                }
                if (wired != null) {
                    am.setCommunicationDevice(wired)
                }
            }
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = false
            GatewayPrefs.addLog("تم توجيه صوت المكالمة لمنفذ السماعة السلكي (Wired Headset).")
            return
        }

        if (prefMode == "root_hal") {
            val ok = RootIncallAudioRouter.enableIncallAudioInjection()
            if (ok) {
                GatewayPrefs.addLog("تم تفعيل حقن الصوت الرقمي عبر الروت (Root Incall_Music HAL).")
                return
            }
        }

        // Default (both "pc_bridge" and "speaker_noroot"): Smart Speakerphone at 100% call volume
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val speaker = am.availableCommunicationDevices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                }
                if (speaker != null) {
                    val ok = am.setCommunicationDevice(speaker)
                    GatewayPrefs.addLog("تفعيل السبيكر الخارجي للمكالمة بأعلى صوت (setCommunicationDevice=$ok).")
                }
            }
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = true
            am.isMicrophoneMute = false

            val maxCall = am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL)
            val maxMusic = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, maxCall, 0)
            am.setStreamVolume(AudioManager.STREAM_MUSIC, maxMusic, 0)
        } catch (e: Throwable) {
            GatewayPrefs.addLog("تنبيه ضبط السبيكر: ${e.message}")
        }
    }

    /**
     * Brings MainActivity to front during an active call so Android 14 permits SpeechRecognizer mic access.
     */
    private fun bringActivityToFront(context: Context) {
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                )
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    @Synchronized
    fun onCallConnected(
        context: Context,
        phone: String,
        direction: String,
        onRequestDisconnect: (() -> Unit)? = null
    ) {
        if (sessionActive) return
        ensureInitialized(context)
        sessionActive = true
        turnCount = 0
        speechErrorRetries = 0
        pendingHangupAfterSpeech = false
        callStartedMs = System.currentTimeMillis()
        remotePhone = phone.ifBlank { "unknown" }
        activeDirection = direction
        activeCallSid = "GSM-${System.currentTimeMillis()}"
        hangupCallback = onRequestDisconnect

        GatewayPrefs.activeCallSid = activeCallSid
        GatewayPrefs.activeRemotePhone = remotePhone
        GatewayPrefs.activeDirection = direction
        GatewayPrefs.currentCallState = "IN_CALL"
        GatewayPrefs.addLog("فتح العميل الخط الآن ($direction) مع ($remotePhone)!")

        val prefMode = GatewayPrefs.getPreferredAudioMode(context)
        if (prefMode == "pc_bridge") {
            applyAudioRouting(context)
            mainHandler.postDelayed({ if (sessionActive) applyAudioRouting(context) }, 500L)
            mainHandler.postDelayed({ if (sessionActive) applyAudioRouting(context) }, 1300L)
            GatewayPrefs.addLog("[جسر الكمبيوتر] تم فتح السبيكر 100% وإيقاف صدى الهاتف الداخلي — يتحدث فارس الآن من سماعة الكمبيوتر (kas-erp.com) ليصل صوته للعميل بوضوح تام!")
            KasGatewayForegroundService.triggerImmediateSync()
            return
        }

        bringActivityToFront(context)
        ioPool.execute {
            applyAudioRouting(context)
            val secret = GatewayPrefs.getDeviceSecret(context)
            val origin = GatewayPrefs.getServerOrigin(context)
            val openingOverride = GatewayPrefs.pendingOpeningPromptAr

            val greeting = if (secret.isBlank()) {
                "مرحبا بك في مجموعة خالد السليم القابضة. يرجى إدخال رمز الربط في شاشة التطبيق."
            } else {
                val payload = JSONObject()
                    .put("event", "start")
                    .put("callSid", activeCallSid)
                    .put("direction", activeDirection)
                    .put("remotePhone", remotePhone)
                if (!openingOverride.isNullOrBlank()) {
                    payload.put("openingPromptAr", openingOverride)
                }
                val resp = CloudGatewayApi.postJson("$origin/api/gsm-gateway/call-turn", payload, secret)
                resp.optString(
                    "replyTextAr",
                    "هلا بك في مجموعة خالد السليم للاستقدام، معك المساعدة الذكية نورة، تفضل بذكر طلبك."
                )
            }

            mainHandler.postDelayed({
                if (sessionActive) {
                    speakReply(greeting, hangupAfter = false)
                }
            }, 600L)
        }
    }

    @Synchronized
    fun onCallDisconnected(context: Context) {
        if (!sessionActive) {
            GatewayPrefs.currentCallState = "IDLE"
            return
        }
        sessionActive = false
        val durSec = ((System.currentTimeMillis() - callStartedMs) / 1000L).coerceAtLeast(1L)
        val sid = activeCallSid
        val dir = activeDirection
        val phone = remotePhone

        mainHandler.post {
            stopListening()
            stopCloudPlayer()
            tts?.stop()
        }

        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                am?.clearCommunicationDevice()
            } catch (_: Throwable) {
            }
        }

        ioPool.execute {
            RootIncallAudioRouter.disableIncallAudioInjection()
            val secret = GatewayPrefs.getDeviceSecret(context)
            if (secret.isNotBlank() && sid.isNotBlank()) {
                val origin = GatewayPrefs.getServerOrigin(context)
                CloudGatewayApi.postJson(
                    "$origin/api/gsm-gateway/call-turn",
                    JSONObject()
                        .put("event", "end")
                        .put("callSid", sid)
                        .put("direction", dir)
                        .put("remotePhone", phone)
                        .put("durationSec", durSec),
                    secret
                )
            }
        }

        GatewayPrefs.pendingOpeningPromptAr = null
        GatewayPrefs.activeCallSid = ""
        GatewayPrefs.activeRemotePhone = ""
        GatewayPrefs.currentCallState = "IDLE"
        GatewayPrefs.addLog("انتهت المكالمة ($phone) — المدة ${durSec}ث وتم توثيقها في kas-erp.com.")
    }

    fun requestImmediateHangup() {
        disconnectCallNow()
    }

    private fun disconnectCallNow() {
        val ctx = appCtx
        try {
            KasGsmInCallService.disconnectActiveTelecomCall()
            hangupCallback?.invoke()
            if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val tm = ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                @Suppress("DEPRECATION", "MissingPermission")
                tm?.endCall()
            }
        } catch (_: Throwable) {
        }
    }

    private fun stopCloudPlayer() {
        try {
            cloudMediaPlayer?.stop()
            cloudMediaPlayer?.release()
        } catch (_: Throwable) {
        }
        cloudMediaPlayer = null
    }

    private fun playStudioFallbackClip(hangupAfter: Boolean) {
        val ctx = appCtx
        if (ctx == null) {
            mainHandler.postDelayed({ onAgentSpeechFinished() }, 3000L)
            return
        }
        stopCloudPlayer()
        val origin = GatewayPrefs.getServerOrigin(ctx)
        val clipUrl = "$origin/audio/noura_landing_intro.mp3"
        try {
            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                setDataSource(clipUrl)
                setOnPreparedListener { it.start() }
                setOnCompletionListener {
                    stopCloudPlayer()
                    mainHandler.post {
                        pendingHangupAfterSpeech = hangupAfter
                        onAgentSpeechFinished()
                    }
                }
                setOnErrorListener { _, _, _ ->
                    stopCloudPlayer()
                    mainHandler.postDelayed({ onAgentSpeechFinished() }, 2000L)
                    true
                }
                prepareAsync()
            }
            cloudMediaPlayer = mp
            GatewayPrefs.addLog("تم تشغيل مقطع الترحيب الصوتي السحابي (متوافق مع الهواتف بدون حزمة Google TTS مثل Huawei/Honor).")
        } catch (_: Throwable) {
            mainHandler.postDelayed({ onAgentSpeechFinished() }, 2500L)
        }
    }

    private fun speakReply(textAr: String, hangupAfter: Boolean) {
        stopListening()
        stopCloudPlayer()
        pendingHangupAfterSpeech = hangupAfter
        GatewayPrefs.addLog("نورة/فارس: $textAr")
        if (!ttsReady || tts == null || !ttsArabicSupported) {
            playStudioFallbackClip(hangupAfter)
            return
        }
        val params = Bundle()
        params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC)
        tts?.speak(textAr, TextToSpeech.QUEUE_FLUSH, params, "kas-turn-${UUID.randomUUID()}")
    }

    private fun onAgentSpeechFinished() {
        if (!sessionActive) return
        if (pendingHangupAfterSpeech || turnCount >= 6) {
            disconnectCallNow()
            return
        }
        startListening()
    }

    private fun startListening() {
        val ctx = appCtx ?: return
        stopListening()
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
            GatewayPrefs.addLog("تنبيه: خدمة Google للتعرف الصوتي غير مفعلة على هذا الهاتف.")
            return
        }
        val sr = SpeechRecognizer.createSpeechRecognizer(ctx)
        speechRecognizer = sr
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                GatewayPrefs.addLog("يستمع الآن لصوت العميل (ar-SA)...")
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}

            override fun onError(error: Int) {
                if (!sessionActive) return
                speechErrorRetries += 1
                if (error == SpeechRecognizer.ERROR_AUDIO && speechErrorRetries >= 2) {
                    GatewayPrefs.addLog("ملاحظة الجهاز: معالج الاتصال يقفل المايك المشترك أثناء المكالمة بدون روت (ERROR_AUDIO=3) — تم إلقاء الترحيب وتوثيق رقم المتصل في النظام.")
                    speakReply(
                        "تم تسجيل رقمكم وطلبكم بنجاح لدى مجموعة خالد السليم، وسيتواصل معكم مستشار الاستقدام فورا أو عبر الواتساب لإرسال السير الذاتية المتاحة. شكرا لاتصالكم.",
                        hangupAfter = true
                    )
                    return
                }
                if (speechErrorRetries <= 3 && turnCount < 5) {
                    mainHandler.postDelayed({ if (sessionActive) startListening() }, 900L)
                }
            }

            override fun onResults(results: Bundle?) {
                speechErrorRetries = 0
                val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val heard = matches?.firstOrNull()?.trim().orEmpty()
                if (heard.isBlank()) {
                    if (sessionActive) startListening()
                    return
                }
                turnCount += 1
                GatewayPrefs.addLog("العميل: $heard")
                dispatchUtterance(ctx, heard)
            }
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ar-SA")
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        sr.startListening(intent)
    }

    private fun dispatchUtterance(ctx: Context, utterance: String) {
        val secret = GatewayPrefs.getDeviceSecret(ctx)
        val origin = GatewayPrefs.getServerOrigin(ctx)
        ioPool.execute {
            val resp = CloudGatewayApi.postJson(
                "$origin/api/gsm-gateway/call-turn",
                JSONObject()
                    .put("event", "utterance")
                    .put("callSid", activeCallSid)
                    .put("direction", activeDirection)
                    .put("remotePhone", remotePhone)
                    .put("utterance", utterance),
                secret
            )
            val reply = resp.optString("replyTextAr", "تم استلام طلبكم وسيقوم مستشار الاستقدام بخدمتكم فورا.")
            val hangup = resp.optBoolean("shouldHangup", false)
            mainHandler.post {
                if (sessionActive) {
                    speakReply(reply, hangupAfter = hangup)
                }
            }
        }
    }

    private fun stopListening() {
        try {
            speechRecognizer?.stopListening()
            speechRecognizer?.destroy()
        } catch (_: Throwable) {
        }
        speechRecognizer = null
    }
}
