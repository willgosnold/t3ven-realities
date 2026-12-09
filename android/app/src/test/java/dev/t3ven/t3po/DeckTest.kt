package dev.t3ven.t3po

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DeckTest {
    // The shape `GET /v1/deck` sends, cut from the gateway's test run against the fake T3.
    private val json = """
        {"version":1,"working":2,"t3":"live","cards":[
          {"id":"fake-question","project":"web","title":"which migration first","kind":"asking","glyph":"?",
           "lines":["Squash the two billing migrations into one, or keep them separate?","- Squash","- Keep separate"],
           "suggestion":null,"stoppedAt":"2026-12-07T10:00:09.000Z"},
          {"id":"t3po","project":null,"title":"T-3PO","kind":"finished","glyph":"+","lines":["Rebase replays commits."],
           "suggestion":"commit this","stoppedAt":"2026-12-07T10:01:00.000Z","extra":true},
          {"id":"","title":"no id"},
          {"id":"odd","title":"from a newer gateway","kind":"sleeping","lines":[]},
          {"id":"far","project":"rig","title":"bench the new kernel","machine":"elitebook","kind":"finished","glyph":"+","lines":["4% faster."]}
        ]}
    """.trimIndent()

    @Test
    fun `decodes the cards in the gateway's order`() {
        val deck = Deck.parse(json)
        assertEquals(2, deck.working)
        assertEquals("live", deck.t3)
        assertEquals(listOf("fake-question", "t3po", "odd", "far"), deck.cards.map { it.id })
        val q = deck.cards[0]
        assertEquals(Kind.ASKING, q.kind)
        assertEquals("? web: which migration first", q.heading)
        assertEquals(3, q.lines.size)
        assertNull(q.suggestion)
    }

    @Test
    fun `a card without a project is named by its title`() {
        val t3po = Deck.parse(json).cards[1]
        assertNull(t3po.project)
        assertEquals("+ T-3PO", t3po.heading)
        assertEquals("commit this", t3po.suggestion)
    }

    @Test
    fun `an unknown kind reads as a seen finish`() {
        assertEquals(Kind.SEEN, Deck.parse(json).cards[2].kind)
    }

    @Test
    fun `a card from another machine says which, and one from a lone machine does not`() {
        val cards = Deck.parse(json).cards
        assertEquals("+ rig: bench the new kernel on elitebook", cards[3].heading)
        assertNull(cards[0].machine)
    }
}
