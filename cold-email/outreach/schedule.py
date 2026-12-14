"""Daily limits, sending hours, and who is due today.

Each inbox sends up to its daily limit (500 by default, Gmail's own limit; DAILY_LIMIT in .env or the dashboard), follow ups
included. A brand new inbox (added as brand new) starts small on its first day and rises by itself (RAMP), while it
warms up every day (see warmup.py); a new free Gmail stays at 40 a day after that (NEW_GMAIL_CAP). Each lead goes out from an inbox that sends its campaign (website or Meta ads), and
only once that campaign's emails are approved.
Emails go out every day (SEND_WEEKENDS=no in .env for Monday to Friday only), spread from 8:00 to 22:45 Dubai time.
"""
from __future__ import annotations

import bisect
import os
import random
from datetime import date, datetime, timedelta
from typing import Dict, List, Optional, Tuple

from . import clock, config, db, suppression
from .config import Inbox, Settings

START = (8, 0)                  # Dubai time: the first emails of the day
WINDOWS = [(START, (23, 0))]    # sending hours, every day unless SEND_WEEKENDS=no
LAST_PLANNED = (22, 45)         # the day's emails are planned to be out by then
# How the day's emails are spread: most during the working day (busiest 10 to 12 and 1 to 3, when owners read
# email), fewer early in the morning and late in the evening.
HOUR_WEIGHTS = {8: 0.8, 9: 1.0, 10: 1.5, 11: 1.5, 12: 1.0, 13: 1.5, 14: 1.5, 15: 1.1, 16: 1.1, 17: 1.0,
                18: 0.8, 19: 0.7, 20: 0.7, 21: 0.6, 22: 0.5}
FAST_GAP_SECONDS = 60                                 # "Send the rest now": about one email a minute
MIN_GAP_SECONDS = 60                                  # never two emails from one inbox within a minute
GAP_SECONDS = (60, 180)                               # catching up after the Mac slept: 1 to 3 minutes apart
GLOBAL_GAP_SECONDS = (45, 90)                         # and never two emails within 45 seconds of each other
# The follow ups, as days after the first email: close together at first, then about monthly for three months.
# Every one replies in the same thread. Any reply, bounce or opt out stops the rest.
FOLLOW_UP_DAYS = {1: 3, 2: 7, 3: 14, 4: 30, 5: 60, 6: 90}
LAST_STEP = max(FOLLOW_UP_DAYS)
NOT_NOW_CHECK_IN_DAYS = 60   # someone who said "not now" is back on your Reply to these list after this many days
WARMUP_DAYS = 14                                      # a brand new inbox warms up the most in its first 14 days
# A brand new inbox's cold emails a day, by days since it was added: 5 in its first week, 12 in its second, 25 in its
# third, then its daily limit (at most NEW_GMAIL_CAP for a free Gmail address).
RAMP = ((7, 5), (14, 12), (21, 25))
NEW_GMAIL_CAP = 40


def ramp_start(con, inbox_key: str) -> Optional[date]:
    row = con.execute(
        "SELECT MIN(sent_date) AS d FROM messages WHERE inbox=? AND kind='campaign' AND status IN ('sent', 'bounced')",
        (inbox_key,),
    ).fetchone()
    return clock.parse_date(row["d"]) if row and row["d"] else None


def week_number(con, inbox_key: str, day: date) -> int:
    start = ramp_start(con, inbox_key)
    if not start or day < start:
        return 1
    return (day - start).days // 7 + 1




def sent_on(con, inbox_key: str, day: date) -> int:
    row = con.execute(
        "SELECT COUNT(*) AS n FROM messages WHERE inbox=? AND sent_date=? AND status IN ('sent', 'bounced')",
        (inbox_key, day.isoformat()),
    ).fetchone()
    return row["n"]


def warmup_start(con, inbox_key: str) -> Optional[date]:
    value = db.get_state(con, "warmup_start:" + inbox_key)
    return clock.parse_date(value) if value else None


def warmup_ends(con, inbox_key: str) -> Optional[date]:
    """The day a brand new inbox's busiest warm up ends, or None if it was not added as brand new."""
    start = warmup_start(con, inbox_key)
    return start + timedelta(days=WARMUP_DAYS) if start else None


def ramp_cap(con, inbox: Inbox, day: date) -> Optional[int]:
    """A brand new inbox's cold emails a day on this day, or None when no ramp applies (it was not added as new)."""
    start = warmup_start(con, inbox.key)
    if not start:
        return None
    days = max(0, (day - start).days)
    for upto, n in RAMP:
        if days < upto:
            return n
    return NEW_GMAIL_CAP if inbox.is_free else None


def ramp_text() -> str:
    (w1, a), (w2, b), (w3, c) = RAMP
    return ("It starts with %d cold emails a day and rises by itself: %d a day from day %d, %d from day %d, then up to %d a "
            "day from day %d (a free Gmail stays at most %d). It also warms up every day with your other inboxes."
            % (a, b, w1 + 1, c, w2 + 1, NEW_GMAIL_CAP, w3 + 1, NEW_GMAIL_CAP))


def cap_for(con, inbox: Inbox, day: date) -> int:
    ramp = ramp_cap(con, inbox, day)
    return inbox.daily_limit if ramp is None else min(inbox.daily_limit, ramp)


def limits(con, inbox: Inbox, day: date) -> Dict:
    sent = sent_on(con, inbox.key, day)
    cap = cap_for(con, inbox, day)
    start = warmup_start(con, inbox.key)
    days_in = (day - start).days + 1 if start else 0
    ramping = bool(start) and days_in <= RAMP[-1][0]
    why = "new inbox, day %d: %d a day, rising by itself" % (days_in, cap) if ramping else "%d a day" % cap
    return {"week": week_number(con, inbox.key, day), "cap": cap, "sent": sent, "remaining": max(0, cap - sent),
            "why": why, "warming": ramping}


def cap_on(con, inbox: Inbox, day: date) -> int:
    """What this inbox may send on a future day (a brand new inbox follows its ramp)."""
    if not is_send_day(day):
        return 0
    return cap_for(con, inbox, day)


def forecast(con, inboxes: List[Inbox], targets=(50, 100)) -> Dict:
    """Emails a day possible on the next sending day and when each target is reached with these inboxes."""
    today = next_send_day(clock.today())
    # Once every new inbox has finished its ramp (a free Gmail added as new stays at NEW_GMAIL_CAP).
    full = sum(cap_for(con, i, today + timedelta(days=365)) for i in inboxes)
    out: Dict = {"today": sum(cap_on(con, i, today) for i in inboxes), "reach": {}, "full": full}
    per = max([i.daily_limit for i in inboxes] or [config.DEFAULT_DAILY_LIMIT])
    for target in targets:
        if full < target:
            more = -(-(target - full) // per)
            out["reach"][target] = "needs %d more inbox%s" % (more, "" if more == 1 else "es")
            continue
        day = today
        for _ in range(200):
            if sum(cap_on(con, i, day) for i in inboxes) >= target:
                out["reach"][target] = day
                break
            day += timedelta(days=1)
    return out


def spread_times(n: int, start: datetime, end: datetime, rng=random) -> List[datetime]:
    """n send times between start and end, spread out, with more in the busy email hours."""
    if n <= 0:
        return []
    minutes = int((end - start).total_seconds() // 60)
    if minutes <= n * 2:  # a full day: evenly spaced, at least MIN_GAP_SECONDS apart
        step = max(MIN_GAP_SECONDS, minutes * 60 / n)
        return [start + timedelta(seconds=step * i) for i in range(n)]
    weights, total = [], 0.0
    for m in range(minutes):
        total += HOUR_WEIGHTS.get((start + timedelta(minutes=m)).hour, 0.5)
        weights.append(total)
    times = []
    for i in range(n):
        u = (i + rng.uniform(0.2, 0.8)) / n * total
        idx = bisect.bisect_left(weights, u)
        times.append(start + timedelta(minutes=idx, seconds=rng.uniform(0, 59)))
    return times


def send_weekends() -> bool:
    return config._yes(os.environ.get("SEND_WEEKENDS"), True)


def is_send_day(day: date) -> bool:
    return day.weekday() < 5 or send_weekends()


def next_send_day(day: date) -> date:
    """The same day if emails go out on it, else the next day they do."""
    while not is_send_day(day):
        day += timedelta(days=1)
    return day


def hours_text() -> str:
    """8:00 to 23:00 every day"""
    days = "every day" if send_weekends() else "Monday to Friday"
    return "%d:%02d to %d:%02d %s" % (WINDOWS[0][0] + WINDOWS[0][1] + (days,))


def windows(day: date) -> List[Tuple[datetime, datetime]]:
    return [(clock.at(day, *a), clock.at(day, *b)) for a, b in WINDOWS]


def current_window_end(now: datetime) -> Optional[datetime]:
    if not is_send_day(now.date()):
        return None
    for start, end in windows(now.date()):
        if start <= now < end:
            return end
    return None


def next_window_start(now: datetime) -> Optional[datetime]:
    """The next window start later today, or None when today's windows are over."""
    if not is_send_day(now.date()):
        return None
    for start, _ in windows(now.date()):
        if now < start:
            return start
    return None


def due_follow_ups(con, inbox_key: str, day: date) -> List:
    return con.execute(
        "SELECT * FROM leads WHERE status='active' AND inbox=? AND next_step>=1 AND next_due<=? "
        "ORDER BY next_due, first_sent_at",
        (inbox_key, day.isoformat()),
    ).fetchall()


def new_leads(con, limit: int, campaign: Optional[str] = None) -> List:
    if limit <= 0:
        return []
    by = " AND COALESCE(campaign, 'website')=?" if campaign else ""
    return con.execute(
        "SELECT * FROM leads WHERE status='queued' AND segment IN ('A', 'B', 'C', 'N', 'G', 'R', 'K') AND COALESCE(mx_status, '')!='none'" + by +
        " ORDER BY CASE segment WHEN 'A' THEN 0 WHEN 'R' THEN 1 WHEN 'N' THEN 1 WHEN 'B' THEN 2 WHEN 'G' THEN 3 ELSE 4 END, imported_at, id LIMIT ?",
        ((campaign,) if campaign else ()) + (limit,),
    ).fetchall()


TWIN_GAP_DAYS = 2   # a business in two campaigns never gets both first emails within 2 days


def _recently_emailed(con, day: date) -> set:
    since = (day - timedelta(days=TWIN_GAP_DAYS)).isoformat()
    return {r[0] for r in con.execute("SELECT DISTINCT to_email FROM messages WHERE kind='campaign' AND sent_date>? "
                                      "AND status IN ('sent', 'bounced')", (since,))}


def plan(con, settings: Settings, day: date, inboxes: Optional[List[Inbox]] = None, limit: Optional[int] = None,
         preview: bool = False) -> Dict:
    """What each inbox would send on `day`: follow ups first, then new leads shared across inboxes."""
    inboxes = inboxes if inboxes is not None else settings.inboxes
    entries = suppression.load()
    out: Dict[str, Dict] = {}
    for inbox in inboxes:
        lim = limits(con, inbox, day)
        follow = [l for l in due_follow_ups(con, inbox.key, day) if not suppression.is_suppressed(l["email"], entries)]
        take = follow[: lim["remaining"]]
        out[inbox.key] = {"inbox": inbox, "limits": lim, "items": [(l, l["next_step"]) for l in take],
                          "follow_ups_due": len(follow), "new": 0}
    room = {k: v["limits"]["remaining"] - len(v["items"]) for k, v in out.items()}
    total_room = sum(max(0, r) for r in room.values())
    if limit is not None:
        used = sum(len(v["items"]) for v in out.values())
        total_room = max(0, min(total_room, limit - used))
    # New leads for each campaign an inbox with room sends, so one campaign's queue never crowds out another's.
    wanted = sorted({c for k, v in out.items() if room[k] > 0 for c in v["inbox"].campaigns})
    pool = [l for c in wanted for l in new_leads(con, total_room * 3 + 30, c)]
    pool.sort(key=lambda l: ({"A": 0, "R": 1, "N": 1, "B": 2, "G": 3}.get(l["segment"], 4), l["imported_at"] or "", l["id"]))
    candidates = [l for l in pool if not suppression.is_suppressed(l["email"], entries)]
    busy = _recently_emailed(con, day)   # a business that just heard from one campaign waits before the other
    busy.update(l["email"] for v in out.values() for l, _ in v["items"])
    approved = set(config.CAMPAIGNS) if preview else {c for c in config.CAMPAIGNS if campaign_approved(con, c)}
    order = list(room)
    placed = 0
    for lead in candidates:
        if placed >= total_room:
            break
        campaign = lead_campaign(lead)
        if campaign not in approved:
            continue  # this campaign's emails haven't been approved yet
        if lead["email"] in busy:
            continue  # it heard from the other campaign in the last 2 days (or does today): it waits
        if lead["inbox"] and lead["inbox"] not in out:
            continue  # another inbox is sending it right now
        fits = [k for k in order if room[k] > 0 and campaign in out[k]["inbox"].campaigns
                and (not lead["inbox"] or lead["inbox"] == k)]
        if not fits:
            continue  # no inbox with room sends this campaign
        key = max(fits, key=lambda k: room[k])
        out[key]["items"].append((lead, 0))
        busy.add(lead["email"])
        out[key]["new"] += 1
        room[key] -= 1
        placed += 1
        order.append(order.pop(order.index(key)))  # rotate so ties take turns
    if limit is not None:  # trim follow ups too if a small --limit was asked for
        left = limit
        for v in out.values():
            v["items"] = v["items"][: max(0, left)]
            left -= len(v["items"])
    return out


def fast_today(con, inbox_key: Optional[str] = None) -> bool:
    """True after you pressed "Send the rest now" today (every inbox), or Send now on this inbox: the rest of today's
    emails go about one a minute."""
    today = clock.today().isoformat()
    return db.get_state(con, "fast") == today or bool(inbox_key and db.get_state(con, "fast:" + inbox_key) == today)


def set_fast(con, inbox_key: Optional[str] = None) -> None:
    db.set_state(con, "fast:" + inbox_key if inbox_key else "fast", clock.today().isoformat())
    db.log_event(con, "fast", "send the rest of today's emails about one a minute")


def lead_campaign(lead) -> str:
    keys = lead.keys() if hasattr(lead, "keys") else []
    value = lead["campaign"] if "campaign" in keys else None
    return value or ("ads" if lead["segment"] in ("N", "G", "R") else "booking" if lead["segment"] == "K" else "website")


def campaign_approved(con, campaign: str) -> bool:
    """Website: the test email you approved in setup. Meta ads and Elheen: the Approve button on the dashboard."""
    return bool(db.get_state(con, "approved" if campaign == "website" else "approved:" + campaign))


def next_due_after(step_sent: int, first_sent: date, today: date) -> Optional[str]:
    """Due date of the next email after sending `step_sent` today, or None after the last follow up.

    Each follow up is planned from the first email (day 3, 7, 14, 30, 60, 90). If one went out late (a busy day,
    the Mac was off) the next keeps at least half its usual gap, so two never land close together."""
    step = step_sent + 1
    if step not in FOLLOW_UP_DAYS:
        return None
    if step_sent == 0:
        return (today + timedelta(days=FOLLOW_UP_DAYS[1])).isoformat()
    usual_gap = FOLLOW_UP_DAYS[step] - FOLLOW_UP_DAYS[step_sent]
    return max(first_sent + timedelta(days=FOLLOW_UP_DAYS[step]),
               today + timedelta(days=max(3, usual_gap // 2))).isoformat()


def gap() -> float:
    return random.uniform(*GAP_SECONDS)


def global_gap() -> float:
    return random.uniform(*GLOBAL_GAP_SECONDS)


def choose_variant(con, segment: str) -> str:
    """Keeps versions A and B at 50/50 within each segment."""
    rows = dict(
        con.execute(
            "SELECT variant, COUNT(*) FROM messages WHERE kind='campaign' AND step=0 AND segment=? "
            "AND status IN ('sent', 'bounced') GROUP BY variant",
            (segment,),
        ).fetchall()
    )
    a, b = rows.get("A", 0), rows.get("B", 0)
    if a == b:
        return random.choice("AB")
    return "A" if a < b else "B"
