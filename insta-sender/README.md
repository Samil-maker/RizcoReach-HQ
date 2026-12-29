# RizcoReach Insta Sender (Chrome extension)

Press **Start** once. By itself, on your Mac, it:

1. **Finds** home improvement businesses in the UAE that are on Instagram (interior design, fit out, renovation, pools,
   gardens and so on), through Google.
2. **Checks** that their page is active: at least 30 posts, and one in the last 30 days.
3. **Messages** each one on Instagram with three separate messages, from one of the accounts you listed. Never from
   another account.

It is Auto Sender for Instagram: the same screens and searches, with its own list and settings. Replies are yours.

## Install, for each account (5 minutes)

Every account gets its own Chrome profile, which is a Chrome window of its own. They all send at the same time: two
accounts are twice as fast as one.

1. Unzip `insta-sender-1.1.0.zip` somewhere it can stay. All profiles use the same folder.
2. In Chrome press your picture (top right) and **Add** a profile. In that profile log in to one of the accounts on
   instagram.com.
3. Still in that profile open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose the
   folder. The dashboard opens.
4. **Settings > Your accounts**: write all the accounts you send from, one a line. **Paste the same list in every
   profile.** Don't put your main account on it. Press **Save settings**.
5. **Send a test** to a friend or another account of yours. If it says **Sent**, press **Start**.

**A newer version:** press Stop in every profile, replace the folder with the new one in the same place and with the same
name, then press the round arrow on Insta Sender in `chrome://extensions` in every profile.

## Your accounts

- **Only accounts on the list send.** It looks who is logged in before every message. Your main account, or no account it
  can see: it stops, and nothing is sent.
- **Nobody hears from two of you.** With the same list in every profile, each account takes its own part of the
  businesses. If you add an account later, press **Download list** in the old profiles and give those lists to the new
  one with **Never message these**.
- **Also using Auto Sender?** Press **Download list** there and paste it here under **Never message these**, now and then:
  the two don't know of each other.
- **Your own list goes in one profile only.** Only the businesses it finds are shared out. A list you paste is messaged by
  the account you paste it in.
- **Keep the Instagram windows next to each other**, not on top of each other: Chrome slows down a window it can't show.
- **50 businesses a day for each account**, 8 to 16 minutes apart: about 10 hours. 50 is the most it does.

## The risk

- Instagram doesn't allow automated messages, and messages to strangers get reported. It can limit or close an account,
  and accounts of the same person can be linked. There is nothing here to hide from Instagram that it is automated.
- It names no daily limit. Guides put it at 10 to 20 for a new account and 30 to 50 for an older one, so set
  **Businesses a day** lower on a new account and raise it slowly.
- A warning means rest: leave that account alone for some days. Going on with it, or taking its number of messages over
  to another account, is how all of them get closed.
- UAE rules cover marketing messages on social apps. Ask a lawyer how they apply to messaging businesses.

## Who gets a message

- Pages that show they are in one of the trades (or a kind you added) and in the UAE. Property ads, restaurants, private
  people and names with the words in **Leave out names with** are left out.
- Never anyone you already have a chat with, and never anyone twice, even if you removed them.
- **Three messages each**, a few seconds apart: hello, the main one, and the question. Nothing after that.
- **Instagram may allow only one** to a stranger until they accept. When a chat says so before the first message, all three
  go in that one. When it turns out after the first, that business is left under **To look at** as **Only the first went**,
  and from then on everybody gets all of it in one message. It tells you when that happens. **Settings > Send it as**
  changes it back.
- The first line says what is true about them. When their page says what they do, it says how you came across them:
  "Came across Blue Pools while looking at pool companies in Dubai".
- With Meta's API connected (Settings, optional) pages that aren't active are left out before they are even added.

## Results

Open someone under **People** and press **They replied** or **Call booked**. The counts at the top show the rate, and
**Messages** shows it for each offer, so you see which one works.

## When it stops

| What it says | What to do |
| --- | --- |
| Logged in as an account that isn't on your list | Switch accounts in the Instagram window. Press **Start** |
| It can't see which account is logged in | Look at the Instagram window. If you are logged in there, its page may have changed: ask for a fix |
| Instagram shows a warning, or wants to check your account | Sort it out there and leave the account to rest |
| It didn't let the last two messages through | That is often how a limit starts. Leave the account to rest |
| It couldn't open a chat three times in a row | Its page may have changed: ask for a fix |
| Google (or Bing) asked if you're a robot | Open it yourself and answer. Press **Search again**. Sending goes on meanwhile |

It never tries to get past any of these.

## Good to know

- Chrome must be open and the Mac on. It keeps the Mac awake on sending days. Sundays are off (Settings).
- Instagram gets its own window in each profile. Leave it open. If you click or type in it, the sender steps back.
- The profiles search Google separately, from one internet connection, so Google may ask for a captcha sooner.

## For developers

| File | What it does |
| --- | --- |
| `lib/core.js` | Everything without a browser: names, searches, the message, limits, who is next, which account takes whom |
| `background.js` | The worker: one turn every half minute, one chat at a time, the searches, Meta's API |
| `content/instagram.js` | Checks the account and the page, opens the chat, types, presses Send, looks if it went. What depends on Instagram's page is at the top |
| `lib/lists.js`, `content/search.js`, `dashboard/dashboard.css` | The same files as in `auto-sender/`. A test keeps them the same: change both |

How a message is never sent twice: right before Send is pressed, it is saved as in doubt. Without a sign that it went, the
chat is opened again: if the message is there it counts and the rest follows, if not the business is left under **To look
at**. How it never
reaches the wrong person: nothing is typed unless the open chat links to their page or shows their Instagram name.

```
npm test                           # lib/core.js
node insta-sender/test/e2e.mjs     # real Chromium with stand-ins for Instagram, Google, Bing and Meta (test/world.mjs)
```

The stand-ins are built from how those pages are known to look. They can't prove that the real Instagram works the same:
that is what the test message is for.
