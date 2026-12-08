package dev.t3ven.t3po

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import java.time.Instant

/** Posts one notification per waiting card. The tag is the thread id. */
class Notifier(private val context: Context) {
    private val nm = context.getSystemService(NotificationManager::class.java)

    fun channels() {
        nm.createNotificationChannels(
            listOf(
                NotificationChannel(ASKS, "Asking or failed", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "A thread asks a question, waits on an approval, or failed."
                },
                NotificationChannel(DONE, "Finished", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "A thread finished. Its outcome is in the notification."
                },
                NotificationChannel(SEEN, "Seen at the desk", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "A finished thread you already opened in T3 Code. Shown, never rings."
                },
                NotificationChannel(STATUS, "Connection", NotificationManager.IMPORTANCE_MIN).apply {
                    description = "The gateway link that keeps the cards current."
                    setShowBadge(false)
                },
            ),
        )
    }

    /** What the phone shows now, read back from the notifications themselves, so a restart does not ring again. */
    fun shown(): Map<String, Shown> = nm.activeNotifications
        .filter { it.id == CARD_ID && it.tag != null }
        .associate { sbn ->
            val extras = sbn.notification.extras
            sbn.tag to Shown(extras.getString(EXTRA_STOPPED, ""), extras.getString(EXTRA_DIGEST, ""))
        }

    fun apply(ops: List<Op>) {
        for (op in ops) when (op) {
            is Op.Cancel -> nm.cancel(op.id, CARD_ID)
            is Op.Post -> post(op.card, op.alert, note = null)
        }
    }

    fun enabled(): Boolean = nm.areNotificationsEnabled()

    /** Posts the card. `note` is the word an action left on it (Steered, Failed: ...), and stops the reply spinner. */
    fun post(card: Card, alert: Boolean, note: String?, sent: String? = null) {
        val view = viewOf(card)
        val shown = shownOf(card)
        val channel = when {
            view.urgent -> ASKS
            card.kind == Kind.SEEN -> SEEN
            else -> DONE
        }
        val b = Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_t3po)
            .setContentTitle(view.title)
            .setContentText(view.text)
            .setStyle(Notification.BigTextStyle().bigText(view.expanded))
            .setOnlyAlertOnce(!alert)
            .setAutoCancel(false)
            .setCategory(if (view.urgent) Notification.CATEGORY_MESSAGE else Notification.CATEGORY_STATUS)
            .setContentIntent(Talk.pending(context, Talk.forCard(context, card), card.id.hashCode()))
            .addExtras(android.os.Bundle().apply {
                putString(EXTRA_STOPPED, shown.stoppedAt)
                putString(EXTRA_DIGEST, shown.digest)
            })
        // A server clock ahead of the phone's would read "in 2m"; a stop is never in the future.
        runCatching { Instant.parse(card.stoppedAt).toEpochMilli() }.getOrNull()?.let {
            b.setWhen(minOf(it, System.currentTimeMillis())).setShowWhen(true)
        }
        note?.let { b.setSubText(it) }
        sent?.let { b.setRemoteInputHistory(arrayOf(it)) }
        view.actions.forEachIndexed { i, action -> b.addAction(action(card, action, i)) }
        nm.notify(card.id, CARD_ID, b.build())
    }

    private fun action(card: Card, action: CardAction, index: Int): Notification.Action {
        val icon = Icon.createWithResource(context, R.drawable.ic_t3po)
        val code = card.id.hashCode() * 8 + index
        return when (action) {
            is CardAction.Send ->
                if (action.confirmFirst) {
                    val talk = Talk.forCard(context, card).putExtra(Talk.EXTRA_TEXT, action.text)
                    Notification.Action.Builder(icon, action.label, Talk.pending(context, talk, code)).build()
                } else {
                    Notification.Action.Builder(icon, action.label, Actions.pending(context, Actions.SEND, card.id, code, action.text)).build()
                }
            is CardAction.Reply ->
                Notification.Action.Builder(icon, action.label, Actions.pending(context, Actions.REPLY, card.id, code, null, mutable = true, answers = action.answers))
                    .addRemoteInput(RemoteInput.Builder(Actions.KEY_TEXT).setLabel(if (action.answers) "Your answer" else "Message").build())
                    .setAllowGeneratedReplies(false)
                    .build()
            CardAction.Settle ->
                Notification.Action.Builder(icon, action.label, Actions.pending(context, Actions.SETTLE, card.id, code, null)).build()
        }
    }

    fun status(text: String): Notification = Notification.Builder(context, STATUS)
        .setSmallIcon(R.drawable.ic_t3po)
        .setContentTitle("T-3PO")
        .setContentText(text)
        .setOngoing(true)
        .setContentIntent(
            PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE),
        )
        .build()

    fun updateStatus(text: String) = nm.notify(STATUS_ID, status(text))

    companion object {
        const val ASKS = "asks"
        const val DONE = "done"
        const val SEEN = "seen"
        const val STATUS = "status"
        const val CARD_ID = 1
        const val STATUS_ID = 2
        private const val EXTRA_STOPPED = "t3po.stoppedAt"
        private const val EXTRA_DIGEST = "t3po.digest"
    }
}
