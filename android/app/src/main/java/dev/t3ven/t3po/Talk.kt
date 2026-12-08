package dev.t3ven.t3po

import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/** How the talk sheet is opened: for T-3PO, or for one card's thread, with words or listening. */
object Talk {
    private const val EXTRA_THREAD = "thread"
    private const val EXTRA_NAME = "name"
    private const val EXTRA_ANSWERS = "answers"
    const val EXTRA_TEXT = "text"

    fun forT3po(context: Context): Intent =
        Intent(context, TalkActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    fun forCard(context: Context, card: Card): Intent = forThread(context, Target.Thread(card.id, card.heading, card.kind == Kind.ASKING))

    fun forThread(context: Context, to: Target.Thread): Intent = forT3po(context)
        .putExtra(EXTRA_THREAD, to.id)
        .putExtra(EXTRA_NAME, to.name)
        .putExtra(EXTRA_ANSWERS, to.answers)

    fun target(intent: Intent): Target {
        val id = intent.getStringExtra(EXTRA_THREAD) ?: return Target.T3po
        return Target.Thread(id, intent.getStringExtra(EXTRA_NAME) ?: "", intent.getBooleanExtra(EXTRA_ANSWERS, false))
    }

    fun pending(context: Context, intent: Intent, code: Int): PendingIntent =
        PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}
