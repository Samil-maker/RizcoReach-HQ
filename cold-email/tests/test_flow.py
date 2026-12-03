"""The whole flow with a fake clock and a fake mail server: import, warm up limits, send days,
follow ups, replies, bounces, pauses and the report."""
import csv
from datetime import datetime, timedelta

from conftest import ENV, MODERN_SITE, OLD_SITE
from outreach import clock, config, db, importer, replies, report, safety, schedule, sender, suppression


def write_csv(project, name, rows, header):
    path = project / "leads" / "inbox" / name
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    return path


HEADER = ["Company Name", "Contact", "E-mail", "Website", "Instagram", "Mobile", "Category", "Location", "Found on", "Notes"]


def sample_rows():
    return [
        ["Bloom Bakery", "Sara Ali", " Hello@BloomBakery.ae ", "", "@bloombakery", "0501112233", "bakery", "Al Barsha", "Instagram", "grand opening last week"],
        ["Glossy PPF L.L.C", "", "info@glossyppf.ae", "", "", "", "car detailing", "Al Quoz", "Google Maps", ""],
        ["Al Noor Tailoring", "", "info@alnoor.ae", "alnoor.ae", "", "", "tailor", "Karama", "Google Maps", ""],
        ["Glow Studio", "", "hi@glow.ae", "https://glow.ae", "", "", "salon", "JLT", "", ""],
        ["Dup Bakery", "", "sales@bloombakery.ae", "", "", "", "", "", "", ""],         # same company domain
        ["Repeat", "", "hello@bloombakery.ae", "", "", "", "", "", "", ""],            # same email
        ["No Mail", "", "not-an-email", "", "", "", "", "", "", ""],
        ["Ghost Co", "", "info@nomx-ghost.ae", "", "", "", "", "", "", ""],
        ["Placeholder", "", "filler@godaddy.com", "", "", "", "", "", "", ""],
        ["", "", "who@nobody.ae", "", "", "", "", "", "", ""],
        ["Stopped Spa", "", "owner@stopped.ae", "", "", "", "", "", "", ""],
    ]


def import_sample(project, con, fake_web):
    fake_web["alnoor.ae"] = ("http_only", OLD_SITE)
    fake_web["glow.ae"] = ("ok", MODERN_SITE)
    suppression.add(con, "owner@stopped.ae", "said no")
    write_csv(project, "leads.csv", sample_rows(), HEADER)
    files = importer.pending_files()
    assert [p.name for p in files] == ["leads.csv"]
    return importer.import_file(con, files[0], log=lambda *a: None)


def test_import_cleans_dedupes_and_segments(project, con, fake_web, fake_clock):
    result = import_sample(project, con, fake_web)
    s = result["stats"]
    assert s["imported"] == 4 and s["duplicate"] == 2 and s["suppressed"] == 1 and s["invalid"] == 4
    by = {r["email"]: r for r in con.execute("SELECT * FROM leads")}
    assert set(by) == {"hello@bloombakery.ae", "info@glossyppf.ae", "info@alnoor.ae", "hi@glow.ae"}
    assert by["hello@bloombakery.ae"]["segment"] == "A" and by["hello@bloombakery.ae"]["first_name"] == "Sara"
    assert by["info@glossyppf.ae"]["segment"] == "B" and by["info@glossyppf.ae"]["business"] == "Glossy PPF"
    assert by["info@alnoor.ae"]["segment"] == "C" and by["info@alnoor.ae"]["observation"] == "It's quite hard to use on a phone"
    assert by["hi@glow.ae"]["segment"] == "SKIP" and by["hi@glow.ae"]["status"] == "skipped"
    processed = sorted(p.name for p in (project / "leads" / "processed").iterdir())
    assert any(n.endswith("_leads.csv") for n in processed) and any(n.endswith(".rejected.csv") for n in processed)
    assert not list((project / "leads" / "inbox").iterdir())
    # importing the same people again finds only duplicates
    write_csv(project, "again.csv", sample_rows()[:4], HEADER)
    again = importer.import_file(con, importer.pending_files()[0], log=lambda *a: None)
    assert again["stats"]["imported"] == 0 and again["stats"]["duplicate"] == 4


def test_xlsx_and_missing_columns(project, con, fake_web):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.append(["Business", "Email Address", "Phone"])
    ws.append(["Sky Cafe", "hello@skycafe.ae", 971501234567])
    path = project / "leads" / "inbox" / "list.xlsx"
    wb.save(path)
    r = importer.import_file(con, path, log=lambda *a: None)
    assert r["stats"]["imported"] == 1
    assert db.lead_by_email(con, "hello@skycafe.ae")["phone"] == "971501234567"
    write_csv(project, "bad.csv", [["x", "y"]], ["Shop", "Contact"])
    try:
        importer.import_file(con, project / "leads" / "inbox" / "bad.csv", log=lambda *a: None)
        assert False, "should ask for the email column"
    except ValueError as e:
        assert "--map email=" in str(e)


def test_daily_limits(project, con, settings):
    inbox = settings.inboxes[0]
    day = datetime(2026, 11, 9).date()
    assert schedule.limits(con, inbox, day)["cap"] == 50  # your setting: 50 a day per inbox from day one
    assert schedule.limits(con, config.load_settings(dict(ENV, INBOX1_DAILY_CAP="20")).inboxes[0], day)["cap"] == 20
    assert schedule.limits(con, config.load_settings(dict(ENV, DAILY_LIMIT="80")).inboxes[0], day)["cap"] == 80
    assert schedule.limits(con, config.load_settings(dict(ENV, DAILY_LIMIT="900")).inboxes[0], day)["cap"] == 500  # Gmail's limit
    no_setting = {k: v for k, v in ENV.items() if k != "DAILY_LIMIT"}
    assert schedule.limits(con, config.load_settings(no_setting).inboxes[0], day)["cap"] == 500  # what is queued is the limit


def run_day(con, settings, fake_clock, when):
    fake_clock.set(when)
    return sender.SendRun(con, settings).run()


def approve(con):
    db.set_state(con, "approved", {"at": clock.iso()})


def add_leads(con, n, segment="B"):
    for i in range(n):
        con.execute(
            "INSERT INTO leads(email, business_name, business, segment, status, next_step, next_due, imported_at, mx_status, source)"
            " VALUES(?,?,?,?, 'queued', 0, '2026-11-01', ?, 'ok', 'Google Maps')",
            ("owner%d@shop%d.ae" % (i, i), "Shop %d" % i, "Shop %d" % i, segment, "2026-11-01T10:00:%02d+04:00" % i),
        )


def test_send_day_respects_limits_windows_and_gaps(project, con, settings, smtp, dns_pass, fake_clock, no_network_mail, monkeypatch):
    add_leads(con, 12)
    sent = run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    assert sent == 0, "nothing is sent before approval"
    approve(con)
    sent = run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    assert sent == 12 and len(smtp.outbox) == 12  # all 12 leads fit in today's 50
    assert len(no_network_mail) >= 2  # replies were checked before sending and at the end of the day
    times = [clock.parse(r["sent_at"]) for r in con.execute("SELECT sent_at FROM messages ORDER BY id")]
    assert all(clock.at(times[0].date(), 8) <= t <= clock.at(times[0].date(), 22, 46) for t in times)
    gaps = [(b - a).total_seconds() for a, b in zip(times, times[1:])]
    assert all(g >= 180 for g in gaps), gaps
    assert (times[-1] - times[0]).total_seconds() > 4 * 3600  # spread over the day, not a morning burst
    m = smtp.outbox[0]
    assert m["From"] == "Samil <samilatrizcoreach@gmail.com>" and m["Subject"] == "Shop 0 website"
    assert m.get_content_type() == "text/plain" and not m.is_multipart()
    body = m.get_content()
    assert "drive.google" not in body and body.rstrip().endswith("Just reply no and we won't email again")
    # a second run the same day sends nothing more
    assert run_day(con, settings, fake_clock, datetime(2026, 11, 9, 10, 30, tzinfo=clock.TZ)) == 0
    # weekends: nothing when SEND_WEEKENDS=no
    monkeypatch.setenv("SEND_WEEKENDS", "no")
    assert run_day(con, settings, fake_clock, datetime(2026, 11, 14, 9, 0, tzinfo=clock.TZ)) == 0
    # after the windows: nothing
    assert run_day(con, settings, fake_clock, datetime(2026, 11, 10, 23, 10, tzinfo=clock.TZ)) == 0
    variants = [r[0] for r in con.execute("SELECT variant FROM messages WHERE step=0")]
    assert abs(variants.count("A") - variants.count("B")) <= 1


def test_follow_ups_go_first_and_thread(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 5)
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))   # Mon: 5 first emails
    add_leads_more = [("late%d@later%d.ae" % (i, i)) for i in range(5)]
    for i, e in enumerate(add_leads_more):
        con.execute("INSERT INTO leads(email, business, segment, status, next_step, imported_at, mx_status) "
                    "VALUES(?, ?, 'B', 'queued', 0, '2026-11-02', 'ok')", (e, "Later %d" % i))
    smtp.outbox.clear()
    run_day(con, settings, fake_clock, datetime(2026, 11, 12, 9, 0, tzinfo=clock.TZ))  # Thu, day 3: follow ups due
    subjects = [m["Subject"] for m in smtp.outbox]
    assert len(subjects) == 10 and all(x.startswith("Re: Shop") for x in subjects[:5]), subjects  # follow ups first
    assert not any(x.startswith("Re:") for x in subjects[5:])
    fu = smtp.outbox[0]
    first = con.execute("SELECT message_id FROM messages WHERE step=0 AND to_email=?", (fu["To"],)).fetchone()[0]
    assert fu["In-Reply-To"] == first and first in fu["References"]
    text = fu.get_content()
    assert "bringing this back up" in text and "wrote:\n\n> Hi there" in text
    lead = db.lead_by_email(con, fu["To"])
    assert lead["next_step"] == 2 and lead["next_due"] == "2026-11-16"   # day 7 is Monday the 16th
    smtp.outbox.clear()
    run_day(con, settings, fake_clock, datetime(2026, 11, 16, 9, 0, tzinfo=clock.TZ))  # day 7: follow up 2
    texts = [m.get_content() for m in smtp.outbox if m["To"].startswith("owner")]
    assert len(texts) == 5 and all("one more thought" in t for t in texts)
    lead = db.lead_by_email(con, "owner0@shop0.ae")
    assert lead["status"] == "active" and lead["next_step"] == 3 and lead["next_due"] == "2026-11-23"   # day 14
    # the rest of the sequence: day 14, 30, 60 and 90, every one in the same thread, then it stops
    for when, step, words in (((2026, 11, 23), 3, "just checking in"), ((2026, 12, 9), 4, "keep this one short"),
                              ((2027, 1, 8), 5, "Our offer for Shop 0 is still open"),
                              ((2027, 2, 8), 6, "this is our last email for now")):
        smtp.outbox.clear()
        run_day(con, settings, fake_clock, datetime(*when, 9, 0, tzinfo=clock.TZ))
        mine = [m for m in smtp.outbox if m["To"] == "owner0@shop0.ae"]
        assert len(mine) == 1 and words in mine[0].get_content() and mine[0]["Subject"] == "Re: Shop 0 website", (when, step)
        assert con.execute("SELECT step FROM messages WHERE to_email='owner0@shop0.ae' ORDER BY id DESC").fetchone()[0] == step
    assert db.lead_by_email(con, "owner0@shop0.ae")["status"] == "done"
    assert con.execute("SELECT COUNT(*) FROM messages WHERE to_email='owner0@shop0.ae'").fetchone()[0] == 7


REPLY = """From: Shop Owner <owner0@shop0.ae>
To: samilatrizcoreach@gmail.com
Subject: Re: Shop 0 website
Message-ID: <reply1@shop0.ae>
In-Reply-To: {mid}
Date: Tue, 10 Nov 2026 10:00:00 +0400
Content-Type: text/plain

Yes please send me some examples

On Mon, 9 Nov 2026 at 09:01, Samil <samilatrizcoreach@gmail.com> wrote:
> Hi there
"""


def test_reply_stops_sequence_and_drafts(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 2)
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    mid = con.execute("SELECT message_id FROM messages WHERE to_email='owner0@shop0.ae'").fetchone()[0]
    fake_clock.set(datetime(2026, 11, 10, 11, 0, tzinfo=clock.TZ))
    info = replies.process(con, settings, settings.inboxes[0], REPLY.format(mid=mid).encode())
    assert info["label"] == "interested" and "Here are some sites we've built" in info["draft"]
    lead = db.lead_by_email(con, "owner0@shop0.ae")
    assert lead["status"] == "replied" and lead["waiting_on_me"] == 1 and lead["next_due"] is None
    assert replies.process(con, settings, settings.inboxes[0], REPLY.format(mid=mid).encode()) is None  # once only
    smtp.outbox.clear()
    run_day(con, settings, fake_clock, datetime(2026, 11, 12, 9, 0, tzinfo=clock.TZ))
    assert [m["To"] for m in smtp.outbox] == ["owner1@shop1.ae"]  # no follow up for the one who replied
    text = report.build(con, settings)
    top = text.index("## Interested: reply to these first")
    assert top < text.index("## Sent") and "owner0@shop0.ae" in text and "Here are some sites we've built" in text


def test_out_of_office_pushes_the_next_email(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 1)
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    mid = con.execute("SELECT message_id FROM messages").fetchone()[0]
    ooo = REPLY.format(mid=mid).replace("Yes please send me some examples", "I am on annual leave until 20 November 2026.") \
        .replace("Subject: Re: Shop 0 website", "Subject: Out of Office: Shop 0 website\nAuto-Submitted: auto-replied")
    info = replies.process(con, settings, settings.inboxes[0], ooo.encode())
    assert info["label"] == "out_of_office" and info["pushed_to"] == "2026-11-21"
    lead = db.lead_by_email(con, "owner0@shop0.ae")
    assert lead["status"] == "active" and lead["next_due"] == "2026-11-21"


def test_three_bounces_in_a_day_pause(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 5)
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    from test_checks import BOUNCE

    for n in (0, 1, 2):
        mid = con.execute("SELECT message_id FROM messages WHERE to_email='owner%d@shop%d.ae'" % (n, n)).fetchone()[0]
        raw = BOUNCE.replace("gone@oldsalon.ae", "owner%d@shop%d.ae" % (n, n)).replace("<abc123@gmail.com>", mid)
        info = replies.process(con, settings, settings.inboxes[0], raw.encode())
        assert info["label"] == "bounce (hard)"
        assert db.lead_by_email(con, "owner%d@shop%d.ae" % (n, n))["status"] == "bounced"
    assert "owner2@shop2.ae" in suppression.load()
    # Each bounce counts against the inbox that sent it: one that reaches 3 in a day pauses, the others carry on.
    held = {i.key: safety.inbox_paused(con, i.key) for i in settings.inboxes}
    counts = dict(con.execute("SELECT inbox, COUNT(*) FROM messages WHERE status='bounced' GROUP BY inbox").fetchall())
    for key, n in counts.items():
        assert bool(held[key]) == (n >= 3), (key, n)
    assert not safety.paused(con), "sending as a whole never stops for bounces"
    for key, p in held.items():
        if p:
            assert "of its emails bounced on 2026-11-09" in p["reason"]
            safety.resume_inbox(con, key)
            assert not safety.inbox_paused(con, key)


def test_spam_complaint_pauses_and_suppresses(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 1)
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    mid = con.execute("SELECT message_id FROM messages").fetchone()[0]
    raw = REPLY.format(mid=mid).replace("Yes please send me some examples", "Stop spamming me or I will report you")
    info = replies.process(con, settings, settings.inboxes[0], raw.encode())
    assert info["label"] == "opt_out"
    sent_by = con.execute("SELECT inbox FROM messages").fetchone()[0]
    assert safety.inbox_paused(con, "inbox1") and "owner0@shop0.ae" in suppression.load(), "the inbox that got the reply pauses"
    assert not safety.paused(con)


def test_smtp_rejection_pauses(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 3)
    smtp.fail_data = (550, b"5.4.5 Daily user sending limit exceeded")
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    assert len(smtp.outbox) == 0 and not safety.paused(con)
    assert all("refused" in safety.inbox_paused(con, i.key)["reason"] for i in settings.inboxes), "each inbox the server refused pauses itself"


def test_refused_address_is_a_bounce(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 3)
    smtp.refuse["owner0@shop0.ae"] = (550, b"5.1.1 The email account that you tried to reach does not exist")
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    assert db.lead_by_email(con, "owner0@shop0.ae")["status"] == "bounced"
    assert not safety.paused(con)  # one bounce: it carries on (3 in a day pause)


def test_two_inboxes_share_leads(project, con, smtp, dns_pass, fake_clock):
    (project / ".env").write_text("# test\n")
    env = dict(ENV, INBOX2_EMAIL="samil@rizcoreach-mail.com", INBOX2_PROVIDER="workspace", INBOX2_APP_PASSWORD="abcdefghijklmnop")
    s = config.load_settings(env)
    approve(con)
    add_leads(con, 20)
    run_day(con, s, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    by_inbox = dict(con.execute("SELECT inbox, COUNT(*) FROM messages GROUP BY inbox").fetchall())
    assert by_inbox == {"inbox1": 10, "inbox2": 10}
    senders = [m["From"] for m in smtp.outbox]
    # Both start early in the day (each inbox's emails are spread over the whole day, so the very first few can
    # come from one of them: checking the first 4 failed about 1 run in 20).
    assert all(min(i for i, f in enumerate(senders) if inbox in f) < 10 for inbox in ("samilatrizcoreach@gmail.com", "samil@rizcoreach-mail.com"))


def test_dry_run_sends_nothing(project, con, settings, smtp, fake_clock, capsys, monkeypatch):
    add_leads(con, 3)
    fake_clock.set(datetime(2026, 11, 8, 12, 0, tzinfo=clock.TZ))  # a Sunday: emails go out every day by default
    sender.SendRun(con, settings, dry_run=True).run()
    assert "Plan for today, Sunday 8 November" in capsys.readouterr().out
    monkeypatch.setenv("SEND_WEEKENDS", "no")                       # Monday to Friday only
    sender.SendRun(con, settings, dry_run=True).run()
    out = capsys.readouterr().out
    assert "This is what Monday 9 November would send" in out and "Subject: Shop 0 website" in out
    assert smtp.outbox == [] and con.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0


def test_weekly_report(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 5)
    run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    fake_clock.set(datetime(2026, 11, 13, 17, 0, tzinfo=clock.TZ))  # Friday
    path = report.write(con, settings)
    text = path.read_text()
    assert path.name == "2026-11-13.md" and "## Weekly review" in text and "Too early to judge" in text
    assert "| samilatrizcoreach@gmail.com |" in text


def test_fifty_a_day_from_each_inbox_all_go_out_by_10pm(project, con, smtp, dns_pass, fake_clock):
    (project / ".env").write_text("# test\n")
    s = config.load_settings(dict(ENV, INBOX2_EMAIL="rizco.two@gmail.com", INBOX2_APP_PASSWORD="abcdefghijklmnop"))
    approve(con)
    add_leads(con, 130)
    sent = run_day(con, s, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    assert sent == 100
    rows = con.execute("SELECT inbox, sent_at FROM messages WHERE sent_date='2026-11-09' ORDER BY sent_at").fetchall()
    times = [clock.parse(r["sent_at"]) for r in rows]
    assert times[-1] <= clock.at(times[0].date(), 23) and times[0] >= clock.at(times[0].date(), 8)
    assert all((b - a).total_seconds() >= 45 for a, b in zip(times, times[1:]))  # never two at once
    by_six = sum(1 for t in times if t.hour < 18)
    assert by_six >= len(times) * 0.65  # most go out during the working day
    per_hour = lambda hours: sum(1 for t in times if t.hour in hours) / len(hours)  # noqa: E731
    assert per_hour((10, 11, 13, 14)) > per_hour((18, 19, 20, 21))  # busiest in the sweet spots
    by_inbox = {}
    for r in rows:
        by_inbox.setdefault(r["inbox"], []).append(clock.parse(r["sent_at"]))
    for key, ts in by_inbox.items():
        assert len(ts) == 50 and all((b - a).total_seconds() >= 60 for a, b in zip(ts, ts[1:])), key


def test_late_start_catches_up_without_bursts(project, con, settings, smtp, dns_pass, fake_clock):
    con.execute("INSERT INTO messages(inbox, kind, step, status, sent_date, to_email) VALUES('inbox1', 'campaign', 0, 'sent', '2026-10-01', 'x@y.ae')")
    approve(con)
    add_leads(con, 60)
    sent = run_day(con, settings, fake_clock, datetime(2026, 11, 9, 20, 45, tzinfo=clock.TZ))  # Mac woke at 20:45
    times = [clock.parse(r[0]) for r in con.execute("SELECT sent_at FROM messages WHERE sent_date='2026-11-09' ORDER BY sent_at")]
    assert 0 < sent <= 50 and times[-1] < clock.at(times[0].date(), 23)
    assert all((b - a).total_seconds() >= 45 for a, b in zip(times, times[1:]))
    assert con.execute("SELECT COUNT(*) FROM leads WHERE status='queued'").fetchone()[0] == 60 - sent  # the rest wait


def test_new_inbox_starts_small_and_rises_by_itself(project, con, fake_clock):
    (project / ".env").write_text("# test\n")
    s = config.load_settings(dict(ENV, INBOX2_EMAIL="rizco.two@gmail.com", INBOX2_APP_PASSWORD="abcdefghijklmnop"))
    one, two = s.inboxes
    fake_clock.set(datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ))
    db.set_state(con, "warmup_start:inbox2", "2026-11-09")
    assert schedule.limits(con, two, clock.today())["cap"] == 5, "cold email from day 1, a few"
    assert "new inbox, day 1: 5 a day, rising by itself" in schedule.limits(con, two, clock.today())["why"]
    assert [schedule.cap_on(con, two, datetime(2026, 11, d).date()) for d in (15, 16, 22, 23, 29, 30)] == [5, 12, 12, 25, 25, 40]
    assert schedule.cap_on(con, one, datetime(2026, 11, 9).date()) == 50, "an inbox that wasn't added as new is not ramped"
    f = schedule.forecast(con, [one, two], targets=(50, 90, 100))
    assert f["today"] == 55 and f["full"] == 90, "a new free Gmail stays at 40 a day"
    assert f["reach"][50] == datetime(2026, 11, 9).date() and f["reach"][90] == datetime(2026, 11, 30).date()
    assert f["reach"][100] == "needs 1 more inbox"


def test_leads_added_during_the_day_go_out_the_same_day(project, con, settings, smtp, dns_pass, fake_clock, monkeypatch):
    approve(con)
    add_leads(con, 3)
    original = sender.SendRun.send_one
    added = []

    def send_one(self, inbox, lead_id, step):
        result = original(self, inbox, lead_id, step)
        if not added:  # you drop a new lead file in after the first email went out
            added.append(clock.now())
            for i in range(4):
                con.execute("INSERT INTO leads(email, business, segment, status, next_step, imported_at, mx_status) "
                            "VALUES(?, ?, 'B', 'queued', 0, '2026-11-09', 'ok')", ("late%d@later%d.ae" % (i, i), "Later %d" % i))
        return result

    monkeypatch.setattr(sender.SendRun, "send_one", send_one)
    assert run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ)) == 7
    late = [clock.parse(r[0]) for r in con.execute("SELECT sent_at FROM messages WHERE to_email LIKE 'late%'")]
    assert len(late) == 4 and all(t > added[0] and t.hour < 23 for t in late)


def test_hourly_job_starts_the_sender_when_there_is_more_to_send(project, con, settings, fake_clock, monkeypatch):
    from outreach import cli, launchd

    started = []
    monkeypatch.setattr(launchd, "IS_MAC", True)
    monkeypatch.setattr(sender, "spawn", lambda key, fast=False: started.append(key) or True)
    add_leads(con, 2)
    fake_clock.set(datetime(2026, 11, 9, 13, 0, tzinfo=clock.TZ))
    assert not cli.start_sending_if_needed(con, settings)                 # not approved yet
    approve(con)
    assert cli.start_sending_if_needed(con, settings) and started == ["inbox1"], "the inbox's own send"
    with sender.Lock(sender.inbox_lock("inbox1")):
        assert not cli.start_sending_if_needed(con, settings), "already sending: left alone"
        assert sender.sending("inbox1") and sender.sending() and not sender.sending("inbox2")
    fake_clock.set(datetime(2026, 11, 9, 22, 50, tzinfo=clock.TZ))
    assert not cli.start_sending_if_needed(con, settings)                 # too late today
    fake_clock.set(datetime(2026, 11, 14, 11, 0, tzinfo=clock.TZ))
    monkeypatch.setenv("SEND_WEEKENDS", "no")
    assert not cli.start_sending_if_needed(con, settings)                 # Saturday, with weekends off
    monkeypatch.delenv("SEND_WEEKENDS")
    fake_clock.set(datetime(2026, 11, 10, 11, 0, tzinfo=clock.TZ))
    con.execute("UPDATE leads SET status='done'")
    assert not cli.start_sending_if_needed(con, settings)                 # nothing left to send


def test_the_morning_send_updates_itself_first(project, con, settings, monkeypatch):
    import os

    from outreach import cli, updater

    class Restarted(Exception):
        pass

    monkeypatch.delenv("OUTREACH_JUST_UPDATED", raising=False)
    monkeypatch.setattr(updater, "available", lambda: True)
    monkeypatch.setattr(updater, "update", lambda con, log=print: "Updated to the latest version (abc1234).")
    calls = []
    monkeypatch.setattr(os, "execv", lambda exe, argv: calls.append(argv) or (_ for _ in ()).throw(Restarted()))
    monkeypatch.setattr(config, "load_settings", lambda env=None: settings)
    try:
        cli.main(["send"])
        assert False, "should have restarted on the new version"
    except Restarted:
        pass
    assert calls and calls[0][-1] == "send" and os.environ["OUTREACH_JUST_UPDATED"] == "1"
    monkeypatch.delenv("OUTREACH_JUST_UPDATED")


def test_send_the_rest_now_goes_about_one_a_minute(project, con, settings, smtp, dns_pass, fake_clock):
    approve(con)
    add_leads(con, 20)
    fake_clock.set(datetime(2026, 11, 9, 10, 0, tzinfo=clock.TZ))
    schedule.set_fast(con)
    assert sender.SendRun(con, settings).run() == 20
    times = [clock.parse(r[0]) for r in con.execute("SELECT sent_at FROM messages ORDER BY sent_at")]
    gaps = [(b - a).total_seconds() for a, b in zip(times, times[1:])]
    assert all(55 <= g <= 75 for g in gaps), gaps                      # about a minute apart
    assert (times[-1] - times[0]).total_seconds() < 25 * 60          # all 20 out in under half an hour
    tomorrow = datetime(2026, 11, 10, 9, 0, tzinfo=clock.TZ)
    fake_clock.set(tomorrow)
    assert not schedule.fast_today(con)                              # back to normal the next day


def test_pressing_send_the_rest_now_during_a_normal_day(project, con, settings, smtp, dns_pass, fake_clock, monkeypatch):
    approve(con)
    add_leads(con, 12)
    original = sender.SendRun.send_one
    pressed = []

    def send_one(self, inbox, lead_id, step):
        result = original(self, inbox, lead_id, step)
        if not pressed:
            pressed.append(clock.now())
            schedule.set_fast(con)  # you press the button after the first email went out
        return result

    monkeypatch.setattr(sender.SendRun, "send_one", send_one)
    assert run_day(con, settings, fake_clock, datetime(2026, 11, 9, 9, 0, tzinfo=clock.TZ)) == 12
    times = [clock.parse(r[0]) for r in con.execute("SELECT sent_at FROM messages ORDER BY sent_at")]
    assert (times[-1] - pressed[0]).total_seconds() < 15 * 60       # the other 11 within about 12 minutes


def test_lead_hunter_file_is_taken_as_it_is(project, con, monkeypatch):
    """Lead Hunter already judged each website: its segment column wins, so a weak site the cold email system would
    call good (or couldn't check) still goes out instead of being skipped."""
    from outreach import sitecheck

    monkeypatch.setattr(sitecheck, "check_site", lambda url: {"state": "ok", "final_url": url, "https": True, "mobile": True, "checked_at": "2026-11-26T10:00:00+04:00"})
    header = ["business_name", "first_name", "email", "website", "instagram", "phone", "niche", "area", "source", "notes", "status", "segment"]
    rows = [["Glow Salon", "", "info@glowsalon.ae", "https://glowsalon.ae/", "", "", "Salons", "JLT, Dubai", "Google Maps", "", "New", "C"],
            ["Bloom Nails", "", "bloomnails@gmail.com", "", "", "", "Salons", "JLT, Dubai", "Google", "", "New", "B"],
            ["Fresh Cafe", "", "hello@freshcafe.ae", "https://freshcafe.ae/", "", "", "Cafes", "JLT, Dubai", "Google Maps", "new business", "New", "A"]]
    path = write_csv(project, "rizcoreach-cold-email-2026-11-26.csv", rows, header)
    r = importer.import_file(con, path, log=lambda *a: None)
    got = {l["email"]: l["segment"] for l in con.execute("SELECT email, segment FROM leads")}
    assert got == {"info@glowsalon.ae": "C", "bloomnails@gmail.com": "B", "hello@freshcafe.ae": "A"}, got
    assert r["stats"].get("seg_SKIP", 0) == 0
