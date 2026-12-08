package dev.t3ven.t3po

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.ArrayAdapter
import android.widget.ListView
import android.widget.TextView

/** Share text or a link from any app to T-3PO or to a waiting thread. The talk sheet confirms it. */
class ShareActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.share)
        val text = sharedText(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getStringExtra(Intent.EXTRA_TEXT))
        findViewById<TextView>(R.id.shared).text = text
        val list = findViewById<ListView>(R.id.targets)
        val status = findViewById<TextView>(R.id.share_status)
        var targets: List<Target> = listOf(Target.T3po)
        val adapter = ArrayAdapter(this, R.layout.share_row, mutableListOf("T-3PO"))
        list.adapter = adapter
        list.setOnItemClickListener { _, _, position, _ ->
            val to = targets[position]
            val talk = if (to is Target.Thread) Talk.forThread(this, to) else Talk.forT3po(this)
            startActivity(talk.putExtra(Talk.EXTRA_TEXT, text))
            finish()
        }
        val gateway = Prefs(this).gateway()
        if (gateway == null) {
            status.text = "Not paired. Open T-3PO's settings first."
            return
        }
        status.text = "Loading waiting threads..."
        Thread {
            val deck = runCatching { gateway.deck() }
            runOnUiThread {
                deck.onSuccess { d ->
                    // T-3PO's own thread is the first row already.
                    val cards = d.cards.filterNot { it.project == null && it.title.endsWith("T-3PO") }
                    targets = listOf(Target.T3po) + cards.map { Target.Thread(it.id, it.heading, it.kind == Kind.ASKING) }
                    adapter.clear()
                    adapter.addAll(listOf("T-3PO") + cards.map { it.heading })
                    status.text = if (cards.isEmpty()) "No thread is waiting." else "Send to:"
                }.onFailure { status.text = "Gateway unreachable: ${it.message}" }
            }
        }.start()
    }
}
