package dev.t3ven.t3po

/** What a card's notification shows. Pure, so the words are tested on the JVM. */
data class CardView(
    val title: String,
    val text: String,
    val expanded: String,
    val actions: List<CardAction>,
    /** Questions, approvals and failures interrupt; finishes are quieter. */
    val urgent: Boolean,
)

sealed interface CardAction {
    val label: String

    /** Sends T3 Code's suggestion as it is. A long one opens the talk sheet so it is read before it goes. */
    data class Send(override val label: String, val text: String, val confirmFirst: Boolean) : CardAction

    /** Inline text. Answers a question, otherwise messages the thread. */
    data class Reply(override val label: String, val answers: Boolean) : CardAction

    data object Settle : CardAction {
        override val label = "Settle"
    }
}

private const val LABEL_MAX = 28

private val FALLBACK = mapOf(
    Kind.ASKING to "Asking you a question.",
    Kind.APPROVAL to "Waiting for an approval.",
    Kind.FAILED to "Failed.",
    Kind.FINISHED to "Finished.",
    Kind.SEEN to "Finished.",
)

fun viewOf(card: Card): CardView {
    val lines = card.lines.ifEmpty { listOf(FALLBACK.getValue(card.kind)) }
    val actions = buildList {
        card.suggestion?.let { s ->
            val fits = s.length + 7 <= LABEL_MAX
            add(CardAction.Send(if (fits) "Send \"$s\"" else "Send \"${s.take(LABEL_MAX - 10).trimEnd()}...\"", s, confirmFirst = !fits))
        }
        add(CardAction.Reply(if (card.kind == Kind.ASKING) "Answer" else "Reply", answers = card.kind == Kind.ASKING))
        add(CardAction.Settle)
    }
    return CardView(
        title = card.heading,
        text = lines.first(),
        expanded = lines.joinToString("\n"),
        actions = actions,
        urgent = card.kind == Kind.ASKING || card.kind == Kind.APPROVAL || card.kind == Kind.FAILED,
    )
}

/** What the phone already shows for a card: the stop it alerted for and the words it shows. */
data class Shown(val stoppedAt: String, val digest: String)

fun shownOf(card: Card) = Shown(card.stoppedAt, viewOf(card).let { "${it.title}\n${it.expanded}\n${it.actions.map(CardAction::label)}" })

sealed interface Op {
    /** Post or replace the card's notification. `alert` rings: a new card, or a new stop of a known one. */
    data class Post(val card: Card, val alert: Boolean) : Op

    data class Cancel(val id: String) : Op
}

/**
 * From what the phone shows to what the deck says. A card that only changed its words updates in
 * place without ringing again. A finish the operator already saw never rings.
 */
fun plan(shown: Map<String, Shown>, deck: Deck): List<Op> {
    val ids = deck.cards.mapTo(HashSet()) { it.id }
    val cancels = shown.keys.filter { it !in ids }.map { Op.Cancel(it) }
    val posts = deck.cards.mapNotNull { card ->
        val before = shown[card.id]
        val now = shownOf(card)
        when {
            before == now -> null
            else -> Op.Post(card, alert = card.kind != Kind.SEEN && before?.stoppedAt != card.stoppedAt)
        }
    }
    return cancels + posts
}

/** What to read aloud for this deck: each finish that is new since `shown`, outcome lines and all. */
fun spoken(shown: Map<String, Shown>, deck: Deck): List<String> =
    deck.cards
        .filter { it.kind == Kind.FINISHED && shown[it.id]?.stoppedAt != it.stoppedAt }
        .map { card -> (listOf("${card.name}.") + card.lines).joinToString(" ") }

/** The ongoing notification's line: how many wait and how many work. */
fun summary(deck: Deck, online: Boolean): String = when {
    !online -> "Gateway offline. Retrying."
    deck.t3 != "live" -> "T3 is ${deck.t3}."
    deck.cards.isEmpty() -> "All clear. ${deck.working} working."
    else -> "${deck.cards.size} waiting. ${deck.working} working."
}
