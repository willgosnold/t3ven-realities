package dev.t3ven.t3po

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** The Quick Settings tile: one tap opens the talk sheet for T-3PO. */
class TalkTile : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() {
        val talk = Talk.forT3po(this)
        if (android.os.Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 0, talk, PendingIntent.FLAG_IMMUTABLE))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(talk)
        }
    }
}

/** Starts the event stream again after a reboot or an update. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val prefs = Prefs(context)
        if (!prefs.paired || !prefs.listen) return
        // A refused start must not crash the app at boot; opening T-3PO starts the stream too.
        runCatching { DeckService.start(context) }.onFailure { android.util.Log.w("t3po", "start at ${intent.action}: $it") }
    }
}
