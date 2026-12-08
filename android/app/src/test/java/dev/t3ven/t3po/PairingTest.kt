package dev.t3ven.t3po

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PairingTest {
    @Test
    fun `reads the link gateway pair prints`() {
        val link = "t3po://pair?gateway=https%3A%2F%2Fbob.tail3b824a.ts.net%2Ft3po&secret=abc123"
        assertEquals(Pairing("https://bob.tail3b824a.ts.net/t3po", "abc123"), parsePairLink(link))
    }

    @Test
    fun `refuses a link without both parts or with a bad address`() {
        assertNull(parsePairLink("t3po://pair?secret=abc"))
        assertNull(parsePairLink("t3po://pair?gateway=ftp%3A%2F%2Fx&secret=abc"))
        assertNull(parsePairLink("abc123"))
    }

    @Test
    fun `cleans a typed gateway address`() {
        assertEquals("https://bob.tail3b824a.ts.net/t3po", gatewayUrl(" https://bob.tail3b824a.ts.net/t3po/ "))
        assertEquals("http://10.0.2.2:8793", gatewayUrl("http://10.0.2.2:8793"))
        assertNull(gatewayUrl("bob.tail3b824a.ts.net"))
    }

    @Test
    fun `the pocket page sits on the gateway's origin`() {
        assertEquals("https://bob.tail3b824a.ts.net/t3ven/pocket.html", defaultPocketUrl("https://bob.tail3b824a.ts.net/t3po"))
        assertEquals("http://10.0.2.2:8793/t3ven/pocket.html", defaultPocketUrl("http://10.0.2.2:8793"))
    }

    @Test
    fun `a share keeps its subject unless the text already has it`() {
        assertEquals("Flaky test\nhttps://ci/run/1", sharedText("Flaky test", "https://ci/run/1"))
        assertEquals("see https://x", sharedText("https://x", "see https://x"))
        assertEquals("only text", sharedText(null, "only text"))
        assertEquals("only subject", sharedText("only subject", null))
    }
}
