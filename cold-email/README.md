# RizcoReach cold email

Books website clients by email. You drop lead lists in a folder. Your Mac checks and segments every lead,
writes a short personal email for each one, sends them slowly on a safe schedule from
samilatrizcoreach@gmail.com, follows up twice, reads the replies, and tells you who is interested with a
drafted answer waiting in Gmail Drafts. **You always send the replies yourself.**

Everything runs on your Mac. Your leads, the database and your password never leave it.

---

## Get it running (once, about 10 minutes)

**1. Open Terminal.** Press Cmd+Space, type `Terminal`, press Enter.

**2. Paste this line and press Enter:**

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/Samil-maker/RizcoReach-HQ/main/cold-email/setup.sh)"
```

If a window asks to install "command line developer tools", click **Install** and wait. The setup carries on by itself.

**3. Answer the questions.** It asks for:

- your WhatsApp number (press Enter to keep the one from rizcoreach.ae)
- your own email address, for one test email
- a **Gmail App Password**: it opens the right Google page and tells you what to click
  (sign in as samilatrizcoreach@gmail.com, turn on 2-Step Verification if asked, name it RizcoReach, copy the 16 letters, paste)
- whether the test email landed in your **Inbox** (not Spam) and reads right
- whether your Mac should wake itself at 7:55 every day (it asks for your Mac password)

That's it. It updates itself once a day (outside sending hours, and only to a version whose tests pass).
Pasting the same line again also updates it right away, without asking the questions again.

## Your dashboard

Everything you do happens on one page: **http://localhost:8321**. Open it with the **RizcoReach Dashboard** icon
on your Desktop (or type `rizco dashboard` in Terminal). It runs on your Mac only. Nobody else can open it.

- **Leads:** drag a CSV or Excel file (a Lead Hunter export works as it is) onto the page. It's checked and queued
  straight away, and you see how many were imported, which segment they went in, and why any were skipped. Press
  **See the emails it will send** to read them.
- **Replies:** everyone waiting for you is at the top with what they wrote and your drafted answer. Press
  **Open Gmail Drafts** to send it (or **Copy reply**, or **WhatsApp**), then **Done, I replied** or **Became a client**.
  Tip: add samilatrizcoreach@gmail.com to the Gmail app on your phone so you see replies the moment they arrive.
- **Campaigns: Website and Meta ads.** When you drop a file in, pick who it's for (Auto sends Lead Hunter's Meta
  ads export to Meta ads and everything else to Website). Meta ads emails stay off until you read them and press
  **Approve Meta ads emails** under Campaigns, and they only go out from an inbox set to send Meta ads.
- **Elheen, the booking system: a third campaign.** It has its own emails (asking how they handle bookings today,
  signed Elheen, never mentioning RizcoReach or websites), its own six follow ups and its own reply drafts. Built on
  the same Hormozi principles: a first line about their business, the pain (bookings that slip through WhatsApp,
  calls and Instagram are customers who book somewhere else), the outcome (every booking in one place, none missed),
  then where to see it: `ELHEEN_LINK` (elheen.com), not a booking link. No guarantee is promised. It only
  goes out from an inbox set to send Elheen emails: **Add an inbox** with elheen.com@gmail.com and choose
  **Elheen emails**. Drop a lead file and pick **Elheen** (a file named with "elheen" or "booking" picks it by itself).
  Elheen emails stay off until you read them and press **Approve Elheen emails** under Campaigns. Once an inbox sends Elheen,
  every website lead you import also goes in the Elheen campaign (`ELHEEN_TOO=no` in `.env` turns that off): each
  business hears from RizcoReach about a website, from your inbox, and from Elheen about bookings, from the Elheen
  inbox, never both within 2 days. Set each inbox's own **a day** number in the Inboxes table (for example 100 and
  100) to split the day between them. Saying no to either stops both. The name in the emails is
  `BOOKING_BRAND` in `.env` (Elheen unless you change it).
- **More emails a day:** make a new Gmail account, then **Add an inbox** on the dashboard, choose what it sends
  and press **Connect with Google**: pick the account, press Allow. No 2-Step Verification, no App Password (new
  Gmail accounts often can't make one). The first time there is a one time setup (below). A brand new account
  starts with 5 cold emails a day on day 1 and rises by itself (12 from day 8, 25 from day 15, then 40), warming up
  every day with your other inboxes. An inbox you already had sends everything queued, up to 500 a day.
- **Each inbox sends on its own.** Every inbox has its own queue, pace and log (`logs/send-inbox2.log`), so one
  never waits for another. **Send now** next to an inbox sends that inbox's emails right away, about one a minute,
  without touching the others. Its **a day** box is its own limit; on a new inbox, typing a number stops the
  step by step ramp (it asks first). **Clear the queue** removes every lead that hasn't been emailed yet; businesses
  already emailed keep their follow ups.
- **Send the rest now (1 a minute):** one click sends all of today's remaining emails about one a minute instead of
  spreading them over the day (still within each inbox's daily limit, 8:00 to 23:00). It goes back to
  normal the next day.
- **Your work, inside the email:** add screenshots of 3 or 4 websites you've built (drag them onto the dashboard or
  press Add pictures). When someone says "send me your work", the reply drafted in Gmail Drafts has those pictures
  right inside the email, so they see your work without clicking a link. Name each file the way you want it
  captioned (`Restaurant website.png`). Big screenshots are made email sized for you, and they stay on your Mac in
  `portfolio/`. Without pictures, replies use your portfolio link instead.
- **Pause or resume** sending, **check replies now**, **start today's sending**, change your **WhatsApp number** or
  **portfolio link**, set your **prices** (website, and the care and SEO plan you mention in replies), and read
  **today's report**, all from the same page.

## Your part

- Drop lead files into the dashboard and answer the people who reply.
- Keep the Mac on, plugged in and awake 8:00 to 23:00 (you can use it as normal). If it sleeps, sending
  pauses, and when it wakes the rest of the day's emails are spread over the time that's left. Whatever doesn't
  fit before 23:00 goes first the next day. Leads you add during the day go out the same day.
- If the dashboard ever says **Sending is paused**, read why, fix it, then press **Resume sending**.

## What happens by itself

| When | What |
|---|---|
| Always | The dashboard at http://localhost:8321 (it starts when you log in) |
| Once a day, when no emails are going out | Updates itself to the latest version, if its tests pass |
| Every hour | New lead files are imported, cleaned and segmented. Replies are checked (All Mail and Spam), sequences stop for anyone who replied, answers are drafted into Gmail Drafts, people who said not now 60 days ago come back to check in, the report is updated, and you get a notification for interested people |
| Every day 8:00 to 23:00 Dubai time | The day's emails go out one at a time, spread over the day (busiest 10 to 12 and 1 to 3, fewer early morning and late evening), inboxes taking turns, follow ups first. The plan is refreshed every 15 minutes, so new leads join the same day |
| Every hour, sending hours | If there's more to send today and the sender isn't running (say you added leads after it finished), it starts it |
| Every hour, 9:00 to 21:00 | Warm up: your inboxes swap a few normal emails, open them, rescue any from Spam, reply, and file them in a "RizcoReach Warmup" folder |
| Every send | SPF and DKIM must pass, the email must pass the style checks, and the inbox's daily limit must have room |
| Fridays | The report adds a weekly review: what's working, what isn't, what to change |

---

## Reference

### Shortcut commands

Type these in any Terminal window (the setup added the `rizco` command).

```bash
rizco report
```
Writes today's report now (it also updates every hour by itself).

| Command | What it does |
|---|---|
| `rizco dashboard` | opens the dashboard (and puts its icon on your Desktop) |
| `rizco add-inbox` | adds another sending inbox with an App Password (Connect with Google is on the dashboard) |
| `rizco leads` | opens the folder where you drop lead files |
| `rizco reports` | opens the folder with the daily reports |
| `rizco status` | limits, queue, pause state at a glance |
| `rizco send --dry-run` | shows exactly what the next send would email, sends nothing |
| `rizco preview` | every segment with 3 sample emails each, plus all six follow ups |
| `rizco replies` | checks replies now instead of waiting for the hour |
| `rizco resume` | starts sending again after an automatic pause |
| `rizco mark their@email.com handled` | you answered them on WhatsApp instead of email |
| `rizco mark their@email.com client` | they became a client (counted in the report) |
| `rizco mark their@email.com interested` | fix a reply that was put in the wrong group (also question, not-now, no) |
| `rizco suppress their@email.com` | never email them again (also `@domain.com` for a whole company) |
| `rizco mark their@email.com requeue "It's quite hard to use on a phone"` | email a skipped lead, with a line you checked yourself |
| `rizco update` | gets the latest version now (it also does this by itself daily). Inboxes that are sending start again on it, so the leads still queued get the new wording |
| `rizco restart-sending` | starts the sends that are running again on the version on disk (between two emails) |
| `rizco setup --again` | the setup questions again |
| `rizco help` | everything else |

(In a Terminal window that was already open during setup, type the full path instead: `~/RizcoReach-Outreach/cold-email/rizco report`.)

### How leads are segmented

- **A, new business:** the source or notes say grand opening, soft opening, just opened, new branch and so on.
- **B, no website:** no website, or the "website" is only Instagram, Linktree, WhatsApp or Google Maps.
- **C, outdated website:** the homepage was checked and has a real, confirmed problem, and the email names one:
  no mobile layout ("It's quite hard to use on a phone"), no HTTPS, a copyright year 3 or more years old
  ("The site still says 2019 at the bottom"), over 5 seconds to load (measured twice), broken or parked, or no
  way to call or book. Weaker signs of an old site get a general line ("I think a fresh modern version could
  bring you a lot more enquiries"). It never claims anything it didn't see.
- **Skip:** a good modern website, or a site that blocks automated visits (it can't check, so it doesn't guess).

The import also drops duplicates (including two addresses at one company and anyone imported before), drops
anyone in `suppression.csv` or marked Replied, Meeting booked, Won, Not interested or Skip in Lead Hunter, and
checks every email address so it can't bounce (`outreach/emailcheck.py`):

- **Tidies** what scraped lists get wrong: `mailto:`, spaces, brackets, `info [at] shop [dot] com`, web page
  leftovers like `u003e` or `%20`, invisible characters, several addresses in one cell.
- **Fixes typos** that can only mean one thing: `gmial.com`, `gamil.com`, `gmail.co`, `hotmial.com`, `yahooo.com`,
  `outlok.com`, `shop.con`. The dashboard and the import summary list what was fixed.
- **Leaves out** broken formats, placeholders (`name@domain.com`, `test@`), no reply and system addresses, image
  file names (`logo@2x.png`), website platform and app addresses (Wix, Sentry, Facebook, Talabat and the like),
  `info@gmail.com` style addresses (somebody's personal inbox, not the business), and domains with no MX records
  (they can't receive email).
- Leads imported before a check was added are checked again right before their first email.

Each imported file moves to `leads/processed/` with a `.rejected.csv` saying why each skipped row was skipped.

Columns are matched by name (`Company`, `E-mail`, `Mobile`, `Location`, and so on). Useful ones: business_name,
email (both needed), first_name, website, instagram, phone, niche, area, source, notes, segment (forces A, B, C or SKIP).
Lead Hunter's cold email file has the segment column, so its leads go in exactly as Lead Hunter judged them: its
website check is not done twice. What can still leave a lead out: an address on the never-email list, one already
imported, or an email domain that cannot receive email at all (it would only bounce).
There is an empty template in `leads/sample/lead-template.csv`.

### The rules it always follows

- **Up to 500 a day per inbox**, follow ups included: in practice whatever is queued for the day goes out. 500 is
  Gmail's own limit for a personal account (above it Gmail stops the account sending for a day). Lower it under
  Controls on the dashboard if you want (1 to 500). Leads are shared between the inboxes that send their campaign.
- **Brand new inboxes** send from day 1, a few at first, rising by themselves: 5 a day in week 1, 12 in week 2, 25
  in week 3, then up to 40 a day (a new free Gmail stays at 40 at most; more gets new accounts suspended). They warm
  up hardest in their first 14 days, and every inbox keeps a little warm up going (about 4 a day) once there are two.
- **Each inbox looks after itself.** 3 bounces in a day, a reply that mentions spam, or its mail server refusing the
  login or our emails pauses only that inbox (the dashboard shows why, with a Resume button). The others carry on.
- **Website and Meta ads emails end with two next steps:** book a call (`MEETING_LINK`, your Calendly) first, or
  fill in the form (`FORM_LINK`) and the team reaches out. Elheen emails point to `ELHEEN_LINK` (elheen.com)
  instead. These three are the only links allowed in a cold email, and they don't count towards the 80 words.
- **Two campaigns.** Website: segments A new business, B no website, C outdated website, at the website price
  (749 AED unless you change it), nothing upfront, paid once they're happy with it. Built on Alex Hormozi's cold
  outreach principles: a first line about their business (just opened, no website, or what's wrong with theirs), the
  pain (people who can't find you online call someone else), the outcome (a website that turns searches into
  bookings), the risk taken away (nothing upfront, you only pay once you're happy), SEO and Google Maps as the extra,
  then one easy step: book a call, or the form, and "Which works better?". The 480 AED a month only appears in your
  reply drafts when someone asks. Version A shows the website price, version B describes the same offer without
  numbers. Emails are written as "we" (RizcoReach). Meta ads: N (Lead Hunter
  found no Meta ads, and the email says so), G (not checked, so the email makes no claim), and businesses already
  running ads are skipped. Each inbox sends Website, Meta ads or both.
- **Meta ads emails sell the appointment setters:** most agencies pass on every form fill, your appointment setters
  call or WhatsApp every enquiry first to check they're genuine and interested, and only qualified people reach the
  business. Built on Alex Hormozi's cold outreach principles and your WhatsApp script: a first line about them (what
  the Ad Library showed, and their area), the pain (most agencies pass on every enquiry and many aren't serious),
  what we do about it (our team calls or WhatsApps each one first, so you only speak to real customers), the offer
  with no risk (no setup fee, 850 AED a month, no qualified lead in 14 days means a full refund), then two easy
  steps: book a call, or fill in the form and the team gets in touch, and "Which works better?". `ADS_SETUP_PRICE` (0 = no setup fee), `ADS_MONTHLY_PRICE` (850) and
  `ADS_GUARANTEE_DAYS` (14, 0 = no guarantee) in `.env`. What Lead Hunter found in the Ad Library picks the first line:
  running ads (segment R): "Saw X in Al Quoz is running ads on Facebook and Instagram", none (N): "We checked and
  couldn't see any Facebook or Instagram ads for X…", not checked (G): "Came across X in Al Quoz and had an idea for
  your Facebook and Instagram ads". Version A of the first email states the price, B doesn't.
- **Every day, Dubai time:** spread from 8:00 to 22:45, never two emails from one inbox within a
  minute or two from any inbox within 45 seconds. Set `SEND_WEEKENDS=no` in `.env` for Monday to Friday only. Follow ups first, then new leads (new businesses first, since
  "just opened" goes stale).
- **Sequence:** the first email, then six follow ups on day 3, 7, 14, 30, 60 and 90, every one in the same thread
  and each from a different angle: no risk (nothing upfront), proof (a few websites we've built, just reply yes),
  the pain, a quick yes or not yet, the whole offer again, and a friendly last email that leaves the door open.
  Nothing is ever offered for free. Any real reply, bounce or opt out
  stops that lead. Out of office replies push the next email to the day after they're back. Follow ups go out
  before new leads, so as more people are in the sequence fewer new businesses fit in a day: the dashboard says
  when follow ups fill most of a day, which is the moment to add an inbox.
- **Not now:** someone who replies "not now" or "not yet" comes back on your Reply to these list 60 days later,
  with a check in drafted for you. You send it yourself.
- **Copy:** plain text, no images, no tracking, no links in any cold email except your booking page and form
  (Elheen: elheen.com); your work goes inside the reply when someone says yes, first emails under 80 words, no dashes or semicolons, ends with the opt out line. All wording lives in `outreach/templates.py`.
- **A/B test:** half of each segment gets version A (with the price line), half version B (without). After 100 sends
  each, the report names the winner and suggests the next test.
- **Automatic pause** (until you press **Resume sending** on the dashboard, or `rizco resume`): 3 bounces in one
  day (`BOUNCE_PAUSE_AT` in `.env`), a reply that mentions spam or reporting, or Gmail refusing our mail or login.
  One or two bounces carry on. After you resume, it counts 3 more before pausing again.
- **suppression.csv:** everyone who said no, every hard bounce, anyone you add. Never emailed again.
- **Never:** demo sites called client work, made up clients or numbers, or a reply sent for you.

### About sending from free @gmail.com addresses

Cold email from a free Gmail is a high spam risk: filters trust personal addresses less for this, and a few spam
reports can get the account limited. You chose to send everything that is queued (up to Gmail's 500 a day), which
is far more than most cold email guides advise for a free account (they say 20 to 30). Google's rules for free Gmail also don't allow bulk unsolicited
email or using several accounts to get around sending limits, so the more you send and the more free accounts you
add, the bigger the chance one gets suspended. The automatic pauses are your safety net. Watch the warm up "landed
in Spam" numbers on the dashboard, give each account its own recovery details, and keep things you can't lose
(like your portfolio folder) out of them.

### Connect with Google (one time setup, about 10 minutes)

New Gmail accounts often can't make an App Password, so inboxes sign in with Google instead, the way mail apps do.
For that you make your own free Google Cloud app once; the dashboard shows these steps under Add an inbox:

1. console.cloud.google.com, signed in as your main Gmail: make a project called RizcoReach Mail.
2. Google Auth Platform > Get started: app name RizcoReach Mail, your email, Audience **External**, Create.
3. Data access > Add or remove scopes: paste `https://mail.google.com/` under Manually add scopes, Add to table,
   Update, Save.
4. Audience > **Publish app** (In production). If it stays in Testing, Google signs your inboxes out every 7 days.
5. Clients > Create client > **Desktop app**, name RizcoReach, Create. Paste the client id and secret on the
   dashboard and press Save (they go in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`).

Then each new inbox is one click: Connect with Google, pick the account, Allow. Google shows "Google hasn't verified
this app": it's your own app, press Advanced, then Go to RizcoReach Mail. Its sign in is saved in `.env` as
`INBOXn_REFRESH_TOKEN` (like a password, only on your Mac). If Google ever signs an inbox out (you changed its
password, or removed the app's access), that inbox pauses and says so: press Connect with Google again for it.
An unverified app can be used by up to 100 Google accounts, far more than you need.

The cheap way past this: a separate domain only for outreach (about $10 a year, not rizcoreach.ae, so your main
domain is never at risk) with Zoho Mail Lite inboxes (about $1 an inbox a month; the free Zoho plan has no
SMTP or IMAP), 30 a day each. Add each with `rizco add-inbox`; it prints the exact SPF, DKIM and DMARC records
to add at your domain host.

- **Google Workspace:** App Password the same way (signed in as that account), `INBOX2_PROVIDER=workspace`.
- **Zoho Mail (paid plans only, the free plan has no SMTP or IMAP):** Settings > Mail Accounts > IMAP Access on,
  an App Password from accounts.zoho.com > Security > App Passwords, `INBOX2_PROVIDER=zoho` (or `zoho-eu`,
  `zoho-in` if you sign in at zoho.eu or zoho.in).

### Where things are

Everything lives in `~/RizcoReach-Outreach/cold-email/`:

| Path | What |
|---|---|
| `.env` | settings and App Password (only your user can read it, never uploaded) |
| `leads/inbox/` | the RizcoReach Leads folder on your Desktop points here |
| `reports/` | the RizcoReach Reports folder on your Desktop points here |
| `data/outreach.db` | every lead, email and reply |
| `suppression.csv` | never email these again |
| `logs/` | what the background jobs did |
| `outreach/templates.py` | all email wording |

Your data folders are never uploaded to GitHub. Time Machine backs them up.

### Tests

```bash
cd ~/RizcoReach-Outreach/cold-email && .venv/bin/pip install pytest && .venv/bin/python -m pytest
```

They run full sending days against a fake mail server and a fake clock, and never send a real email.
