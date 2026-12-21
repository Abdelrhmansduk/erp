package sa.alsulaim.gsmgateway

import android.os.Handler
import android.os.Looper
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.InCallService
import android.telecom.VideoProfile

/**
 * Engine A: Official Android Telecom InCallService (active when set as Default Phone App).
 */
class KasGsmInCallService : InCallService() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeCall: Call? = null
    private var activeDirection: String = "inbound"
    private var remotePhone: String = ""

    private val callCallback = object : Call.Callback() {
        override fun onStateChanged(call: Call, state: Int) {
            handleState(call, state)
        }
    }

    override fun onCreate() {
        super.onCreate()
        AiCallEngine.ensureInitialized(applicationContext)
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        activeCall = call
        remotePhone = call.details?.handle?.schemeSpecificPart ?: "unknown"
        call.registerCallback(callCallback)

        @Suppress("DEPRECATION")
        val state = call.state
        if (state == Call.STATE_RINGING) {
            activeDirection = "inbound"
            GatewayPrefs.currentCallState = "RINGING_IN"
            GatewayPrefs.addLog("[InCallService] مكالمة واردة من ($remotePhone) — رد تلقائي خلال 1.5ث...")
            mainHandler.postDelayed({
                try {
                    call.answer(VideoProfile.STATE_AUDIO_ONLY)
                } catch (e: Throwable) {
                    GatewayPrefs.addLog("خطأ الرد في InCallService: ${e.message}")
                }
            }, 1500L)
        } else {
            activeDirection = "outbound"
            GatewayPrefs.currentCallState = "DIALING_OUT"
            GatewayPrefs.addLog("[InCallService] مكالمة صادرة إلى ($remotePhone)...")
            handleState(call, state)
        }
    }

    private fun handleState(call: Call, state: Int) {
        if (state == Call.STATE_ACTIVE) {
            val prefMode = GatewayPrefs.getPreferredAudioMode(applicationContext)
            @Suppress("DEPRECATION")
            if (prefMode == "wired_noroot") {
                setAudioRoute(CallAudioState.ROUTE_WIRED_OR_EARPIECE)
            } else if (prefMode == "speaker_noroot") {
                setAudioRoute(CallAudioState.ROUTE_SPEAKER)
            }
            AiCallEngine.onCallConnected(
                context = applicationContext,
                phone = remotePhone,
                direction = activeDirection,
                onRequestDisconnect = {
                    try {
                        call.disconnect()
                    } catch (_: Throwable) {
                    }
                }
            )
        }
    }

    override fun onCallRemoved(call: Call) {
        call.unregisterCallback(callCallback)
        activeCall = null
        AiCallEngine.onCallDisconnected(applicationContext)
        super.onCallRemoved(call)
    }
}
