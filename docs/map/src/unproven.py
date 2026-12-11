#!/usr/bin/env python3
"""Writes unproven.architecture.json: every row of docs/ASSUMPTIONS.md (and ANDROID.md's guesses),
placed on the part of the system it could break, with its fallback.

Run from the repo root: python3 docs/map/src/unproven.py. It fails if ASSUMPTIONS.md has a row
that no part below names, or names a row ASSUMPTIONS.md no longer has.
"""
import json
import re

ROWS = {
    # part id: [(row name exactly as in ASSUMPTIONS.md, short fallback)]
    "display": [
        ("Display sits just above the line of sight", "Demo clips only: change OPTICS and composite again"),
        ("Empty page is dark", "Rest after: never"),
        ("Even's system does not dim or sleep the display", "Rest after: never"),
        ("Font has only ASCII", "ASCII text (switch glyphs)"),
        ("Font widths match pretext", "Left-aligned text, no rule"),
        ("Image tiles are slow", "Text containers only"),
        ("Lit count at rest is cheap", "Count while resting off"),
        ("Text brightness steps show", "One level, bands by position (switch levels)"),
    ],
    "paint": [
        ("Countdown and corrected words land as one", "The count restarts on every correction"),
        ("Rebuild is slow and flickers", "Text menus, data rebuilds wait 2 s (switch rebuild)"),
        ("Text update takes about 59 ms", "Data paints once a second (switch update)"),
        ("Two rebuilds per spoken message go unnoticed", "Two flickers; every word still lands"),
    ],
    "gestures": [
        ("A capture text body never overflows", "Firmware lists move their own highlight (switch rebuild)"),
        ("A hold's release can also arrive as a click", "Tap again"),
        ("A lingering tap can arrive as a tap and a hold", "Double tap cancels the take"),
        ("A page write can make the firmware send a scroll", "Swipe again (switch swipeSteps off)"),
        ("A swipe in a run can arrive as a tap", "Double tap backs out"),
        ("One swipe can send several scroll events", "A burst is one step (switch swipeSteps)"),
        ("Swipe down sends SCROLL_BOTTOM_EVENT", "The app turns its swipes round (switch swipeNext)"),
        ("Plain hold reaches the app", "Talk rows on every screen (switch hold)"),
        ("Release event can go missing", "Silence or a tap ends the take (switch release)"),
        ("Ring and temples send the same gestures", "Each msg carries its source"),
    ],
    "evenapp": [
        ("Bridge storage keeps 20 KB under one key", "Default rows; phrases kept in memory"),
        ("Even app restart keeps the session", "Pair again with one code"),
        ("Even app's page counts as the operator's own", "Allow it on pocket's Settings, or the pairing form with a t3 pair code"),
        ("Page survives a phone lock", "Every wake is a cold start, restored"),
    ],
    "network": [
        ("Digest service is reachable from the app", "Cards keep the reply's first lines"),
        ("Tailnet HTTPS origin is allowed in a packaged build", "Pocket in the phone browser"),
        ("Tailscale Serve vouches for the operator", "The ear secret, the pairing form, the t3po://pair link"),
        ("A linked machine's address is in the build's network list", "Pocket reaches any machine; add the origin and repack"),
        ("A machine asleep leaves the deck within a minute", "Its last cards stay; acting on one fails in the strip"),
        ("Linked machines mint a session for the glasses", "T3 Code on that machine; the phone says Refused and why"),
        ("A linked machine's clock agrees with bob's", "Say undo that to T-3PO; or stop it on its card"),
        ("A move takes the work that matters", "Move it back; T3 Code's Move is the same call"),
        ("T-3PO sees every machine through T3's link list", "Start on bob, then Move to the machine from its card"),
        ("The other machine links back for a move", "Move from bob's side; T3 Code's Move on the machine"),
        ("A service's session on a machine stays read-only", "Revoke it there; the credential it came from carried access:write"),
        ("A moved thread lands under a new id with the copy marked departed", "Two cards until T3's marker arrives; settle the copy"),
        ("An older page reads quickly from the phone", "Held entries stay readable; the read gives up after 15 s"),
        ("A turn's reply is its last assistant message with words", "T3 Code shows the whole turn"),
    ],
    "alerts": [
        ("Even app's notify poll carries the operator's login", "Allow its origin on pocket's Settings; ntfy, or T-3PO for Android"),
        ("Even app mirrors phone notifications to the glasses", "Even Hub notifications from the notifier"),
        ("Notifications arrive while locked", "ntfy, or T-3PO for Android"),
    ],
    "pocket": [
        ("List highlight survives a text update", "The simulator"),
        ("Long lists scroll to keep the highlight in view", "The simulator"),
        ("Pocket text is as wide as on the glasses", "None needed: layout never overflows"),
    ],
    "ear": [
        ("T3 Code's speech interface stays as read", "The ear, the default speech"),
        ("Synthetic voices mishear a word as the operator's voice does", "Correction pass; real corrections outrank; Words page. Measured 2026-12-08: mostly wrong"),
        ("The operator says the words they write", "Words page Add and Pin; a correction or a voice miss takes a slot. Benched words cost nothing on 70 recordings"),
    ],
    "mic": [
        ("The mic can stay open while the display is awake", "Hold or tap Talk (switch openMic)"),
        ("Audio keeps coming while the display is awake", "Hold or tap Talk (switch openMic)"),
        ("Listening while awake costs little battery", "Listen for T-3PO off on the phone page"),
        ("The mic can be turned back on right after an off", "Hold or tap Talk; the app waits 300 ms anyway"),
    ],
}

ANDROID = [
    ("The Pixel's recogniser hears the operator in the sheet", "Type on the sheet"),
    ("A specialUse foreground service keeps its socket through Doze", "Even Hub notifications; reopening reconnects"),
    ("The camera opens a t3po:// link from a QR", "Paste pair link"),
    ("Tailscale Serve streams server-sent events without buffering", "Own port, or poll /v1/deck"),
]

PARTS = {
    # id: (label, sublabel, grid row, grid col)
    "gestures": ("Gestures", "ring and temples", 0, 0),
    "mic": ("Glasses mic", "open while awake?", 0, 1),
    "display": ("G2 display", "font, light, sleep", 0, 2),
    "evenapp": ("Even app + phone", "storage, restarts, lock", 1, 0),
    "hud": ("HUD kernel", "pure; no guess inside", 1, 1),
    "paint": ("Paint path", "rebuilds, updates", 1, 2),
    "network": ("Tailnet and network", "Serve, origin, /digest", 2, 1),
    "pocket": ("Pocket", "the browser stand-in", 2, 2),
    "alerts": ("Alerts", "Even Hub, phone mirror", 2, 0),
    "ear": ("ear", "tested: mostly wrong", 3, 1),
    "android": ("T-3PO for Android", "docs/ANDROID.md", 3, 0),
    "bob": ("bob services + T3", "running today", 3, 2),
}

EDGES = [
    ("gestures", "evenapp", "events"),
    ("mic", "evenapp", "audio frames"),
    ("evenapp", "hud", "bridge"),
    ("hud", "paint", "pages"),
    ("paint", "display", "containers"),
    ("hud", "network", "fetch, WSS"),
    ("network", "bob", "Tailscale"),
    ("network", "ear", "/ear"),
    ("pocket", "hud", "same kernel"),
    ("alerts", "evenapp", "poll, mirror"),
    ("android", "alerts", "notifications"),
]


def main() -> None:
    text = open("docs/ASSUMPTIONS.md").read()
    table = text.split("| Assumption |", 1)[1].split("\n## ", 1)[0]
    doc_rows = {}
    for i, line in enumerate(open("docs/ASSUMPTIONS.md").read().splitlines(), start=1):
        m = re.match(r"^\| ([^|]+?) \|", line)
        if m and line in table and m.group(1) not in ("Assumption", "---"):
            doc_rows[m.group(1)] = i
    placed = [name for rows in ROWS.values() for name, _ in rows]
    missing = sorted(set(doc_rows) - set(placed))
    stale = sorted(set(placed) - set(doc_rows))
    if missing or stale:
        raise SystemExit(f"rows not placed: {missing}; rows not in ASSUMPTIONS.md: {stale}")

    components = []
    for pid, (label, sub, row, col) in PARTS.items():
        rows = ROWS.get(pid, ANDROID if pid == "android" else [])
        c = {"id": pid, "type": "security" if rows else "backend", "label": label if not rows else f"{label} ({len(rows)})",
             "sublabel": sub, "row": row, "col": col, "size": [210, 62]}
        if rows:
            c["explanation"] = " ".join(f"{name}: else {fb}." for name, fb in rows)[:1200]
        if pid == "ear":
            c["emphasis"] = True
        if pid in ROWS:
            lines = sorted(doc_rows[name] for name, _ in ROWS[pid])
            ranges, start, prev = [], lines[0], lines[0]
            for n in lines[1:] + [None]:
                if n is not None and n == prev + 1:
                    prev = n
                    continue
                ranges.append((start, prev))
                if n is not None:
                    start = prev = n
            if len(ranges) > 3:
                ranges = [(ranges[0][0], ranges[-1][1])]
            c["sources"] = [{"path": "docs/ASSUMPTIONS.md", "line": a, "end_line": b} for a, b in ranges]
        if pid == "android":
            c["sources"] = [{"path": "docs/ANDROID.md", "line": 125, "end_line": 139}]
        if pid == "hud":
            c["sources"] = [{"path": "src/surface/profile.ts", "line": 14, "end_line": 27}]
            c["href"] = "kernel.html?theme=dark"
        if pid == "bob":
            c["href"] = "bob.html?theme=dark"
        components.append(c)

    cards = []
    dots = ["rose", "orange", "amber", "violet", "cyan", "emerald", "slate", "rose", "orange"]
    for i, pid in enumerate(list(ROWS) + ["android"]):
        rows = ROWS.get(pid, ANDROID)
        cards.append({"dot": dots[i % len(dots)], "title": f"{PARTS[pid][0]}: {len(rows)}",
                      "items": [f"{name}. Else: {fb}" for name, fb in rows]})

    doc = {
        "schema_version": 1,
        "diagram_type": "architecture",
        "meta": {
            "title": f"What is unproven: {len(placed)} guesses, {len(ANDROID)} more for Android",
            "output": "docs/map/unproven.html",
            "quality_profile": "showcase",
            "locale": "en",
            "feedback_links": False,
            "parentHref": "maps.html?theme=dark",
            "repository": {"url": "https://github.com/willgosnold/t3ven-realities.git", "provider": "github",
                           "link_mode": "web", "revision": REVISION},
            "legend": {"entries": {"security": {"label": "Unproven: guesses (count)"}, "backend": {"label": "No hardware guess"}}},
        },
        "layout": {"mode": "grid", "cols": 3, "gapX": 120, "gapY": 46, "cellW": 210, "cellH": 62},
        "components": components,
        "connections": [{"id": f"{a}-{b}", "from": a, "to": b, "label": l} for a, b, l in EDGES],
        "cards": cards,
    }
    json.dump(doc, open("docs/map/src/unproven.architecture.json", "w"), indent=2)
    print(f"{len(placed)} rows from ASSUMPTIONS.md and {len(ANDROID)} from ANDROID.md placed on {len(cards)} parts")


REVISION = "9d2d49ae57354b9e5ff91b6749f44e0972186c87"

if __name__ == "__main__":
    main()
