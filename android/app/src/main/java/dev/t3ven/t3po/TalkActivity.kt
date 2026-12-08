package dev.t3ven.t3po

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.TextView

/**
 * The talk sheet: listens with the phone's own recogniser, shows the words as they come, and
 * sends on a tap, as the glasses do. Opened by the assistant gesture, the Quick Settings tile,
 * the launcher shortcut, a card's notification, or a share.
 */
class TalkActivity : Activity() {
    private enum class Phase { LISTENING, READY, SENDING, DONE }

    private lateinit var to: Target
    private lateinit var words: EditText
    private lateinit var status: TextView
    private lateinit var send: Button
    private lateinit var again: Button
    private var recognizer: SpeechRecognizer? = null
    private var phase = Phase.READY
    private var onDevice = false
    private var skipOnDevice = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.talk)
        window.setGravity(Gravity.BOTTOM)
        window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        words = findViewById(R.id.words)
        status = findViewById(R.id.status)
        send = findViewById(R.id.send)
        again = findViewById(R.id.again)
        send.setOnClickListener { if (phase == Phase.LISTENING) recognizer?.stopListening() else send() }
        again.setOnClickListener { listen() }
        findViewById<Button>(R.id.snooze).setOnClickListener { act("Snooze") { it.snooze((to as Target.Thread).id, 1) } }
        findViewById<Button>(R.id.settle).setOnClickListener { act("Settle") { it.settle((to as Target.Thread).id) } }
        open(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        open(intent)
    }

    private fun open(intent: Intent) {
        recognizer?.cancel()
        to = Talk.target(intent)
        val thread = to as? Target.Thread
        findViewById<TextView>(R.id.to).text = when {
            thread == null -> "-> T-3PO"
            thread.answers -> "answer -> ${thread.name}"
            else -> "-> ${thread.name}"
        }
        findViewById<View>(R.id.thread_actions).visibility = if (thread != null) View.VISIBLE else View.GONE
        val shared = intent.getStringExtra(Talk.EXTRA_TEXT) ?: intent.getStringExtra(Intent.EXTRA_TEXT)
        words.setText(shared.orEmpty())
        when {
            !Prefs(this).paired -> show(Phase.READY, "Not paired. Open T-3PO's settings first.")
            shared != null -> show(Phase.READY, "Tap Send. Back cancels.")
            else -> listen()
        }
    }

    private fun show(next: Phase, line: String) {
        phase = next
        status.text = line
        send.text = if (next == Phase.LISTENING) "Stop" else "Send"
        send.isEnabled = next == Phase.LISTENING || (next == Phase.READY && Prefs(this).paired)
        again.isEnabled = next == Phase.READY || next == Phase.LISTENING
    }

    private fun listen() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MIC)
            return
        }
        val r = recognizer ?: when {
            !skipOnDevice && SpeechRecognizer.isOnDeviceRecognitionAvailable(this) ->
                SpeechRecognizer.createOnDeviceSpeechRecognizer(this).also { onDevice = true }
            SpeechRecognizer.isRecognitionAvailable(this) -> SpeechRecognizer.createSpeechRecognizer(this).also { onDevice = false }
            else -> null
        }
        if (r == null) {
            show(Phase.READY, "No speech recogniser on this phone. Type, then tap Send.")
            return
        }
        recognizer = r
        r.setRecognitionListener(listener)
        words.setText("")
        show(Phase.LISTENING, "Listening...")
        r.startListening(speech())
    }

    private fun speech() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (requestCode != MIC) return
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) listen()
        else show(Phase.READY, "No microphone. Type, then tap Send.")
    }

    private val listener = object : RecognitionListener {
        override fun onPartialResults(partial: Bundle) {
            best(partial)?.let { if (phase == Phase.LISTENING) words.setText(it) }
        }

        override fun onResults(results: Bundle) {
            best(results)?.let { words.setText(it) }
            if (words.text.isBlank()) show(Phase.READY, "Nothing heard. Tap Speak to try again.")
            else show(Phase.READY, "Tap Send. Speak records over it.")
        }

        override fun onError(error: Int) {
            if (phase != Phase.LISTENING) return
            val heard = words.text.isNotBlank()
            val noModel = error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
            if (onDevice && noModel && !heard) {
                // The on-device model for this language is not on the phone yet. Ask for it for next
                // time, and listen with the phone's regular recogniser now.
                recognizer?.let { r -> runCatching { r.triggerModelDownload(speech()) } }
                recognizer?.destroy()
                recognizer = null
                skipOnDevice = true
                return listen()
            }
            show(Phase.READY, when {
                heard -> "Tap Send. Speak records over it."
                error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Nothing heard. Tap Speak to try again."
                noModel -> "This phone has no speech model for your language yet. Type, then tap Send."
                error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "The recogniser needs the network. Type, or tap Speak."
                error == SpeechRecognizer.ERROR_AUDIO -> "The microphone gave no audio. Type, or tap Speak."
                else -> "The recogniser stopped (error $error). Type, or tap Speak."
            })
        }

        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun best(bundle: Bundle): String? =
        bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }

    private fun send() {
        val text = words.text.toString().trim()
        if (text.isEmpty()) return show(Phase.READY, "Say something first.")
        act("Send") { it.say(to, text) }
    }

    /** Runs one gateway call off the main thread, then shows what happened and closes. */
    private fun act(what: String, call: (Gateway) -> String) {
        val gateway = Prefs(this).gateway() ?: return show(Phase.READY, "Not paired.")
        show(Phase.SENDING, "$what...")
        Thread {
            val result = runCatching { resultWord(call(gateway)) }
            runOnUiThread {
                result
                    .onSuccess {
                        show(Phase.DONE, it)
                        status.postDelayed({ finish() }, 1_200)
                    }
                    .onFailure { show(Phase.READY, "$what failed: ${it.message}") }
            }
        }.start()
    }

    override fun onDestroy() {
        recognizer?.destroy()
        super.onDestroy()
    }

    private companion object {
        const val MIC = 1
    }
}
