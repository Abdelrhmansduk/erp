package sa.alsulaim.gsmgateway

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

object CloudGatewayApi {

    fun postJson(
        urlStr: String,
        payload: JSONObject,
        gatewaySecret: String? = null,
        timeoutMs: Int = 10_000
    ): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            doInput = true
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Accept", "application/json")
            if (!gatewaySecret.isNullOrBlank()) {
                setRequestProperty("X-Gateway-Secret", gatewaySecret)
            }
        }
        return try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payload.toString())
                writer.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val text = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            if (text.isBlank()) JSONObject().put("ok", code in 200..299) else JSONObject(text)
        } catch (e: Throwable) {
            JSONObject().put("ok", false).put("error", e.message ?: "network_error")
        } finally {
            conn.disconnect()
        }
    }
}
