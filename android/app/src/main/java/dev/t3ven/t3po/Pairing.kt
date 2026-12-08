package dev.t3ven.t3po

import java.net.URI
import java.net.URLDecoder

/** Where the gateway is and the secret it wants. */
data class Pairing(val gateway: String, val secret: String)

/** bob's gateway on the tailnet, where the operator needs no secret. */
const val DEFAULT_GATEWAY = "https://bob.tail3b824a.ts.net/t3po"

private val PAIR = Regex("""^t3po://pair\?(.+)$""")

/**
 * A pair link from `bun gateway/pair.ts`: `t3po://pair?gateway=<url>&secret=<secret>`. Null for
 * anything else, so a pasted bare secret is handled by the caller.
 */
fun parsePairLink(text: String): Pairing? {
    val query = PAIR.find(text.trim())?.groupValues?.get(1) ?: return null
    val params = query.split('&').mapNotNull { part ->
        val eq = part.indexOf('=')
        if (eq <= 0) null else part.substring(0, eq) to URLDecoder.decode(part.substring(eq + 1), "UTF-8")
    }.toMap()
    val gateway = params["gateway"]?.let(::gatewayUrl) ?: return null
    val secret = params["secret"]?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    return Pairing(gateway, secret)
}

/** The gateway's base URL, without a trailing slash, or null when it is not an http(s) URL with a host. */
fun gatewayUrl(text: String): String? {
    val url = text.trim().trimEnd('/')
    val uri = runCatching { URI(url) }.getOrNull() ?: return null
    if (uri.scheme != "https" && uri.scheme != "http") return null
    if (uri.host.isNullOrEmpty()) return null
    return url
}

/** The pocket page next to the gateway, on the same origin: `https://host/t3ven/pocket.html`. */
fun defaultPocketUrl(gateway: String): String? {
    val uri = runCatching { URI(gateway) }.getOrNull() ?: return null
    if (uri.host.isNullOrEmpty()) return null
    val port = if (uri.port >= 0) ":${uri.port}" else ""
    return "${uri.scheme}://${uri.host}$port/t3ven/pocket.html"
}

/** The words a share carries: the subject, then the text, without repeating one inside the other. */
fun sharedText(subject: String?, text: String?): String {
    val s = subject?.trim().orEmpty()
    val t = text?.trim().orEmpty()
    return when {
        s.isEmpty() -> t
        t.isEmpty() || t.contains(s) -> t.ifEmpty { s }
        else -> "$s\n$t"
    }
}
