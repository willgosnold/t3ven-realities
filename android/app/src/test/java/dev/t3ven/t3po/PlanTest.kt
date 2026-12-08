package dev.t3ven.t3po

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlanTest {
    private fun card(
        id: String = "t1",
        kind: Kind = Kind.FINISHED,
        lines: List<String> = listOf("redirect loop fixed.", "12 auth tests pass."),
        suggestion: String? = null,
        stoppedAt: String = "2026-12-08T10:00:00Z",
    ) = Card(id, "api", "fix oauth", kind, mapOf(Kind.ASKING to "?", Kind.FAILED to "x", Kind.FINISHED to "+").getOrDefault(kind, ""), lines, suggestion, stoppedAt)

    private fun deck(vararg cards: Card) = Deck(cards.toList(), working = 1, t3 = "live")
    private fun shown(vararg cards: Card) = cards.associate { it.id to shownOf(it) }

    @Test
    fun `a new card rings`() {
        assertEquals(listOf(Op.Post(card(), alert = true)), plan(emptyMap(), deck(card())))
    }

    @Test
    fun `an unchanged card does nothing`() {
        assertEquals(emptyList<Op>(), plan(shown(card()), deck(card())))
    }

    @Test
    fun `new words on the same stop update without ringing`() {
        val now = card(suggestion = "commit this")
        assertEquals(listOf(Op.Post(now, alert = false)), plan(shown(card()), deck(now)))
    }

    @Test
    fun `a new stop of a known thread rings again`() {
        val next = card(kind = Kind.ASKING, stoppedAt = "2026-12-08T11:00:00Z")
        assertEquals(listOf(Op.Post(next, alert = true)), plan(shown(card()), deck(next)))
    }

    @Test
    fun `a finish already seen at the desk never rings`() {
        assertEquals(listOf(Op.Post(card(kind = Kind.SEEN), alert = false)), plan(emptyMap(), deck(card(kind = Kind.SEEN))))
    }

    @Test
    fun `a card that left the deck is cancelled`() {
        assertEquals(listOf(Op.Cancel("t1")), plan(shown(card()), deck()))
    }

    @Test
    fun `speaks each new finish once, outcome and all`() {
        val done = card()
        val asking = card(id = "t2", kind = Kind.ASKING)
        assertEquals(listOf("api: fix oauth. redirect loop fixed. 12 auth tests pass."), spoken(emptyMap(), deck(done, asking)))
        assertEquals(emptyList<String>(), spoken(shown(done), deck(done, asking)))
    }

    @Test
    fun `a card's notification leads with its glyph and offers the suggestion first`() {
        val view = viewOf(card(suggestion = "commit this"))
        assertEquals("+ api: fix oauth", view.title)
        assertEquals("redirect loop fixed.", view.text)
        assertEquals("redirect loop fixed.\n12 auth tests pass.", view.expanded)
        assertEquals(listOf("Send \"commit this\"", "Reply", "Settle"), view.actions.map { it.label })
        assertFalse((view.actions[0] as CardAction.Send).confirmFirst)
        assertFalse(view.urgent)
    }

    @Test
    fun `a long suggestion is cut on its button and read in full before it goes`() {
        val long = "apply the same rate limit to the stripe and github webhook handlers"
        val send = viewOf(card(suggestion = long)).actions[0] as CardAction.Send
        assertTrue(send.label.length <= 28)
        assertTrue(send.confirmFirst)
        assertEquals(long, send.text)
    }

    @Test
    fun `a question is answered and interrupts`() {
        val view = viewOf(card(kind = Kind.ASKING, lines = emptyList()))
        assertEquals("Asking you a question.", view.text)
        assertEquals(CardAction.Reply("Answer", answers = true), view.actions[0])
        assertTrue(view.urgent)
    }

    @Test
    fun `the ongoing line counts waiting and working`() {
        assertEquals("1 waiting. 1 working.", summary(deck(card()), online = true))
        assertEquals("All clear. 1 working.", summary(deck(), online = true))
        assertEquals("Gateway offline. Retrying.", summary(deck(card()), online = false))
        assertEquals("T3 is offline.", summary(Deck(emptyList(), 0, "offline"), online = true))
    }
}
