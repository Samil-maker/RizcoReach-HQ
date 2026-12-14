"""The SQLite database (data/outreach.db): leads, every email sent, every reply, and a log of events."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any, Optional

from . import clock, config

LEADS_TABLE = """
CREATE TABLE IF NOT EXISTS {name} (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL,
    business_name TEXT,          -- as it came in the file
    business TEXT,               -- cleaned, the way you'd type it in an email
    first_name TEXT,
    website TEXT, instagram TEXT, phone TEXT, niche TEXT, area TEXT, address TEXT,
    source TEXT, notes TEXT,
    campaign TEXT DEFAULT 'website',  -- website, ads or booking: a business can be in more than one, once each
    segment TEXT,                -- website: A, B, C. Meta ads: N, G. Or SKIP
    segment_reason TEXT,
    observation TEXT,            -- the true line about their site (segment C)
    observation_kind TEXT,
    site_json TEXT, site_checked_at TEXT,
    mx_status TEXT,              -- ok or unchecked
    status TEXT NOT NULL DEFAULT 'queued',
        -- queued, active, done, replied, bounced, opted_out, suppressed, skipped, blocked
    variant TEXT,                -- A (shows the price) or B (no price), set at the first send
    inbox TEXT,                  -- which inbox emails this lead (set at the first send)
    next_step INTEGER DEFAULT 0, -- 0 first email, then follow ups 1 to 6 (schedule.FOLLOW_UP_DAYS)
    next_due TEXT,               -- date the next email is due
    first_sent_at TEXT, last_sent_at TEXT,
    reply_class TEXT, replied_at TEXT,
    waiting_on_me INTEGER DEFAULT 0,
    outcome TEXT,                -- client or lost, set by you with "run.py mark"
    stop_reason TEXT,
    import_file TEXT, imported_at TEXT, raw_json TEXT,
    UNIQUE(email, campaign)
);
"""

SCHEMA = LEADS_TABLE.format(name="leads") + """
CREATE INDEX IF NOT EXISTS leads_status ON leads(status);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    lead_id INTEGER,
    inbox TEXT,
    kind TEXT,                   -- campaign or test
    step INTEGER,
    to_email TEXT, subject TEXT, body TEXT,
    message_id TEXT, in_reply_to TEXT, refs TEXT,
    segment TEXT, variant TEXT,
    sent_at TEXT, sent_date TEXT,
    status TEXT,                 -- sent, bounced or failed
    error TEXT
);
CREATE INDEX IF NOT EXISTS messages_date ON messages(sent_date);
CREATE INDEX IF NOT EXISTS messages_mid ON messages(message_id);

CREATE TABLE IF NOT EXISTS inbound (
    id INTEGER PRIMARY KEY,
    message_id TEXT UNIQUE,
    lead_id INTEGER,
    inbox TEXT, folder TEXT,
    received_at TEXT, from_addr TEXT, subject TEXT, body TEXT,
    classification TEXT,         -- interested, question, not_now, opt_out, out_of_office, bounce, other
    is_auto INTEGER DEFAULT 0,
    complaint INTEGER DEFAULT 0,
    ooo_until TEXT,
    draft TEXT, draft_saved INTEGER DEFAULT 0,
    processed_at TEXT
);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY,
    ts TEXT, type TEXT, lead_id INTEGER, inbox TEXT, detail TEXT
);

CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS warmup (
    id INTEGER PRIMARY KEY,
    thread TEXT, depth INTEGER,
    from_inbox TEXT, to_inbox TEXT,
    message_id TEXT UNIQUE, refs TEXT,
    subject TEXT, body TEXT,
    sent_at TEXT, sent_date TEXT,
    landed TEXT,
    processed_at TEXT
);
"""


def connect(path: Optional[Path] = None) -> sqlite3.Connection:
    path = Path(path or config.db_path())
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path), timeout=30, isolation_level=None)  # autocommit: every write is saved at once
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA)
    columns = {r["name"] for r in con.execute("PRAGMA table_info(leads)")}
    if "campaign" not in columns:  # added with the Meta ads campaign
        con.execute("ALTER TABLE leads ADD COLUMN campaign TEXT DEFAULT 'website'")
    if "UNIQUE(email, campaign)" not in _leads_sql(con):
        _one_record_per_campaign(con, path)
    if not get_state(con, "six_follow_ups"):
        # The sequence used to stop after follow up 2 (day 7). Leads that finished that way, with no reply,
        # carry on with follow up 3 on day 14 (or today if that's already past).
        con.execute(
            "UPDATE leads SET status='active', next_step=3, stop_reason=NULL, "
            "next_due=MAX(date(substr(first_sent_at, 1, 10), '+14 days'), ?) "
            "WHERE status='done' AND stop_reason='sequence finished, no reply' AND first_sent_at IS NOT NULL",
            (clock.today().isoformat(),),
        )
        set_state(con, "six_follow_ups", True)
    return con


def _leads_sql(con) -> str:
    row = con.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='leads'").fetchone()
    return row["sql"] if row else ""


def _one_record_per_campaign(con, path: Path) -> None:
    """Databases from before a business could be in two campaigns (RizcoReach and Elheen) had one record per email
    address. The table is rebuilt with one record per address and campaign. A copy of the database is kept first."""
    backup = path.with_name(path.stem + ".before-campaign-pairs" + path.suffix)
    if not backup.exists():
        out = sqlite3.connect(str(backup))
        con.backup(out)
        out.close()
    con.execute("BEGIN IMMEDIATE")
    try:
        if "UNIQUE(email, campaign)" in _leads_sql(con):  # another job did it while we waited
            con.execute("COMMIT")
            return
        con.execute("DROP TABLE IF EXISTS leads_new")
        con.execute(LEADS_TABLE.format(name="leads_new"))
        new_cols = {r["name"] for r in con.execute("PRAGMA table_info(leads_new)")}
        cols = ", ".join(r["name"] for r in con.execute("PRAGMA table_info(leads)") if r["name"] in new_cols)
        con.execute("INSERT INTO leads_new(%s) SELECT %s FROM leads" % (cols, cols))
        con.execute("DROP TABLE leads")
        con.execute("ALTER TABLE leads_new RENAME TO leads")
        con.execute("CREATE INDEX IF NOT EXISTS leads_status ON leads(status)")
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise


def get_state(con: sqlite3.Connection, key: str, default: Any = None) -> Any:
    row = con.execute("SELECT value FROM state WHERE key=?", (key,)).fetchone()
    if row is None:
        return default
    try:
        return json.loads(row["value"])
    except ValueError:
        return row["value"]


def set_state(con: sqlite3.Connection, key: str, value: Any) -> None:
    con.execute("INSERT OR REPLACE INTO state(key, value) VALUES(?, ?)", (key, json.dumps(value)))


def del_state(con: sqlite3.Connection, key: str) -> None:
    con.execute("DELETE FROM state WHERE key=?", (key,))


def log_event(con: sqlite3.Connection, type_: str, detail: str = "", lead_id: Optional[int] = None, inbox: Optional[str] = None) -> None:
    con.execute(
        "INSERT INTO events(ts, type, lead_id, inbox, detail) VALUES(?, ?, ?, ?, ?)",
        (clock.iso(), type_, lead_id, inbox, detail),
    )


def lead(con: sqlite3.Connection, lead_id: int) -> Optional[sqlite3.Row]:
    return con.execute("SELECT * FROM leads WHERE id=?", (lead_id,)).fetchone()


def lead_by_email(con: sqlite3.Connection, email: str, campaign: Optional[str] = None) -> Optional[sqlite3.Row]:
    """The lead with this address. In two campaigns, the one waiting on you or that replied last comes first."""
    q = "SELECT * FROM leads WHERE email=?" + (" AND campaign=?" if campaign else "")
    q += " ORDER BY waiting_on_me DESC, COALESCE(replied_at, '') DESC, id LIMIT 1"
    return con.execute(q, (email.strip().lower(),) + ((campaign,) if campaign else ())).fetchone()


def update_lead(con: sqlite3.Connection, lead_id: int, **fields: Any) -> None:
    if not fields:
        return
    cols = ", ".join("%s=?" % k for k in fields)
    con.execute("UPDATE leads SET %s WHERE id=?" % cols, (*fields.values(), lead_id))
