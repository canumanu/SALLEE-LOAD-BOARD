"""
New-order alerts for the Sallee Load Board.

Called by sync_orders.py after each sync (every ~5 minutes). Compares the
current open orders (spreadsheet + "+ New Order") with the ones already
announced, and publishes the new ones as an RSS feed:

    data/new-orders.xml   ->  https://canumanu.github.io/SALLEE-LOAD-BOARD/data/new-orders.xml

A Power Automate flow (all standard, free connectors) watches that feed:
    RSS "When a feed item is published"  ->  Office 365 Outlook "Send an email (V2)"
See NOTIFICATIONS_SETUP.md.

State is kept in data/order_alerts.json (public repo, so it stores only
SHA-1 fingerprints -- no names or order details):
  - an order is "already announced" if its ID or its who/when fingerprint
    (date taken + taken by + requested by + origin trainer + origin farm)
    has been seen, so editing stalls/lane/destination of a spreadsheet
    order (which changes its ID) is NOT announced as a new order;
  - the very first run only records what's already open (no flood of
    emails for existing orders);
  - blank spreadsheet rows are ignored.
Never raises: any problem is logged as a WARNING so the main sync still
completes.
"""

import hashlib
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape

FEED_ITEMS_KEPT = 60
FEED_DAYS_KEPT = 14  # announcements drop out of the public feed after two weeks
FORGET_AFTER_DAYS = 400  # keep fingerprints well past a season so re-syncs never re-announce


def _fp(text):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]


def _s(v):
    return "" if v is None else str(v).strip()


def is_blank(o):
    if any(_s(o.get(k)) for k in ("origin", "destination", "originFarm", "destinationFarm", "originTrainer",
                                   "destinationTrainer", "requestedBy", "originTrack", "track")):
        return False
    if (o.get("stallSpace") or 0) > 0:
        return False
    if any(_s((h or {}).get("name")) for h in (o.get("horses") or [])):
        return False
    return True


def who_key(o):
    parts = [_s(o.get(k)).lower() for k in ("dateTaken", "takenBy", "requestedBy", "originTrainer", "originFarm")]
    if sum(1 for p in parts if p) < 3:  # too little to identify an order by -- rely on its ID only
        return None
    return "who:" + _fp("|".join(parts))


def _fmt_stalls(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return ""
    return str(int(x)) if x.is_integer() else str(x)


def _lane(v):
    return " ".join(_s(v).split()).upper()


def _item(o, when, board_url):
    horses = [h for h in (o.get("horses") or []) if h and (_s(h.get("name")) or h.get("stallSpace"))]
    named = [_s(h.get("name")) for h in horses if _s(h.get("name"))]
    stalls = _fmt_stalls(o.get("stallSpace"))
    count = len(horses) or (1 if stalls else 0)
    title = f"New order: {_lane(o.get('origin')) or '?'} \u2192 {_lane(o.get('destination')) or '?'}"
    extra = []
    if count:
        extra.append(f"{count} horse{'s' if count != 1 else ''}")
    if stalls and stalls != "0":
        extra.append(f"{stalls} stalls")
    if _s(o.get("requestedDates")):
        extra.append(f"req. {_s(o.get('requestedDates'))}")
    if extra:
        title += " \u00b7 " + ", ".join(extra)

    rows = [
        ("From", " \u00b7 ".join(x for x in [_lane(o.get("origin")), _s(o.get("originTrack")), _s(o.get("originFarm")), _s(o.get("originTrainer"))] if x)),
        ("To", " \u00b7 ".join(x for x in [_lane(o.get("destination")), _s(o.get("track")), _s(o.get("destinationFarm")), _s(o.get("destinationTrainer"))] if x)),
        ("Requested dates", _s(o.get("requestedDates"))),
        ("Horses", ", ".join(f"{_s(h.get('name')) or '?'}{' (' + _fmt_stalls(h.get('stallSpace')) + ')' if h.get('stallSpace') else ''}" for h in horses)),
        ("Stall space", stalls if stalls != "0" else ""),
        ("Requested by", _s(o.get("requestedBy"))),
        ("Taken by", _s(o.get("takenBy"))),
        ("Date taken", _s(o.get("dateTaken"))),
        ("Notes", _s(o.get("notes"))),
        ("Entered", "+ New Order on the board" if o.get("source") == "app" else "ORDERS_LIST_2026 spreadsheet"),
    ]
    html = "<table>" + "".join(
        f"<tr><td style=\"padding:2px 12px 2px 0;color:#555\"><b>{escape(k)}</b></td><td style=\"padding:2px 0\">{escape(v)}</td></tr>"
        for k, v in rows if v
    ) + f"</table><p><a href=\"{escape(board_url)}\">Open the Load Board</a></p>"
    return {
        "guid": _s(o.get("id")) + "-" + when.strftime("%Y%m%d%H%M%S"),
        "title": title,
        "html": html,
        "pubDate": when.isoformat(),
        "horsesText": ", ".join(named),
    }


def _write_feed(path, items, board_url, feed_url):
    now = format_datetime(datetime.now(timezone.utc))
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        "<channel>",
        "<title>Sallee Load Board \u2014 new orders</title>",
        f"<link>{escape(board_url)}</link>",
        f'<atom:link href="{escape(feed_url)}" rel="self" type="application/rss+xml" />',
        "<description>New transport requests added to the Sallee Load Board (spreadsheet or + New Order).</description>",
        f"<lastBuildDate>{now}</lastBuildDate>",
        "<ttl>5</ttl>",
    ]
    for it in items:
        pub = format_datetime(datetime.fromisoformat(it["pubDate"]))
        parts += [
            "<item>",
            f"<title>{escape(it['title'])}</title>",
            f"<link>{escape(board_url)}</link>",
            f'<guid isPermaLink="false">{escape(it["guid"])}</guid>',
            f"<pubDate>{pub}</pubDate>",
            f"<description>{escape(it['html'])}</description>",
            "</item>",
        ]
    parts += ["</channel>", "</rss>", ""]
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))


def update_alerts(orders, state_path="data/order_alerts.json", feed_path="data/new-orders.xml",
                  board_url="https://canumanu.github.io/SALLEE-LOAD-BOARD/",
                  feed_url="https://canumanu.github.io/SALLEE-LOAD-BOARD/data/new-orders.xml",
                  now=None):
    try:
        now = now or datetime.now(timezone.utc).replace(microsecond=0)
        state = None
        if os.path.exists(state_path):
            with open(state_path, encoding="utf-8") as f:
                state = json.load(f)
        first_run = state is None
        state = state or {"seen": {}, "items": []}
        seen = state.setdefault("seen", {})
        stamp = now.isoformat()

        new_orders = []
        for o in orders:
            if is_blank(o) or not _s(o.get("id")):
                continue
            idk = "id:" + _fp(_s(o.get("id")))
            wk = None if o.get("source") == "app" else who_key(o)
            known = idk in seen or (wk is not None and wk in seen)
            for k in (idk, wk):
                if k:
                    seen[k] = stamp  # refresh "last seen"
            if not known and not first_run:
                new_orders.append(o)

        cutoff = (now - timedelta(days=FORGET_AFTER_DAYS)).isoformat()
        state["seen"] = {k: v for k, v in seen.items() if v >= cutoff}
        items = [_item(o, now, board_url) for o in new_orders] + state.get("items", [])
        recent = (now - timedelta(days=FEED_DAYS_KEPT)).isoformat()
        state["items"] = [it for it in items if it.get("pubDate", "") >= recent][:FEED_ITEMS_KEPT]
        state["updatedAt"] = stamp

        os.makedirs(os.path.dirname(state_path) or ".", exist_ok=True)
        with open(state_path, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=1, sort_keys=True)
        _write_feed(feed_path, state["items"], board_url, feed_url)

        if first_run:
            print(f"Alerts: first run -- recorded {len(orders)} existing orders, no alerts sent.")
        else:
            print(f"Alerts: {len(new_orders)} new order(s) added to the feed.")
        return new_orders
    except Exception as e:  # never break the order sync
        print(f"WARNING: new-order alerts skipped this run ({e})", file=sys.stderr)
        return []
