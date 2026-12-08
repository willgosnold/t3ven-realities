package dev.t3ven.t3po

import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/** The buttons on a card's notification: send the suggestion, reply inline, settle. */
class Actions : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val threadId = intent.getStringExtra(EXTRA_THREAD) ?: return
        val gateway = Prefs(context).gateway() ?: return
        val notifier = Notifier(context)
        val card = DeckStore.card(threadId)
        val text = when (intent.action) {
            SEND -> intent.getStringExtra(EXTRA_TEXT)
            REPLY -> RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_TEXT)?.toString()?.trim()
            else -> null
        }
        // Feedback at once: a settled card leaves before the network answers.
        if (intent.action == SETTLE) context.getSystemService(NotificationManager::class.java).cancel(threadId, Notifier.CARD_ID)

        val done = goAsync()
        Thread {
            try {
                val word = when (intent.action) {
                    SETTLE -> resultWord(gateway.settle(threadId))
                    SEND, REPLY -> {
                        if (text.isNullOrEmpty()) return@Thread
                        val to = Target.Thread(threadId, card?.name ?: "", answers = intent.action == REPLY && intent.getBooleanExtra(EXTRA_ANSWERS, false))
                        resultWord(gateway.say(to, text))
                    }
                    else -> return@Thread
                }
                // The card goes when the deck says the thread moved on; until then it says what happened.
                if (intent.action != SETTLE && card != null) notifier.post(card, alert = false, note = word, sent = text)
            } catch (e: Exception) {
                Log.w("t3po", "${intent.action} $threadId: $e")
                card?.let { notifier.post(it, alert = false, note = "Failed: ${e.message}") }
            } finally {
                done.finish()
            }
        }.start()
    }

    companion object {
        const val SEND = "dev.t3ven.t3po.SEND"
        const val REPLY = "dev.t3ven.t3po.REPLY"
        const val SETTLE = "dev.t3ven.t3po.SETTLE"
        const val KEY_TEXT = "text"
        private const val EXTRA_THREAD = "thread"
        private const val EXTRA_TEXT = "send"
        private const val EXTRA_ANSWERS = "answers"

        fun pending(
            context: Context,
            action: String,
            threadId: String,
            code: Int,
            text: String?,
            mutable: Boolean = false,
            answers: Boolean = false,
        ): PendingIntent {
            val intent = Intent(context, Actions::class.java)
                .setAction(action)
                .putExtra(EXTRA_THREAD, threadId)
                .putExtra(EXTRA_ANSWERS, answers)
            text?.let { intent.putExtra(EXTRA_TEXT, it) }
            // An inline reply needs a mutable intent so the system can add the typed words.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE)
            return PendingIntent.getBroadcast(context, code, intent, flags)
        }
    }
}
