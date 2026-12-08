package dev.t3ven.t3po

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.speech.tts.TextToSpeech
import android.util.Log
import java.net.HttpURLConnection

/** The last deck the service saw, for the action receiver, which runs in the same process. */
object DeckStore {
    @Volatile var deck: Deck = Deck.EMPTY

    fun card(id: String): Card? = deck.cards.firstOrNull { it.id == id }
}

/**
 * Keeps the gateway's event stream open and one notification per waiting card. A foreground
 * service, so the stream survives the screen going off.
 */
class DeckService : Service() {
    private lateinit var prefs: Prefs
    private lateinit var notifier: Notifier
    @Volatile private var running = false
    @Volatile private var conn: HttpURLConnection? = null
    private var loop: Thread? = null
    private var shown = mutableMapOf<String, Shown>()
    private var tts: TextToSpeech? = null
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) {
            loop?.interrupt()
        }
    }

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        notifier = Notifier(this).also { it.channels() }
        shown = notifier.shown().toMutableMap()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(Notifier.STATUS_ID, notifier.status("Connecting..."), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        if (!running) {
            running = true
            getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
            loop = Thread(::listen, "t3po-events").also { it.start() }
        } else {
            // Opened again: skip any backoff wait and reconnect now, and post what was held back
            // while notifications were off.
            loop?.interrupt()
            apply(DeckStore.deck, online = DeckStore.deck !== Deck.EMPTY)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network) }
        conn?.disconnect()
        loop?.interrupt()
        synchronized(this) {
            notifier.apply(shown.keys.map { Op.Cancel(it) })
            shown.clear()
        }
        tts?.shutdown()
        super.onDestroy()
    }

    private fun listen() {
        var backoff = 1_000L
        while (running) {
            val gateway = prefs.gateway()
            if (gateway == null) {
                notifier.updateStatus("Not paired. Open T-3PO to pair.")
                stopSelf()
                return
            }
            try {
                val c = gateway.events()
                conn = c
                val parser = SseParser()
                c.inputStream.bufferedReader().useLines { lines ->
                    for (line in lines) {
                        if (!running) break
                        val event = parser.line(line) ?: continue
                        if (event.event == "deck") {
                            apply(Deck.parse(event.data), online = true)
                            backoff = 1_000L
                        }
                    }
                }
            } catch (e: Exception) {
                if (!running) return
                Log.w(TAG, "event stream: $e")
            } finally {
                conn?.disconnect()
                conn = null
            }
            if (!running) return
            apply(DeckStore.deck, online = false)
            try {
                Thread.sleep(backoff)
            } catch (_: InterruptedException) {
                // The network came back: try now.
            }
            backoff = (backoff * 2).coerceAtMost(30_000L)
        }
    }

    @Synchronized
    private fun apply(deck: Deck, online: Boolean) {
        if (online) DeckStore.deck = deck
        // Android drops posts silently while notifications are off. Record nothing as shown then,
        // so the cards post once they are allowed.
        if (online && notifier.enabled()) {
            val ops = plan(shown, deck)
            val words = spoken(shown, deck)
            notifier.apply(ops)
            for (op in ops) when (op) {
                is Op.Post -> shown[op.card.id] = shownOf(op.card)
                is Op.Cancel -> shown.remove(op.id)
            }
            if (words.isNotEmpty() && prefs.speak && headphones()) speak(words)
        }
        notifier.updateStatus(summary(deck, online))
    }

    private fun headphones(): Boolean =
        getSystemService(AudioManager::class.java).getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in HEADPHONES }

    private fun speak(lines: List<String>) {
        val engine = tts
        if (engine != null) {
            lines.forEach { engine.speak(it, TextToSpeech.QUEUE_ADD, null, it.hashCode().toString()) }
            return
        }
        // The engine starts asynchronously; speak once it is ready.
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) lines.forEach { tts?.speak(it, TextToSpeech.QUEUE_ADD, null, it.hashCode().toString()) }
        }
    }

    companion object {
        private const val TAG = "t3po"
        private val HEADPHONES = setOf(
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
            AudioDeviceInfo.TYPE_BLE_HEADSET,
            AudioDeviceInfo.TYPE_USB_HEADSET,
        )

        fun start(context: Context) {
            context.startForegroundService(Intent(context, DeckService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, DeckService::class.java))
        }
    }
}
