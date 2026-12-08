package dev.t3ven.t3po

/** One server-sent event. */
data class SseEvent(val event: String, val data: String)

/**
 * Server-sent events, one line at a time (without its line ending). A blank line ends an event.
 * Comments, the keep-alive among them, and `retry:` are skipped.
 */
class SseParser {
    private var event = ""
    private val data = StringBuilder()
    private var hasData = false

    fun line(line: String): SseEvent? {
        if (line.isEmpty()) {
            val out = if (hasData) SseEvent(event.ifEmpty { "message" }, data.toString()) else null
            event = ""
            data.setLength(0)
            hasData = false
            return out
        }
        if (line.startsWith(":")) return null
        val colon = line.indexOf(':')
        val field = if (colon < 0) line else line.substring(0, colon)
        val value = if (colon < 0) "" else line.substring(colon + 1).removePrefix(" ")
        when (field) {
            "event" -> event = value
            "data" -> {
                if (hasData) data.append('\n')
                data.append(value)
                hasData = true
            }
        }
        return null
    }
}
