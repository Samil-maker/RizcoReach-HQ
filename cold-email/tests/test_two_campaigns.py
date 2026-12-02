"""One business, two campaigns: RizcoReach (website) from your inbox, Elheen (booking) from the Elheen inbox."""
import sqlite3
from datetime import datetime

from conftest import ENV
from outreach import actions, clock, config, db, importer, schedule, setup_wizard
from test_flow import write_csv

HEADER = ["business_name", "email", "website", "source", "notes", "segment"]
ROWS = [["Glow Salon", "info@glowsalon.ae", "https://glowsalon.ae/", "Google Maps", "", "C"],
        ["Bloom Nails", "bloomnails@gmail.com", "", "Google", "", "B"]]


def two_inboxes(project):
    env = dict(ENV, INBOX2_EMAIL="elheen.com@gmail.com", INBOX2_APP_PASSWORD="abcdefghijklmnop", INBOX2_CAMPAIGN="booking")
    (project / ".env").write_text("".join("%s=%s\n" % kv for kv in env.items()))
    return config.load_settings(env)


def test_an_old_database_gets_one_record_per_campaign(project):
    path = config.db_path()
    old = sqlite3.connect(str(path))
    old.execute("CREATE TABLE leads (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, business TEXT, status TEXT NOT NULL DEFAULT 'queued', "
                "segment TEXT, raw_json TEXT)")
    old.execute("ALTER TABLE leads ADD COLUMN campaign TEXT DEFAULT 'website'")
    old.execute("INSERT INTO leads(email, business, status, segment) VALUES('a@shop.ae', 'Shop', 'active', 'B')")
    old.commit()
    old.close()
    con = db.connect()
    assert "UNIQUE(email, campaign)" in db._leads_sql(con)
    row = con.execute("SELECT * FROM leads").fetchone()
    assert (row["email"], row["business"], row["status"], row["campaign"]) == ("a@shop.ae", "Shop", "active", "website")
    con.execute("INSERT INTO leads(email, campaign, status) VALUES('a@shop.ae', 'booking', 'queued')")  # the same business, Elheen
    assert con.execute("SELECT COUNT(*) FROM leads").fetchone()[0] == 2
    assert path.with_name(path.stem + ".before-campaign-pairs" + path.suffix).exists(), "a copy is kept first"
    db.connect()  # once only


def test_with_an_elheen_inbox_every_website_lead_gets_elheen_too(project, con, fake_clock):
    fake_clock.set(datetime(2026, 12, 2, 9, 0, tzinfo=clock.TZ))
    s = two_inboxes(project)
    r = importer.import_file(con, write_csv(project, "rizcoreach-cold-email-2026-12-02.csv", ROWS, HEADER), log=lambda *a: None)
    got = sorted((l["email"], l["campaign"], l["segment"]) for l in con.execute("SELECT * FROM leads"))
    assert got == [("bloomnails@gmail.com", "booking", "K"), ("bloomnails@gmail.com", "website", "B"),
                   ("info@glowsalon.ae", "booking", "K"), ("info@glowsalon.ae", "website", "C")]
    assert r["stats"]["imported"] == 2 and r["stats"]["elheen_too"] == 2
    assert any("Elheen too: 2" in line for line in importer.summary_lines(r))
    # The same file again: nothing new, in either campaign.
    r2 = importer.import_file(con, write_csv(project, "again.csv", ROWS, HEADER), log=lambda *a: None)
    assert r2["stats"]["duplicate"] == 2 and con.execute("SELECT COUNT(*) FROM leads").fetchone()[0] == 4
    # An Elheen file with a business that's only in the website campaign so far: it joins Elheen.
    setup_wizard.write_env({"ELHEEN_TOO": "no"})
    rows = [["New Barber", "newbarber@gmail.com", "", "Google", "", ""], ["Glow Salon", "info@glowsalon.ae", "", "Google", "", ""]]
    r3 = importer.import_file(con, write_csv(project, "elheen-leads.csv", rows, HEADER), log=lambda *a: None)
    assert r3["campaign"] == "booking" and r3["stats"]["imported"] == 1 and r3["stats"]["duplicate"] == 1
    # With ELHEEN_TOO=no a website file stays website only.
    importer.import_file(con, write_csv(project, "more.csv", [["Cafe X", "cafex@gmail.com", "", "Google", "", "B"]], HEADER), log=lambda *a: None)
    assert [r["campaign"] for r in con.execute("SELECT campaign FROM leads WHERE email='cafex@gmail.com'")] == ["website"]
    assert s.inbox("inbox2").campaigns == ("booking",)


def test_each_inbox_sends_its_own_campaign_and_never_both_on_one_day(project, con, fake_clock):
    fake_clock.set(datetime(2026, 12, 2, 9, 0, tzinfo=clock.TZ))
    s = two_inboxes(project)
    importer.import_file(con, write_csv(project, "rizcoreach-cold-email-2026-12-02.csv", ROWS, HEADER), log=lambda *a: None)
    day = clock.today()
    p = schedule.plan(con, s, day, preview=True)
    sent = {k: [(l["email"], l["campaign"]) for l, _ in v["items"]] for k, v in p.items()}
    assert all(c == "website" for _, c in sent["inbox1"]) and all(c == "booking" for _, c in sent["inbox2"])
    emails = [e for v in sent.values() for e, _ in v]
    assert len(emails) == len(set(emails)) == 2, "each business hears from one campaign today, not both"
    # Once one campaign emailed a business, the other waits 2 days.
    for k, items in sent.items():
        for email, campaign in items:
            lid = con.execute("SELECT id FROM leads WHERE email=? AND campaign=?", (email, campaign)).fetchone()[0]
            con.execute("INSERT INTO messages(lead_id, inbox, kind, step, to_email, status, sent_date) VALUES(?, ?, 'campaign', 0, ?, 'sent', ?)",
                        (lid, k, email, day.isoformat()))
            con.execute("UPDATE leads SET status='active' WHERE id=?", (lid,))
    assert sum(len(v["items"]) for v in schedule.plan(con, s, datetime(2026, 12, 3).date(), preview=True).values()) == 0
    later = schedule.plan(con, s, datetime(2026, 12, 5).date(), preview=True)
    assert sorted((l["email"], l["campaign"]) for v in later.values() for l, _ in v["items"] if _ == 0) == sorted(
        (e, "booking" if c == "website" else "website") for v in sent.values() for e, c in v)


def test_your_own_limit_for_each_inbox_and_no_means_no_for_both(project, con, fake_clock):
    s = two_inboxes(project)
    from outreach import dashboard

    assert not dashboard.post("/api/inbox-limit", {"key": "inbox1", "limit": "0"}, b"", {})["ok"]
    assert dashboard.post("/api/inbox-limit", {"key": "inbox1", "limit": "100"}, b"", {})["ok"]
    assert dashboard.post("/api/inbox-limit", {"key": "inbox2", "limit": "100"}, b"", {})["ok"]
    s = config.load_settings(setup_wizard.read_env())
    assert [i.daily_limit for i in s.inboxes] == [100, 100]
    importer.import_file(con, write_csv(project, "rizcoreach-cold-email-2026-12-02.csv", ROWS, HEADER), log=lambda *a: None)
    ok, _ = actions.mark(con, "bloomnails@gmail.com", "no")
    assert ok and {r["status"] for r in con.execute("SELECT status FROM leads WHERE email='bloomnails@gmail.com'")} == {"opted_out"}
    assert db.lead_by_email(con, "info@glowsalon.ae", "booking")["campaign"] == "booking"
