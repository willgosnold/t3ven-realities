package dev.t3ven.t3po

import org.junit.Assert.assertEquals
import org.junit.Test

class SseParserTest {
    private fun parse(text: String): List<SseEvent> {
        val p = SseParser()
        return text.split("\n").mapNotNull(p::line)
    }

    @Test
    fun `reads named events and skips keep-alives and retry`() {
        val events = parse("retry: 3000\n\nevent: deck\ndata: {\"a\":1}\n\n: keep-alive\n\nevent: deck\ndata: {\"a\":2}\n\n")
        assertEquals(listOf(SseEvent("deck", "{\"a\":1}"), SseEvent("deck", "{\"a\":2}")), events)
    }

    @Test
    fun `joins multi-line data and defaults the name`() {
        assertEquals(listOf(SseEvent("message", "one\ntwo")), parse("data: one\ndata:two\n\n"))
    }

    @Test
    fun `an event cut off before its blank line is not delivered`() {
        assertEquals(emptyList<SseEvent>(), parse("event: deck\ndata: {"))
    }
}
