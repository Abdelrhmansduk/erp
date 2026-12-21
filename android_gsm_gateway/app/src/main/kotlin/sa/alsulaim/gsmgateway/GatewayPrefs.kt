package sa.alsulaim.gsmgateway

import android.content.Context
import android.os.Handler
import android.os.Looper
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

object GatewayPrefs {
    private const val PREFS_NAME = "kas_gsm_gateway_prefs"
    private val mainHandler = Handler(Looper.getMainLooper())
    private val listeners = CopyOnWriteArrayList<() -> Unit>()
    private val logs = ArrayList<String>()

    @Volatile
    var currentCallState: String = "IDLE"

    @Volatile
    var activeCallSid: String = ""

    @Volatile
    var activeRemotePhone: String = ""

    @Volatile
    var activeDirection: String = "inbound"

    @Volatile
    var pendingOpeningPromptAr: String? = null

    @Volatile
    var lastRootHalActive: Boolean = false

    // Audio routing modes for No-Root phones:
    // "pc_bridge" (default: PC speaker plays Faris/Noura bypassing phone AEC!) | "speaker_noroot" | "wired_noroot" | "root_hal"
    fun getPreferredAudioMode(ctx: Context): String =
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString("preferred_audio_mode_v16", "pc_bridge") ?: "pc_bridge"

    fun setPreferredAudioMode(ctx: Context, mode: String) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString("preferred_audio_mode_v16", mode).apply()
        notifyChange()
    }

    fun getServerOrigin(ctx: Context): String =
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString("server_origin", "https://kas-erp.com") ?: "https://kas-erp.com"

    fun setServerOrigin(ctx: Context, origin: String) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString("server_origin", origin.trim().trimEnd('/')).apply()
        notifyChange()
    }

    fun getSimPhone(ctx: Context): String =
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString("sim_phone", "0543389314") ?: "0543389314"

    fun setSimPhone(ctx: Context, phone: String) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString("sim_phone", phone.trim()).apply()
        notifyChange()
    }

    fun getCompanyId(ctx: Context): String =
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString("company_id", "SAF") ?: "SAF"

    fun setCompanyId(ctx: Context, companyId: String) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString("company_id", companyId.trim().uppercase(Locale.US)).apply()
        notifyChange()
    }

    fun getDeviceSecret(ctx: Context): String =
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString("device_secret", "") ?: ""

    fun setDeviceSecret(ctx: Context, secret: String) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString("device_secret", secret.trim()).apply()
        notifyChange()
    }

    fun isServiceEnabled(ctx: Context): Boolean =
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean("service_enabled", false)

    fun setServiceEnabled(ctx: Context, enabled: Boolean) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean("service_enabled", enabled).apply()
        notifyChange()
    }

    fun addLog(message: String) {
        val stamp = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        synchronized(logs) {
            logs.add(0, "[$stamp] $message")
            if (logs.size > 80) {
                logs.removeAt(logs.size - 1)
            }
        }
        notifyChange()
    }

    fun getLogsSnapshot(): List<String> = synchronized(logs) { ArrayList(logs) }

    fun addListener(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun removeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    fun notifyChange() {
        mainHandler.post {
            for (l in listeners) {
                try {
                    l.invoke()
                } catch (_: Throwable) {
                }
            }
        }
    }
}
