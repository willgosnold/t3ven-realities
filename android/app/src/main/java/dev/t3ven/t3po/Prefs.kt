package dev.t3ven.t3po

import android.content.Context
import android.content.SharedPreferences

/** The phone's settings. The secret stays in app-private storage, out of backups (allowBackup is off). */
class Prefs(context: Context) {
    private val p: SharedPreferences = context.getSharedPreferences("t3po", Context.MODE_PRIVATE)

    var gateway: String
        get() = p.getString("gateway", "") ?: ""
        set(v) = p.edit().putString("gateway", v).apply()

    var secret: String
        get() = p.getString("secret", "") ?: ""
        set(v) = p.edit().putString("secret", v).apply()

    /** The page the main screen shows. Blank: the pocket page next to the gateway. */
    var pocket: String
        get() = p.getString("pocket", "") ?: ""
        set(v) = p.edit().putString("pocket", v).apply()

    /** Keep the event stream open in a foreground service, and notify. On by default once paired. */
    var listen: Boolean
        get() = p.getBoolean("listen", true)
        set(v) = p.edit().putBoolean("listen", v).apply()

    /** Read finished threads' outcomes aloud when headphones are connected. Off by default. */
    var speak: Boolean
        get() = p.getBoolean("speak", false)
        set(v) = p.edit().putBoolean("speak", v).apply()

    /** The address is enough: over the tailnet the gateway knows the operator, and the secret is the fallback. */
    val paired: Boolean get() = gateway.isNotEmpty()

    fun pocketUrl(): String? = pocket.ifBlank { null } ?: defaultPocketUrl(gateway)

    fun gateway(): Gateway? = if (paired) Gateway(gateway, secret) else null
}
