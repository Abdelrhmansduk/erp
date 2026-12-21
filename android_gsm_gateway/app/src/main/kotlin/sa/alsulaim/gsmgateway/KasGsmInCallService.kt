package sa.alsulaim.gsmgateway

import android.os.Handler
import android.os.Looper
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.InCallService
import android.telecom.VideoProfile

/**
 * Engine A: Official Android Telecom InCallService (active when set as Default Phone App).
 * Knows the exact millisecond the remote customer answers (`Call.STATE_ACTIVE`).
 */
class KasGsmInCallService : InCallService() {

    companion object {
        @Volatile
        var activeCallsCount: Int = 0

        @Volatile
        private var currentInstance: KasGsmInCallService? = null

        fun disconnectActiveTelecomCall(): Boolean {
            val svc = currentInstance ?: return false
            val c = svc.activeCall ?: return false
            return try {
                c.disconnect()
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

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
        currentInstance = this
        AiCallEngine.ensureInitialized(applicationContext)
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        currentInstance = this
        activeCall = call
        activeCallsCount = calls.size.coerceAtLeast(1)
        remotePhone = call.details?.handle?.schemeSpecificPart ?: "unknown"
        call.registerCallback(callCallback)

        @Suppress("DEPRECATION")
        val state = call.state
        if (state == Call.STATE_RINGING) {
            activeDirection = "inbound"
            GatewayPrefs.currentCallState = "RINGING_IN"
            GatewayPrefs.activeRemotePhone = remotePhone
            GatewayPrefs.activeDirection = "inbound"
            GatewayPrefs.addLog("[InCallService] مكالمة واردة من ($remotePhone) — رد تلقائي خلال 1.2ث...")
            KasGatewayForegroundService.triggerImmediateSync()
            mainHandler.postDelayed({
                try {
                    call.answer(VideoProfile.STATE_AUDIO_ONLY)
                } catch (e: Throwable) {
                    GatewayPrefs.addLog("خطأ الرد في InCallService: ${e.message}")
                }
            }, 1200L)
        } else {
            activeDirection = "outbound"
            GatewayPrefs.currentCallState = "DIALING_OUT"
            GatewayPrefs.activeRemotePhone = remotePhone
            GatewayPrefs.activeDirection = "outbound"
            GatewayPrefs.addLog("[InCallService] يرن الآن لدى العميل ($remotePhone) — بانتظار فتح العميل للخط...")
            KasGatewayForegroundService.triggerImmediateSync()
            handleState(call, state)
        }
    }

    private fun enforceCallAudioRoute() {
        val prefMode = GatewayPrefs.getPreferredAudioMode(applicationContext)
        @Suppress("DEPRECATION")
        if (prefMode == "wired_noroot") {
            setAudioRoute(CallAudioState.ROUTE_WIRED_OR_EARPIECE)
        } else {
            // Both "pc_bridge" and "speaker_noroot" require 100% max loudspeaker!
            setAudioRoute(CallAudioState.ROUTE_SPEAKER)
        }
        AiCallEngine.applyAudioRouting(applicationContext)
    }

    private fun handleState(call: Call, state: Int) {
        if (state == Call.STATE_ACTIVE) {
            // Assert speakerphone at 0ms, 450ms, and 1200ms so Samsung One UI never reverts to earpiece!
            enforceCallAudioRoute()
            mainHandler.postDelayed({ if (activeCall != null) enforceCallAudioRoute() }, 450L)
            mainHandler.postDelayed({ if (activeCall != null) enforceCallAudioRoute() }, 1200L)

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
            KasGatewayForegroundService.triggerImmediateSync()
        }
    }

    override fun onCallRemoved(call: Call) {
        call.unregisterCallback(callCallback)
        if (activeCall === call) {
            activeCall = null
        }
        activeCallsCount = calls.size.coerceAtLeast(0)
        AiCallEngine.onCallDisconnected(applicationContext)
        KasGatewayForegroundService.triggerImmediateSync()
        super.onCallRemoved(call)
    }

    override fun onDestroy() {
        if (currentInstance === this) {
            currentInstance = null
        }
        activeCallsCount = 0
        super.onDestroy()
    }
}
