"""rizco send: sends today's emails one at a time, inside the Dubai sending windows.

Order each day: follow ups first, then new leads. Inboxes take turns. Each inbox waits a random
3 to 9 minutes between its own emails. Replies are checked before the first email and every 20
minutes, so nobody who answered gets a follow up.
"""
from __future__ import annotations

import fcntl
import json
import os
import random
from collections import deque
from datetime import timedelta
from typing import Dict, List, Optional

from . import (clock, config, db, dnscheck, emailcheck, mailer, replies, safety, schedule, segment, sitecheck, suppression,
               templates)
from .config import Inbox, Settings
from .mailbox import Mailbox

REPLY_CHECK_EVERY = timedelta(minutes=20)
REPLAN_EVERY = timedelta(minutes=15)
SITE_RECHECK_AFTER = timedelta(days=14)


def log(*parts) -> None:
    print("[%s] %s" % (clock.now().strftime("%H:%M:%S"), " ".join(str(p) for p in parts)), flush=True)


class Lock:
    """Stops two runs of the same job at once (for example the 8:00 job and you by hand)."""

    MESSAGES = {"send": "Another send is already running (maybe the 8:00 job). Let it finish, or stop it first.",
                "auto": "The hourly job is already running."}
    # Each inbox sends in its own run, with its own lock: "send-inbox2" while inbox2 is sending.

    def __init__(self, name: str = "send"):
        self.name = name
        self.path = config.path("data", "%s.lock" % name)
        self.f = None

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.f = open(self.path, "w")
        try:
            fcntl.flock(self.f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.f.close()
            if self.name.startswith("send-"):
                raise SystemExit("%s is already sending." % self.name[5:])
            raise SystemExit(self.MESSAGES.get(self.name, "Already running."))
        self.f.write("%d\n%s\n" % (os.getpid(), RESTARTABLE))  # restart_running() reads this
        self.f.flush()
        return self

    def __exit__(self, *exc):
        fcntl.flock(self.f, fcntl.LOCK_UN)
        self.f.close()

    @staticmethod
    def held(name: str = "send") -> bool:
        """True while that job is running."""
        path = config.path("data", "%s.lock" % name)
        if not path.exists():
            return False
        with open(path, "a") as f:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                return True
            fcntl.flock(f, fcntl.LOCK_UN)
        return False


def inbox_lock(key: str) -> str:
    return "send-" + key


# ----------------------------------------------------------------------------- restarting on a new version
# A send runs all day with the wording it loaded at the start, so after an update the running sends are restarted:
# the email wording is read when each email is written, so every lead still in the queue gets the new version.
RESTARTABLE = "restarts-between-emails"


class Restart(Exception):
    """Asked to start again on the new version (between two emails, never in the middle of one)."""


def restart_token(con, key: str):
    return db.get_state(con, "restart:" + key)


def restart_running(con, log=print, wait: float = 120.0) -> List[str]:
    """Stops every inbox's send that is running and starts it again, so it uses the code on disk now. A send
    from this version stops between two emails by itself. One from an older version gets Ctrl+C, the same as
    stopping it by hand. Returns the inboxes started again."""
    import signal
    import time
    import uuid

    s = config.load_settings()
    restarted = []
    for inbox in s.inboxes:
        name = inbox_lock(inbox.key)
        if not Lock.held(name):
            continue
        try:
            lines = config.path("data", "%s.lock" % name).read_text().split()
        except OSError:
            lines = []
        if RESTARTABLE in lines:
            db.set_state(con, "restart:" + inbox.key, uuid.uuid4().hex)
        elif lines and lines[0].isdigit():
            try:
                os.kill(int(lines[0]), signal.SIGINT)
            except OSError:
                pass
        end = time.time() + wait
        while Lock.held(name) and time.time() < end:
            time.sleep(1)
        if Lock.held(name):
            log("%s: its send didn't stop, so it carries on with the old version. Try again in a minute." % inbox.email)
            continue
        if spawn(inbox.key):
            restarted.append(inbox.key)
            log("%s: sending again on the new version." % inbox.email)
    return restarted


def sending(key: Optional[str] = None) -> bool:
    """Is anything sending (the 8:00 job or any inbox), or this inbox?"""
    if key:
        return Lock.held(inbox_lock(key))
    return Lock.held("send") or any(Lock.held(inbox_lock("inbox%d" % n)) for n in range(1, 10))


def spawn(key: str, fast: bool = False) -> bool:
    """Starts this inbox's own send in the background (Send now on the dashboard, the 8:00 job, the hourly job).
    caffeinate keeps the Mac awake while it sends. Its log is logs/send-<inbox>.log."""
    import subprocess
    import sys

    from . import launchd

    if sending(key):
        return False
    args = [sys.executable, str(config.ROOT / "run.py"), "send", "--inbox", key] + (["--fast"] if fast else [])
    if launchd.IS_MAC:
        args = ["/usr/bin/caffeinate", "-i"] + args
    config.logs_dir().mkdir(parents=True, exist_ok=True)
    out = open(config.logs_dir() / ("send-%s.log" % key), "a")
    env = dict(os.environ, OUTREACH_JUST_UPDATED="1")  # the 8:00 job updates first; an inbox's own send never does
    subprocess.Popen(args, cwd=str(config.ROOT), stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                     start_new_session=True, env=env)
    return True


# ----------------------------------------------------------------------------- composing

def compose(con, settings: Settings, inbox: Inbox, lead, step: int, variant: Optional[str] = None) -> Dict:
    if step == 0:
        variant = variant or lead["variant"] or schedule.choose_variant(con, lead["segment"])
        subject, body, full = templates.first_email(lead, variant, settings)
        text, in_reply_to, refs = full, None, None
    else:
        sent = con.execute(
            "SELECT * FROM messages WHERE lead_id=? AND kind='campaign' AND status='sent' ORDER BY step, sent_at",
            (lead["id"],),
        ).fetchall()
        first = sent[0]
        variant = lead["variant"]
        body, full = templates.follow_up(lead, step, settings)
        subject = templates.reply_subject(first["subject"])
        original = first["body"]
        text = full + "\n\n" + templates.quote(original, clock.parse(first["sent_at"]), settings.from_name, inbox.email)
        refs = [m["message_id"] for m in sent if m["message_id"]]
        in_reply_to = refs[-1] if refs else None
    problems, warnings = templates.lint(subject, body, full, step, templates.allowed_links(settings), templates.word_limit(lead))
    return {"subject": subject, "body": body, "full": full, "text": text, "variant": variant,
            "in_reply_to": in_reply_to, "refs": refs, "problems": problems, "warnings": warnings}


def recheck(con, lead) -> Optional[str]:
    """Right before a first email: re-verify the address and what we claim. Returns a reason to skip, or None."""
    email, fixed, problem = emailcheck.clean(lead["email"])  # leads imported before the address checks got stricter
    if problem:
        db.update_lead(con, lead["id"], status="blocked", stop_reason="email address: " + problem)
        return "email address: " + problem
    if email != lead["email"]:
        if db.lead_by_email(con, email) or suppression.is_suppressed(email, suppression.load()):
            db.update_lead(con, lead["id"], status="blocked", stop_reason="after fixing a typo (%s) it's a duplicate" % fixed)
            return "after fixing a typo (%s) it's a duplicate or on the suppression list" % fixed
        db.update_lead(con, lead["id"], email=email, mx_status="unchecked")
        db.log_event(con, "fixed", "%s: %s" % (lead["business"], fixed), lead["id"])
        lead = db.lead(con, lead["id"])
    if lead["mx_status"] == "unchecked":
        status = dnscheck.mx_status(lead["email"].split("@")[1])
        db.update_lead(con, lead["id"], mx_status=status)
        if status == "none":
            db.update_lead(con, lead["id"], status="blocked", stop_reason="email domain has no MX records")
            return "email domain has no MX records"
    if lead["segment"] != "C" or not lead["website"]:
        return None
    checked = clock.parse(lead["site_checked_at"]) if lead["site_checked_at"] else None
    stale = not checked or clock.now() - checked > SITE_RECHECK_AFTER
    if not stale and lead["observation_kind"] not in ("down", "error", "slow"):
        return None
    site = sitecheck.check_site(lead["website"])
    decision = segment.decide(dict(lead), site)
    fields = dict(site_json=json.dumps(site), site_checked_at=site["checked_at"], segment=decision["segment"],
                  segment_reason=decision["segment_reason"], observation=decision.get("observation"),
                  observation_kind=decision.get("observation_kind"))
    if decision["segment"] == "SKIP":
        fields.update(status="skipped", stop_reason="site rechecked: " + decision["segment_reason"])
    db.update_lead(con, lead["id"], **fields)
    if decision["segment"] == "SKIP":
        return "site rechecked before sending: " + decision["segment_reason"]
    return None


# ----------------------------------------------------------------------------- the run

class SendRun:
    def __init__(self, con, settings: Settings, dry_run: bool = False, limit: Optional[int] = None, fast: bool = False,
                 only: Optional[str] = None):
        self.con = con
        self.s = settings
        self.only = only   # one inbox's own run (inbox2): its own queue and pace, nobody else's
        self.dry = dry_run
        self.limit = limit
        self.fast = fast
        self.sent = 0
        self.last_reply_check = None
        self.token = restart_token(con, only) if only else None

    # -- checks before anything is sent
    def ready_inboxes(self) -> List[Inbox]:
        con, ok = self.con, []
        for inbox in self.mine():
            if not inbox.can_login:
                log("%s: no App Password or Google sign in in .env, skipping this inbox" % inbox.email)
                continue
            p = safety.inbox_paused(con, inbox.key)
            if p:
                log("%s: paused (%s). Resume it on the dashboard." % (inbox.email, p.get("reason", "")))
                continue
            cached = db.get_state(con, "dns_ok:" + inbox.key)
            if cached == clock.today().isoformat():
                ok.append(inbox)
                continue
            rep = dnscheck.check_inbox(inbox)
            if rep.can_send:
                db.set_state(con, "dns_ok:" + inbox.key, clock.today().isoformat())
                ok.append(inbox)
            else:
                bad = [c.name for c in (rep.spf, rep.dkim) if not c.ok]
                log("%s: not sending, %s %s not pass%s. Run  rizco check  to see how to fix it."
                    % (inbox.email, " and ".join(bad), "does" if len(bad) == 1 else "do",
                       " (the DNS lookup failed: is the internet on?)" if rep.lookup_failed else ""))
        return ok

    def mine(self) -> List[Inbox]:
        return [i for i in self.s.inboxes if not self.only or i.key == self.only]

    def check_replies(self, why: str = "") -> None:
        if self.dry or not any(i.has_imap for i in self.mine()):
            return
        log("Checking replies%s..." % (" (" + why + ")" if why else ""))
        try:
            if self.only:  # its own inbox only: the other inboxes' runs check theirs
                replies.check_inbox(self.con, self.s, self.s.inbox(self.only), log=lambda m: log(m.strip()))
            else:
                replies.check_all(self.con, self.s, log=lambda m: log(m.strip()))
        except Exception as e:  # noqa: BLE001 - sending carries on, replies are checked again later
            log("Could not check replies: %s" % e)
        self.last_reply_check = clock.now()

    def eligible(self, lead_id: int, step: int, inbox_key: str):
        lead = db.lead(self.con, lead_id)
        if not lead:
            return None
        if suppression.is_suppressed(lead["email"], suppression.load()):
            return None
        if step == 0:
            return lead if lead["status"] == "queued" else None
        ok = lead["status"] == "active" and lead["next_step"] == step and lead["inbox"] == inbox_key \
            and lead["next_due"] and lead["next_due"] <= clock.today().isoformat()
        return lead if ok else None

    # -- one email
    def send_one(self, inbox: Inbox, lead_id: int, step: int) -> str:
        """Returns sent, skipped, stop_inbox or stop_all."""
        con = self.con
        lead = self.eligible(lead_id, step, inbox.key)
        if not lead:
            return "skipped"
        if step == 0:
            reason = recheck(con, lead)
            if reason:
                log("Skipping %s: %s" % (lead["email"], reason))
                return "skipped"
            lead = db.lead(con, lead_id)
        c = compose(con, self.s, inbox, lead, step)
        if c["problems"]:
            db.update_lead(con, lead_id, status="blocked", stop_reason="email failed checks: " + "; ".join(c["problems"]))
            log("Not sending to %s: the email failed checks (%s). See the report." % (lead["email"], ", ".join(c["problems"])))
            return "skipped"
        message_id = mailer.new_message_id(inbox)
        msg = mailer.build(inbox, self.s.from_name, lead["email"], c["subject"], c["text"], message_id, c["in_reply_to"], c["refs"])
        now = clock.now()
        row = dict(lead_id=lead_id, inbox=inbox.key, kind="campaign", step=step, to_email=lead["email"],
                   subject=c["subject"], body=c["text"], message_id=message_id, in_reply_to=c["in_reply_to"],
                   refs=" ".join(c["refs"] or []), segment=lead["segment"], variant=c["variant"],
                   sent_at=clock.iso(now), sent_date=now.date().isoformat())
        attempts = 0
        while True:
            try:
                mailer.send(inbox, msg)
                break
            except mailer.SendError as e:
                attempts += 1
                if e.kind == "network" and attempts < 3:
                    log("No connection to %s, trying again in a minute (%s)" % (inbox.smtp_host, e))
                    clock.sleep(60)
                    continue
                if e.kind == "network":
                    log("%s: still no connection after 3 tries. Stopping this inbox for today." % inbox.email)
                    return "stop_inbox"
                if e.kind == "recipient":
                    self._record(row, status="bounced", error=str(e))
                    db.update_lead(con, lead_id, status="bounced", reply_class="bounce", next_due=None,
                                   stop_reason="address refused by the server: %s" % e)
                    suppression.add(con, lead["email"], "hard bounce")
                    log("%s was refused (%s). Marked as a bounce." % (lead["email"], e))
                    safety.after_bounce(con, row["sent_date"], log, inbox)
                    return "stop_inbox" if safety.inbox_paused(con, inbox.key) else "skipped"
                self._record(row, status="failed", error=str(e))
                what = {"auth": "the mail server refused the login", "temporary": "the mail server is refusing mail for now",
                        "policy": "the mail server refused our email"}.get(e.kind, "sending failed")
                safety.pause_inbox(con, inbox, what, str(e)[:300], log)
                return "stop_inbox"
        self._record(row, status="sent")
        first_date = clock.parse(lead["first_sent_at"]).date() if lead["first_sent_at"] else now.date()
        due = schedule.next_due_after(step, first_date, now.date())
        fields = dict(last_sent_at=row["sent_at"], next_due=due)
        if step == 0:
            fields.update(status="active", inbox=inbox.key, variant=c["variant"], first_sent_at=row["sent_at"], next_step=1)
        elif due:
            fields.update(next_step=step + 1)
        else:
            fields.update(status="done", next_step=None, stop_reason="sequence finished, no reply")
        db.update_lead(con, lead_id, **fields)
        db.log_event(con, "sent", "step %d" % step, lead_id, inbox.key)
        if inbox.save_to_sent and inbox.has_imap:
            try:
                with Mailbox(inbox) as mb:
                    folder = mb.special("\\Sent")
                    if folder:
                        mb.append(folder, msg, "(\\Seen)")
            except Exception:  # noqa: BLE001
                pass
        self.sent += 1
        kind = "first email" if step == 0 else "follow up %d" % step
        log("Sent %s to %s (%s, segment %s, version %s) from %s" % (kind, lead["email"], lead["business"], lead["segment"], c["variant"], inbox.email))
        return "sent"

    def _record(self, row: Dict, status: str, error: str = "") -> None:
        cols = list(row) + ["status", "error"]
        self.con.execute("INSERT INTO messages(%s) VALUES(%s)" % (", ".join(cols), ", ".join("?" * len(cols))),
                         (*row.values(), status, error))

    def fast_switched_on(self) -> bool:
        """You pressed "Send the rest now" on the dashboard while this was running."""
        return not self.fast and not self.dry and schedule.fast_today(self.con, self.only)

    def restart_asked(self) -> bool:
        return bool(self.only) and not self.dry and restart_token(self.con, self.only) != self.token

    def sleep_until(self, when) -> None:
        while True:
            if self.restart_asked():
                raise Restart()
            left = (when - clock.now()).total_seconds()
            if left <= 0 or self.fast_switched_on():
                return
            clock.sleep(min(left, 60))

    # -- the whole day
    def run(self) -> int:
        con, s = self.con, self.s
        today = clock.today()
        p = safety.paused(con)
        if p and not self.dry:
            log("Sending is paused: %s" % p["reason"])
            if p.get("detail"):
                log(p["detail"])
            log("When you have looked into it, run:  rizco resume")
            return 0
        if s.problems:
            for problem in s.problems:
                log("Fix .env first: " + problem)
            if not self.dry:
                return 0
        if not self.dry and not db.get_state(con, "approved"):
            log("Sending has not been approved yet. First run  rizco test-email  then  rizco approve")
            return 0
        if not schedule.is_send_day(today):
            if not self.dry:
                log("It's %s in Dubai. No emails at weekends (SEND_WEEKENDS=no in .env)." % today.strftime("%A"))
                return 0
        if not self.dry and not schedule.current_window_end(clock.now()) and not schedule.next_window_start(clock.now()):
            log("Today's sending hours (8:00 to 23:00 Dubai time) are over. Nothing sent.")
            return 0

        if not self.dry:  # lead files you dropped in since yesterday
            from . import importer

            for result in importer.import_pending(con, log=lambda *m: log(" ".join(str(x) for x in m).strip())):
                for line in importer.summary_lines(result):
                    log(line.strip())
        inboxes = self.mine() if self.dry else self.ready_inboxes()
        if not inboxes:
            log("No inbox is ready to send.")
            return 0
        self.check_replies("before sending")
        if safety.paused(con) and not self.dry:
            return 0

        day = today if schedule.is_send_day(today) else schedule.next_send_day(today)
        if not self.dry and schedule.fast_today(con, self.only):
            self.fast = True
        plan = schedule.plan(con, s, day, inboxes, self.limit, preview=self.dry)
        if self.dry:
            return self.print_plan(plan, day)

        queues: Dict[str, deque] = {}
        targets: Dict[str, deque] = {}
        next_ok: Dict = {}
        last_by_inbox: Dict = {}

        def replan(first: bool = False) -> int:
            """Today's remaining emails, spread over the rest of the day. Picks up leads you added since."""
            left = None if self.limit is None else max(0, self.limit - self.sent)
            fresh = plan if first else schedule.plan(con, s, day, inboxes, left)
            if not self.dry:
                self.claim(fresh)
            begin = max(clock.now(), clock.at(day, *schedule.START)) + timedelta(seconds=random.uniform(0, 120 if first else 20))
            end = clock.at(day, *schedule.LAST_PLANNED)
            gap = schedule.FAST_GAP_SECONDS if self.fast else schedule.MIN_GAP_SECONDS
            sent_today = con.execute("SELECT COUNT(*) FROM messages WHERE sent_date=? AND kind='campaign' "
                                     "AND status IN ('sent', 'bounced')", (day.isoformat(),)).fetchone()[0]
            safety.note_planned(con, day.isoformat(), sent_today + sum(len(v["items"]) for v in fresh.values()))
            for k, v in fresh.items():
                queues[k] = deque((l["id"], step) for l, step in v["items"])
                if self.fast:  # everything is due now: the gaps below set the pace, about one a minute
                    targets[k] = deque([clock.now()] * len(queues[k]))
                else:
                    targets[k] = deque(schedule.spread_times(len(queues[k]), begin, end))
                soonest = last_by_inbox.get(k, begin) + timedelta(seconds=gap if k in last_by_inbox else 0)
                next_ok[k] = max(targets[k][0], soonest) if targets[k] else begin
                if first:
                    lim = v["limits"]
                    log("%s: %s. Already sent today: %d. Plan: %d follow ups, %d new."
                        % (v["inbox"].email, lim["why"], lim["sent"], len(v["items"]) - v["new"], v["new"]))
                    t = targets[k]
                    if t and self.fast:
                        log("%s: %d emails, about one a minute (Send the rest now)" % (v["inbox"].email, len(t)))
                    elif t:
                        avg = (t[-1] - t[0]).total_seconds() / 60 / max(1, len(t) - 1)
                        log("%s: %d emails today, spread from %s to %s (about one every %d minutes)"
                            % (v["inbox"].email, len(t), t[0].strftime("%H:%M"), t[-1].strftime("%H:%M"), max(3, round(avg))))
            return sum(len(q) for q in queues.values())

        if not replan(first=True):
            log("Nothing to send today: no follow ups due and no new leads (or today's limit is reached).")
            self.finish()
            return 0
        last_plan = clock.now()
        last_send = None
        last_gap = 0.0
        while True:
            if safety.paused(con):
                break
            if self.restart_asked():
                raise Restart()
            now = clock.now()
            window_end = schedule.current_window_end(now)
            if window_end is None:
                nxt = schedule.next_window_start(now)
                if nxt is None:
                    left = sum(len(q) for q in queues.values())
                    if left:
                        log("It's %s, today's sending hours are over. %d emails move to tomorrow."
                            % (now.strftime("%H:%M"), left))
                    break
                log("Waiting until %s to start sending (leave this running)." % nxt.strftime("%H:%M"))
                self.sleep_until(nxt + timedelta(seconds=random.uniform(0, 240)))
                continue
            if self.fast_switched_on():
                self.fast = True
                left = replan()
                last_plan = now
                log("Send the rest now: %d emails going out about one a minute." % left)
            if now - last_plan >= REPLAN_EVERY:  # new leads, or catching up after the Mac slept
                before = sum(len(q) for q in queues.values())
                after = replan()
                last_plan = now
                if after > before:
                    log("%d more emails added to today's plan (new leads or follow ups)." % (after - before))
            busy = [k for k, q in queues.items() if q]
            if not busy:
                break  # all done for now. The hourly job starts sending again if new leads arrive today.
            ready = [k for k in busy if next_ok[k] <= now]
            wake = min(next_ok[k] for k in busy)
            if last_send is not None:
                wake = max(wake, last_send + timedelta(seconds=last_gap))
                if ready and now < last_send + timedelta(seconds=last_gap):
                    ready = []
            if not ready:
                self.sleep_until(min(wake, window_end, last_plan + REPLAN_EVERY))
                continue
            key = min(ready, key=lambda k: next_ok[k])
            lead_id, step = queues[key].popleft()
            if targets[key]:
                targets[key].popleft()
            if step > 0 and (self.last_reply_check is None or clock.now() - self.last_reply_check > timedelta(minutes=10)):
                self.check_replies("before a follow up")
            elif self.last_reply_check and clock.now() - self.last_reply_check > REPLY_CHECK_EVERY:
                self.check_replies()
            if safety.paused(con):
                break
            inbox = s.inbox(key)
            result = self.send_one(inbox, lead_id, step)
            if result == "stop_all":
                break
            if result == "stop_inbox":
                queues[key].clear()
                targets[key].clear()
                self.con.execute("UPDATE leads SET inbox=NULL WHERE status='queued' AND first_sent_at IS NULL AND inbox=?", (key,))
                continue
            if result == "sent":
                last_send = clock.now()
                last_by_inbox[key] = last_send
                if self.fast:
                    last_gap = schedule.FAST_GAP_SECONDS + random.uniform(0, 10)
                    soonest = last_send + timedelta(seconds=schedule.FAST_GAP_SECONDS)
                else:
                    last_gap = schedule.global_gap()
                    # the next planned time, but never sooner than a minute after this one
                    soonest = last_send + timedelta(seconds=schedule.MIN_GAP_SECONDS + random.uniform(0, 30))
                planned = targets[key][0] if targets[key] else soonest
                next_ok[key] = max(planned, soonest)
            elif targets[key]:
                next_ok[key] = max(targets[key][0], clock.now())
        log("Done for now: %d emails sent." % self.sent)
        self.finish()
        return self.sent

    def claim(self, fresh: Dict) -> None:
        """New leads in this run's plan are this inbox's until it sends them, so another inbox's run never sends
        them too. One another inbox claimed first drops out of this plan."""
        for k, v in fresh.items():
            keep = []
            for lead, step in v["items"]:
                if step == 0:
                    got = self.con.execute("UPDATE leads SET inbox=? WHERE id=? AND status='queued' AND (inbox IS NULL OR inbox=?)",
                                           (k, lead["id"], k)).rowcount
                    if not got:
                        continue
                keep.append((lead, step))
            v["items"] = keep

    def release(self) -> None:
        """Leads this run claimed and didn't send go back to the shared queue."""
        keys = [i.key for i in self.mine()]
        if keys and not self.dry:
            self.con.execute("UPDATE leads SET inbox=NULL WHERE status='queued' AND first_sent_at IS NULL AND inbox IN (%s)"
                             % ",".join("?" * len(keys)), keys)

    def finish(self) -> None:
        """After the last send: one more reply check, then today's report."""
        self.release()
        self.check_replies("end of day")
        from . import report

        path = report.write(self.con, self.s)
        log("Report written: %s" % path)
        from . import launchd

        waiting = self.con.execute("SELECT COUNT(*) FROM leads WHERE waiting_on_me=1").fetchone()[0]
        if self.sent or waiting:
            msg = "%d emails sent today." % self.sent
            if waiting:
                msg += " %d %s waiting for your reply (drafts are in Gmail Drafts)." % (waiting, "person is" if waiting == 1 else "people are")
            launchd.notify("RizcoReach", msg)

    # -- dry run
    def print_plan(self, plan: Dict, day) -> int:
        con, s = self.con, self.s
        today = clock.today()
        print()
        if day != today:
            print("Today is %s in Dubai, and nothing is sent on weekends. This is what %s would send:"
                  % (today.strftime("%A"), clock.nice(day)))
        else:
            print("Plan for today, %s (Dubai time). Nothing is being sent: this is a dry run." % clock.nice(day))
        print("Emails go out one at a time, spread from 8:00 to 22:45 Dubai time (most of them during the day),")
        print("inboxes taking turns. Follow ups first, then new leads.")
        p = safety.paused(con)
        if p:
            print("\nNOTE: sending is paused right now (%s). Run  rizco resume  when ready." % p["reason"])
        if not db.get_state(con, "approved"):
            print("\nNOTE: real sending starts only after  rizco test-email  and  rizco approve")
        total = 0
        for key, v in plan.items():
            lim = v["limits"]
            print("\n%s (%s): %s. Sent today: %d. Today: %d follow ups and %d new leads."
                  % (v["inbox"].email, key, lim["why"], lim["sent"], len(v["items"]) - v["new"], v["new"]))
            if v["follow_ups_due"] > len(v["items"]) - v["new"]:
                print("  %d follow ups are due but over today's limit: they go first next time." % (v["follow_ups_due"] - (len(v["items"]) - v["new"])))
            for lead, step in v["items"]:
                total += 1
                c = compose(con, s, v["inbox"], lead, step, variant=lead["variant"] or "A")
                kind = "FIRST EMAIL" if step == 0 else "FOLLOW UP %d" % step
                version = ("version %s" % (lead["variant"] or "A or B (picked when sent, 50/50)")) if step == 0 else "version %s" % lead["variant"]
                print("\n" + "=" * 72)
                print("%d. %s to %s (%s), segment %s, %s" % (total, kind, lead["email"], lead["business"], lead["segment"], version))
                if lead["segment"] == "C" and step == 0:
                    print("   Why segment C: " + (lead["segment_reason"] or ""))
                print("Subject: %s\n" % c["subject"])
                print(c["full"])
                if c["problems"]:
                    print("\n   !! Would NOT be sent: " + ", ".join(c["problems"]))
                if c["warnings"]:
                    print("   (style note: %s)" % ", ".join(c["warnings"]))
        print("\n" + "=" * 72)
        queued = con.execute("SELECT COUNT(*) FROM leads WHERE status='queued'").fetchone()[0]
        print("%d emails planned. %d new leads waiting in the queue in total." % (total, queued))
        return 0
