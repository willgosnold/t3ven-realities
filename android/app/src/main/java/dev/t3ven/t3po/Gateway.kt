package dev.t3ven.t3po

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class GatewayException(val status: Int, message: String) : IOException(message)

/** Where words go: T-3PO, or one thread, answering its question when it asks one. */
sealed interface Target {
    data object T3po : Target

    data class Thread(val id: String, val name: String, val answers: Boolean) : Target
}

/** The word the phone shows once the gateway says what happened. */
fun resultWord(result: String): String = when (result) {
    "steered" -> "Steered"
    "started" -> "Started"
    "queued" -> "Queued"
    "answered" -> "Answered"
    "snoozed" -> "Snoozed"
    "settled" -> "Settled"
    else -> "Sent"
}

/**
 * The gateway's HTTP API, version 1. Blocking: call it off the main thread. No T3 protocol lives
 * here; the gateway holds it.
 */
class Gateway(private val base: String, private val secret: String) {
    fun deck(): Deck = Deck.parse(request("GET", "/v1/deck", null))

    /** Sends words and returns what happened: steered, started, queued or answered. */
    fun say(to: Target, text: String): String = when (to) {
        Target.T3po -> post("/v1/t3po/say", JSONObject().put("text", text))
        is Target.Thread -> post(thread(to.id, if (to.answers) "answer" else "say"), JSONObject().put("text", text))
    }

    fun settle(threadId: String): String = post(thread(threadId, "settle"), JSONObject())

    fun snooze(threadId: String, hours: Int): String = post(thread(threadId, "snooze"), JSONObject().put("hours", hours))

    /** The event stream, open. The caller reads it line by line and closes it. */
    fun events(): HttpURLConnection {
        val conn = open("GET", "/v1/events", readTimeoutMs = 45_000)
        conn.setRequestProperty("accept", "text/event-stream")
        check(conn)
        return conn
    }

    private fun thread(id: String, action: String) = "/v1/threads/${URLEncoder.encode(id, "UTF-8")}/$action"

    private fun post(path: String, body: JSONObject): String =
        JSONObject(request("POST", path, body.toString())).optString("result", "sent")

    private fun open(method: String, path: String, readTimeoutMs: Int = 15_000): HttpURLConnection {
        val conn = URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10_000
        conn.readTimeout = readTimeoutMs
        if (secret.isNotEmpty()) conn.setRequestProperty("authorization", "Bearer $secret")
        return conn
    }

    private fun request(method: String, path: String, body: String?): String {
        val conn = open(method, path)
        try {
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("content-type", "application/json")
                conn.outputStream.use { it.write(body.toByteArray()) }
            }
            check(conn)
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun check(conn: HttpURLConnection) {
        val status = conn.responseCode
        if (status in 200..299) return
        val error = runCatching {
            JSONObject(conn.errorStream.bufferedReader().use { it.readText() }).optString("error")
        }.getOrNull()
        conn.disconnect()
        throw GatewayException(status, error?.takeIf { it.isNotEmpty() } ?: "gateway said $status")
    }
}
