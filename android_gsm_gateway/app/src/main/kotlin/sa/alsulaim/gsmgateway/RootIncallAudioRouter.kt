package sa.alsulaim.gsmgateway

import android.os.Build
import java.io.BufferedReader
import java.io.DataOutputStream
import java.io.InputStreamReader

/**
 * Root (`su`) Audio HAL & Telecom Privilege Engine (Option 3: Rooted Android GSM Gateway).
 *
 * 1. Promotes `sa.alsulaim.gsmgateway` via Root `su`:
 *    - Grants runtime microphone & telephony permissions (`pm grant`)
 *    - Assigns `android.app.role.DIALER` (`cmd role add-role-holder`)
 *    - Exempts app from Doze battery restrictions (`dumpsys deviceidle whitelist`)
 * 2. Configures TinyALSA (`tinymix`) In-Call Music / Voice Uplink routes on Qualcomm Snapdragon,
 *    MediaTek, and Exynos modems so Noura/Faris TTS injects directly into the cellular GSM call
 *    without requiring an external speakerphone (falling back cleanly if `tinymix` is absent).
 */
object RootIncallAudioRouter {

    data class RootProbeResult(
        val rootGranted: Boolean,
        val chipset: String,
        val halSupported: Boolean,
        val summaryAr: String
    )

    @Volatile
    var cachedRootGranted: Boolean = false

    @Volatile
    var cachedChipset: String = Build.HARDWARE ?: "android"

    @Volatile
    var cachedHalSupported: Boolean = false

    private fun runSuCommands(commands: List<String>, timeoutMs: Long = 4500L): Pair<Int, String> {
        return try {
            val proc = Runtime.getRuntime().exec("su")
            val os = DataOutputStream(proc.outputStream)
            for (cmd in commands) {
                os.writeBytes("$cmd\n")
            }
            os.writeBytes("exit\n")
            os.flush()

            val outBuilder = StringBuilder()
            val readerThread = Thread {
                try {
                    BufferedReader(InputStreamReader(proc.inputStream)).use { br ->
                        var line: String?
                        while (br.readLine().also { line = it } != null) {
                            outBuilder.append(line).append('\n')
                        }
                    }
                } catch (_: Throwable) {
                }
            }
            readerThread.start()
            readerThread.join(timeoutMs)
            val code = try {
                proc.exitValue()
            } catch (_: IllegalThreadStateException) {
                proc.destroy()
                -1
            }
            Pair(code, outBuilder.toString())
        } catch (e: Throwable) {
            Pair(-1, e.message ?: "")
        }
    }

    fun checkRootAndPromoteApp(packageName: String): RootProbeResult {
        val (code, output) = runSuCommands(
            listOf(
                "id",
                "getprop ro.board.platform",
                "pm grant $packageName android.permission.RECORD_AUDIO 2>/dev/null || true",
                "pm grant $packageName android.permission.CALL_PHONE 2>/dev/null || true",
                "pm grant $packageName android.permission.READ_PHONE_STATE 2>/dev/null || true",
                "pm grant $packageName android.permission.READ_CALL_LOG 2>/dev/null || true",
                "pm grant $packageName android.permission.ANSWER_PHONE_CALLS 2>/dev/null || true",
                "pm grant $packageName android.permission.POST_NOTIFICATIONS 2>/dev/null || true",
                "cmd role add-role-holder --user 0 android.app.role.DIALER $packageName 2>/dev/null || true",
                "dumpsys deviceidle whitelist +$packageName 2>/dev/null || true",
                "tinymix 2>/dev/null | grep -i -E 'Incall_Music|Speech_MD|Voice_MD|ABOX' | head -n 6 || true"
            )
        )

        val isRoot = code == 0 && output.contains("uid=0")
        cachedRootGranted = isRoot

        val lines = output.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val platformLine = lines.getOrNull(1) ?: (Build.HARDWARE ?: "unknown")
        cachedChipset = platformLine

        val hasHalMixer = output.contains("Incall_Music", ignoreCase = true) ||
            output.contains("Speech_MD", ignoreCase = true) ||
            output.contains("Voice_MD", ignoreCase = true) ||
            output.contains("ABOX", ignoreCase = true)
        cachedHalSupported = isRoot && hasHalMixer

        val summary = when {
            isRoot && hasHalMixer ->
                "صلاحية Root مفعلة ($platformLine) — تم كشف مسار حقن الصوت الرقمي الداخلي (Incall_Music HAL) وتعيين تطبيق الهاتف الافتراضي."
            isRoot ->
                "صلاحية Root مفعلة ($platformLine) وتم منح صلاحيات المقسم وتعيين الهاتف الافتراضي (يعمل بوضع التمرير الصوتي التكيفي)."
            else ->
                "لم يتم منح صلاحية Root (su) بعد — سيعمل التطبيق بوضع السبيكر الذكي متناوب الأدوار احتياطيا."
        }
        GatewayPrefs.addLog(summary)
        return RootProbeResult(isRoot, cachedChipset, cachedHalSupported, summary)
    }

    fun enableIncallAudioInjection(): Boolean {
        if (!cachedRootGranted) return false
        val (code, out) = runSuCommands(
            listOf(
                // Qualcomm Snapdragon ASoC Incall Music Delivery
                "tinymix 'Incall_Music Audio Mixer MultiMedia1' 1 2>/dev/null && echo HAL_OK || true",
                "tinymix 'Incall_Music_2 Audio Mixer MultiMedia1' 1 2>/dev/null && echo HAL_OK || true",
                "tinymix 'Incall_Music Audio Mixer MultiMedia2' 1 2>/dev/null && echo HAL_OK || true",
                "tinymix 'Incall_Music_2 Audio Mixer MultiMedia2' 1 2>/dev/null && echo HAL_OK || true",
                // MediaTek Speech Modem Uplink
                "tinymix 'Speech_MD_Usage' 1 2>/dev/null && echo HAL_OK || true",
                "tinymix 'DL1_CH1 Switch' 1 2>/dev/null || true",
                // Boost voice call stream cleanly
                "cmd media_session volume --stream 0 --set 10 2>/dev/null || true",
                "cmd media_session volume --stream 3 --set 12 2>/dev/null || true"
            )
        )
        val ok = code == 0 && (out.contains("HAL_OK") || cachedHalSupported)
        GatewayPrefs.lastRootHalActive = ok
        return ok
    }

    fun disableIncallAudioInjection() {
        if (!cachedRootGranted) return
        runSuCommands(
            listOf(
                "tinymix 'Incall_Music Audio Mixer MultiMedia1' 0 2>/dev/null || true",
                "tinymix 'Incall_Music_2 Audio Mixer MultiMedia1' 0 2>/dev/null || true",
                "tinymix 'Incall_Music Audio Mixer MultiMedia2' 0 2>/dev/null || true",
                "tinymix 'Incall_Music_2 Audio Mixer MultiMedia2' 0 2>/dev/null || true"
            )
        )
        GatewayPrefs.lastRootHalActive = false
    }
}
