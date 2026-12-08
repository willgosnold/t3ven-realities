package dev.t3ven.t3po

import android.Manifest
import android.app.Activity
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.Switch
import android.widget.TextView
import android.window.OnBackInvokedDispatcher

/** Settings, and the pocket page in a WebView. Pairs from a `t3po://pair` link too. */
class MainActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var web: WebView
    private lateinit var settings: View
    private lateinit var status: TextView
    private lateinit var gateway: EditText
    private lateinit var secret: EditText
    private lateinit var pocket: EditText
    private lateinit var listen: Switch
    private lateinit var speak: Switch

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.main)
        prefs = Prefs(this)
        web = findViewById(R.id.web)
        settings = findViewById(R.id.settings)
        status = findViewById(R.id.status)
        gateway = findViewById(R.id.gateway)
        secret = findViewById(R.id.secret)
        pocket = findViewById(R.id.pocket)
        listen = findViewById(R.id.listen)
        speak = findViewById(R.id.speak)

        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = WebViewClient()
        onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
            if (web.visibility == View.VISIBLE && web.canGoBack()) web.goBack() else finish()
        }

        findViewById<Button>(R.id.tab_pocket).setOnClickListener { showPocket() }
        findViewById<Button>(R.id.tab_settings).setOnClickListener { showSettings() }
        findViewById<Button>(R.id.tab_talk).setOnClickListener { startActivity(Talk.forT3po(this)) }
        findViewById<Button>(R.id.paste).setOnClickListener { paste() }
        findViewById<Button>(R.id.save).setOnClickListener { save() }

        load()
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
        }
        if (!pair(intent) && prefs.paired) showPocket() else if (!prefs.paired) showSettings()
    }

    override fun onResume() {
        super.onResume()
        if (prefs.paired && prefs.listen) DeckService.start(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pair(intent)
    }

    private fun load() {
        gateway.setText(prefs.gateway.ifEmpty { DEFAULT_GATEWAY })
        secret.setText(prefs.secret)
        pocket.setText(prefs.pocket)
        listen.isChecked = prefs.listen
        speak.isChecked = prefs.speak
    }

    /** A `t3po://pair?...` link, from the camera or a paste. */
    private fun pair(intent: Intent?): Boolean {
        val pairing = intent?.dataString?.let(::parsePairLink) ?: return false
        gateway.setText(pairing.gateway)
        secret.setText(pairing.secret)
        save()
        return true
    }

    private fun paste() {
        val clip = getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.coerceToText(this)?.toString()?.trim()
        if (clip.isNullOrEmpty()) return run { status.text = "The clipboard is empty." }
        val pairing = parsePairLink(clip)
        if (pairing != null) {
            gateway.setText(pairing.gateway)
            secret.setText(pairing.secret)
            save()
        } else {
            secret.setText(clip)
            status.text = "Pasted as the secret. Tap Save."
        }
    }

    private fun save() {
        val url = gatewayUrl(gateway.text.toString())
        if (url == null && gateway.text.isNotBlank()) return run { status.text = "The gateway address must start with https:// or http://." }
        prefs.gateway = url.orEmpty()
        prefs.secret = secret.text.toString().trim()
        prefs.pocket = pocket.text.toString().trim()
        prefs.listen = listen.isChecked
        prefs.speak = speak.isChecked
        showSettings()
        if (!prefs.paired) {
            DeckService.stop(this)
            status.text = "Saved. Enter the gateway address to connect."
            return
        }
        if (prefs.listen) DeckService.start(this) else DeckService.stop(this)
        status.text = "Saved. Checking the gateway..."
        val gw = prefs.gateway()!!
        Thread {
            val line = runCatching { gw.deck() }.fold(
                { "Connected. T3 ${it.t3}: ${it.cards.size} waiting, ${it.working} working." },
                {
                    if (it is GatewayException && it.status == 401 && prefs.secret.isEmpty()) "The gateway did not vouch for you over the tailnet. Is Tailscale on? Or paste the pair link."
                    else "Gateway unreachable: ${it.message}"
                },
            )
            runOnUiThread { status.text = line }
        }.start()
    }

    private fun showPocket() {
        val url = prefs.pocketUrl() ?: return showSettings()
        settings.visibility = View.GONE
        web.visibility = View.VISIBLE
        if (web.url != url) web.loadUrl(url)
    }

    private fun showSettings() {
        web.visibility = View.GONE
        settings.visibility = View.VISIBLE
    }
}
