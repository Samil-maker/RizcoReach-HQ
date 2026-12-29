# RizcoReach HQ

RizcoReach is Samil's Dubai agency (websites and Meta ads). Elheen (elheen.com) is the side business, a booking
system, run as the "booking" campaign. `lead-hunter/` is the Chrome extension that finds leads, `cold-email/` the
Python cold email system that runs on Samil's Mac, `auto-sender/` a separate Chrome extension that finds businesses
that are active on Instagram, and only those, and messages them on WhatsApp by itself, and `insta-sender/` the same
thing on Instagram (three messages, or all in one where Instagram allows one, only from the accounts listed in its
Settings, never the main RizcoReach account).

## Everything follows Alex Hormozi's principles

Every business system (acquisition, outreach, sales, service delivery) is built on Alex Hormozi's principles.
Any new or changed email, follow up, script, reply draft or offer must use them:

- **A first line about them.** Something true and specific about their business (just opened, no website, running
  ads, what's wrong with their site). Never invent it: no data means a general opener.
- **Name the pain.** What it costs them today (people who can't find them call someone else, ad leads that are
  junk, bookings that slip through WhatsApp).
- **The value equation.** The dream outcome, made likely, fast, with little effort on their side.
- **Take the risk away.** Website: nothing upfront, you only pay once you're happy. Meta ads: no setup fee, one flat
  monthly rate, full refund if no qualified lead in 14 days. Elheen: no guarantee until Samil sets one. Never make
  up a guarantee or a number.
- **One easy next step.** RizcoReach: book a call (rizcoreach.ae/book, our own booking page) first, the form second (Meta ads: in the PS, after
  "Want me to send you a quick explanation?"). Elheen: elheen.com, never the
  RizcoReach booking page.
- **Follow ups from a different angle each time** (risk, proof, pain, a yes or not yet, the whole offer, a close),
  never "just following up" twice.
- **Nothing free.** No free previews, audits or trials.
- **Volume.** More leads, more inboxes, more sends, within each inbox's safe limit.

## House style for cold email (`cold-email/outreach/templates.py`, checked by `lint`)

Plain text, under 80 words (Meta ads first email: 100, your script with the PS not counted; your own links
don't count), no dashes or semicolons, ends with a question, the only
links are `MEETING_LINK`, `FORM_LINK` and `ELHEEN_LINK`. Elheen emails never mention RizcoReach or websites.

## Standing rules

- No Instagram scraping.
- Automated WhatsApp messages only in `auto-sender/`: Samil asked for them in December 2026, knowing they break
  WhatsApp's terms and can cost the number. It keeps its daily limit (100 businesses at most), messages UAE mobiles only
  (never 04, 06, 800 or another office number), sends each business its three messages once and nothing after them
  (Samil answers the replies), and has nothing to hide itself from WhatsApp. Everywhere else they are sent by hand.
- A checkpoint, captcha, login wall or "temporarily blocked" page pauses that source and alerts Samil. Never get
  past it.
- Don't fake data. Keep API keys and personal email addresses out of commits, logs, backups and outside services.
- Don't run tasks in the background, and don't use subagents: keep usage low.
- No force pushes: a fresh branch per change, squash merged.
- Tests: `cd cold-email && python3 -m pytest -q` (also on Python 3.9, the Mac's version), `npm test`,
  `node lead-hunter/test/e2e.mjs` for Lead Hunter, `node auto-sender/test/e2e.mjs` for Auto Sender and
  `node insta-sender/test/e2e.mjs` for Insta Sender.
