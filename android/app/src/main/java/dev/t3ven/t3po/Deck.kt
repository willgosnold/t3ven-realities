package dev.t3ven.t3po

import org.json.JSONArray
import org.json.JSONObject

/** Why a card waits, in the deck's order. The gateway's `kind`. */
enum class Kind(val wire: String) {
    ASKING("asking"),
    APPROVAL("approval"),
    FAILED("failed"),
    FINISHED("finished"),
    SEEN("seen");

    companion object {
        fun of(wire: String): Kind = entries.firstOrNull { it.wire == wire } ?: SEEN
    }
}

/** One thread waiting for the operator, as the gateway's `GET /v1/deck` sends it. */
data class Card(
    val id: String,
    val project: String?,
    val title: String,
    val kind: Kind,
    val glyph: String,
    val lines: List<String>,
    val suggestion: String?,
    val stoppedAt: String,
    /** The machine the thread lives on, while the deck holds more than one. Null with one. */
    val machine: String? = null,
) {
    /** `project: title on machine`, or the title alone for T-3PO, and the machine only while the deck mixes them. */
    val name: String get() = (if (project.isNullOrEmpty()) title else "$project: $title") + (machine?.let { " on $it" } ?: "")

    /** `+ project: title`, as the glasses head a card. */
    val heading: String get() = if (glyph.isEmpty()) name else "$glyph $name"
}

data class Deck(val cards: List<Card>, val working: Int, val t3: String) {
    companion object {
        val EMPTY = Deck(emptyList(), 0, "connecting")

        /** Decodes the gateway's deck. Unknown fields are ignored; a card without an id is dropped. */
        fun parse(json: String): Deck {
            val o = JSONObject(json)
            val cards = o.optJSONArray("cards") ?: JSONArray()
            return Deck(
                cards = (0 until cards.length()).mapNotNull { i -> cards.optJSONObject(i)?.let(::card) },
                working = o.optInt("working", 0),
                t3 = o.optString("t3", "connecting"),
            )
        }

        private fun card(o: JSONObject): Card? {
            val id = o.optString("id")
            if (id.isEmpty()) return null
            val lines = o.optJSONArray("lines") ?: JSONArray()
            return Card(
                id = id,
                project = o.stringOrNull("project"),
                title = o.optString("title"),
                kind = Kind.of(o.optString("kind")),
                glyph = o.optString("glyph"),
                lines = (0 until lines.length()).map { lines.optString(it) }.filter { it.isNotBlank() },
                suggestion = o.stringOrNull("suggestion"),
                stoppedAt = o.optString("stoppedAt"),
                machine = o.stringOrNull("machine"),
            )
        }

        private fun JSONObject.stringOrNull(key: String): String? =
            if (isNull(key)) null else optString(key).takeIf { it.isNotEmpty() }
    }
}
