# RizcoReach Auto Sender (Chrome extension)

Press **Start** once. By itself, on your Mac, it:

1. **Finds** home improvement businesses in the UAE (interior design, fit out, renovation, pools, gardens and so on)
   on Instagram, with a mobile number, through Google. It never opens Instagram, so your Instagram account has nothing to
   do with it.
2. **Checks** that they posted on Instagram in the last 30 days. No recent post seen: no message.
3. **Messages** each one from your own WhatsApp Web, in three messages: hello, the main one, and the question.

It goes on until your list is finished (or, with finding on, until the day's limit). Replies are yours: it sends nothing
after the three. It has nothing to do with Lead Hunter: its own list, its own settings.

## Install (2 minutes)

1. Unzip `auto-sender-2.2.0.zip` somewhere it can stay (or use the `auto-sender` folder of this repo).
2. In Chrome open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and choose the folder. The dashboard opens. Pin the icon to come back to it.
4. Open web.whatsapp.com once and link it with your phone.
5. **Settings > Try it on yourself first**: send yourself a test. If it says **Sent**, press **Start**.

**A newer version:** press Stop, replace the old folder with the new one in the same place and with the same name, then
press the round arrow on Auto Sender in `chrome://extensions`. Your list and settings stay. From another place Chrome
sees it as a new extension with an empty list.

## Good to know

- **Chrome must be open and the Mac on.** It keeps the Mac awake on sending days (the screen can go dark, but don't
  close the lid). If you quit Chrome it goes on where it was when you open it again.
- **There is no closing time.** 100 businesses at 4 to 9 minutes apart take about 11 hours, so start in the morning, or
  press Stop in the evening. Sundays are off (Settings).
- **WhatsApp gets its own window.** Leave it open. If you click or type in it, the sender steps back and goes on later.
- **The risk.** WhatsApp doesn't allow automated messages, and messages to strangers get reported. It can restrict or
  ban the number, and Meta Verified doesn't prevent that. Use a second number, not the one your clients write to. The
  more a day, the higher the risk.
- **UAE rules** cover marketing messages on social apps. Ask a lawyer how they apply to messaging businesses.

## Finding businesses

- **People** shows it live: what it is searching now, when the next search is, today's totals, and what each of the
  last searches brought.
- It comes with over 900 kinds of business and over 120 areas (Settings), and makes 500 searches a day at most (2000 if
  you want). It searches from the top of the lists down: put your own first. Empty a box to get its built-in list back.
- With fewer than 10 people waiting it searches every 20 to 40 seconds, else every one to two minutes. With a day's worth
  waiting it stops searching until there are fewer.
- **Did they post lately?** After a search, each new business gets a check of its own (**Checking**). With Meta's API
  connected that takes no search. Without it, it is one more search for each, out of the same 500.
- **Google will ask if you're a robot now and then**, sooner with more searches a day. It then goes on with Bing. Open
  Google yourself, answer it, and press **Search again**.
- A page has to show it is in one of the trades, or a kind you added. Property ads, restaurants and names with the words
  in **Leave out names with** are left out.

## Who gets a message

- **Only from Instagram.** Every search is for Instagram pages only. Your own lists too: a business without an Instagram
  page is left out. Write it like `Glow Interiors, @glow.ae, 050 123 4567`. Settings can turn that off for your lists.
- **UAE mobiles only (05).** Never 04, 06 or another office line, never 800 numbers, never numbers from abroad.
- **Not on WhatsApp?** It closes WhatsApp's pop up, puts them under **Skipped** and goes on.
- Never anyone you already have a chat with (nothing is typed there), or who was messaged before, even if you removed them.
- A number that is only behind Instagram's **Contact** button can't be seen from outside. Add those under **Add your own
  list**.
- **Only active pages.** What it finds is messaged only after a post from the last 30 days was seen (Settings). There are
  two ways to see one:
  - **Meta's Instagram API**, connected once (the steps are in Settings). This is the exact one: the date of their last
    post, at least 30 posts, and more numbers, from their bios. Meta can end the connection, for example when you change
    your Facebook password: Settings then says so, and Google takes over.
  - **Google**, without it. It looks for their posts of the last 30 days. Google doesn't know every post, so some active
    businesses are missed, and fewer than 30 posts is noticed only when a search shows the number.
- **No recent post seen** is under **Skipped**. If you know they are active, open them there and press **Message them
  anyway**. Your own lists aren't checked for posts: you picked those.

**Taking people off:** the × on a row, or **Remove all** for everyone the filter shows.

## When it stops

| What it says | What to do |
| --- | --- |
| Finished | Everyone on your list has been messaged. Add more, press **Start** |
| WhatsApp shows a warning | Leave the number alone for some days. Starting again right away is how numbers get banned |
| WhatsApp Web is logged out, or open somewhere else | Log in, or press **Use here**, in its window. Press **Start** |
| WhatsApp didn't show the last three messages as sent | Look at the WhatsApp window. Its page may have changed: ask for a fix |
| Google (or Bing) asked if you're a robot | Open it yourself and answer. Press **Search again**. Sending goes on meanwhile |
| Google (or Bing) says it finds nothing, 3 times in a row | It quietly refuses to answer. The other one takes over, and those searches are kept for later |
| It showed a page it can't read | Its page may have changed: send a photo of that line and ask for a fix |

It never tries to get past any of these.

## Messages

The **Messages** tab has the three messages for both offers (Meta ads, Website). Change any of them. They follow the
Hormozi principles in `CLAUDE.md`.

## For developers

| File | What it does |
| --- | --- |
| `lib/lists.js` | The kinds of business, areas and names to leave out it comes with |
| `lib/core.js` | Everything without a browser: numbers, searches, messages, limits, who is next, older versions' data |
| `background.js` | The worker: one turn every half minute, one WhatsApp chat at a time, the searches, Meta's API |
| `content/whatsapp.js` | Looks at the chat, types, presses Send, checks it went. What depends on WhatsApp's page is at the top |
| `content/search.js` | Reads the results pages of its own searches, on Google and Bing |
| `dashboard/`, `fonts/` | People, Messages, Settings, in the website's look |

How a message is never sent twice: right before Send is pressed, the message is saved as in doubt. It counts as sent once
WhatsApp empties the box or shows it. With neither, the chat is opened again: if the message is there the rest follows,
if not the business is left under **To look at**.

```
npm test                          # lib/core.js
node auto-sender/test/e2e.mjs     # real Chromium with stand-ins for WhatsApp, Google, Bing and Meta (test/world.mjs)
```

The stand-ins are built from how those pages are known to look. They can't prove that the real WhatsApp Web works the
same: that is what the test message to yourself is for.
