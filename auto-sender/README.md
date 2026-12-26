# Auto Sender (Chrome extension)

Press **Start** once. By itself, on your Mac, it:

1. **Finds** public Instagram business pages that show a WhatsApp number, through Google. Pages Google saw in the last
   month come first. It never opens Instagram, so your Instagram account has nothing to do with it.
2. **Writes and sends** each one a WhatsApp message from your own WhatsApp Web, at a steady pace.
3. **Follows up** once after 3 days if they don't answer (none, one or two, in Settings).
4. **Answers replies.** Yes, the price, who you are, or a question gets your answer with the booking link. A no stops
   everything for that business. "Not now" and anything unclear is left for you, with a notification.

It has nothing to do with Lead Hunter: its own list, its own settings.

## Install (2 minutes)

1. Unzip `auto-sender-1.0.0.zip` somewhere it can stay (or use the `auto-sender` folder of this repo).
2. In Chrome open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and choose the folder. The dashboard opens. Pin the icon to come back to it.
4. Open web.whatsapp.com once and link it with your phone.
5. **Settings > Try it on yourself first**: send yourself a test. If it says **Sent**, press **Start**.

## Good to know

- **Chrome must be open and the Mac on.** It keeps the Mac awake during sending hours (the screen can go dark, but
  don't close the lid). If you quit Chrome it goes on where it was when you open it again.
- **WhatsApp gets its own window.** Leave it open. It can sit behind your other windows.
- **The risk.** WhatsApp doesn't allow automated messages, and messages to strangers get reported. It can restrict or
  ban the number, and Meta Verified doesn't prevent that. Use a second number, not the one your clients write to.
  Start at 20 a day or fewer. The most you can set is 50.
- **UAE rules** cover marketing messages on social apps. Ask a lawyer how they apply to messaging businesses.

## When it stops

| What it says | What to do |
| --- | --- |
| WhatsApp shows a warning | Leave the number alone for some days. Starting again right away is how numbers get banned |
| WhatsApp Web is logged out, or open somewhere else | Log in, or press **Use here**, in its window. Press **Start** |
| WhatsApp didn't confirm a message | Look at that chat. It is never sent twice. Press **Start** |
| Finding is paused (Google asked if you're a robot) | Open Google yourself. Press **Search again**. Sending goes on meanwhile |

It never tries to get past any of these.

## Who gets a message

- Only businesses with a UAE number that shows on Google. A number that is only behind Instagram's **Contact** button
  can't be seen from outside, so those are missed. Add them yourself under **Add your own list**.
- Never anyone you already have a chat with, who was messaged before (even if you deleted them), or who said no.
- Names with the words in **Leave out names with** are skipped (spa, massage, marketing agency and so on).
- **Only active pages (optional).** Connect Meta's official Instagram API in Settings: then only businesses that posted
  in the last 30 days are messaged, more numbers are found in their bios, and it knows who has no website.

## Messages

The **Messages** tab has every message for both offers (Meta ads, Website). Change any of them. They follow the
Hormozi principles in `CLAUDE.md`, and the prices are the ones the cold email system uses: change both if they change.

## For developers

| File | What it does |
| --- | --- |
| `lib/core.js` | Everything without a browser: numbers, searches, messages, reading a reply, limits, who is next |
| `background.js` | The worker: one turn every half minute, one WhatsApp job at a time, the searches, Meta's API |
| `content/whatsapp.js` | Presses Send, checks it went, reads replies. What depends on WhatsApp's page is in `PAGE` at the top |
| `content/google.js` | Reads the results page of its own searches |
| `dashboard/` | People, Messages, Settings |

A message is marked as going out right before Send is pressed. Whatever fails after that, it is not sent again.

```
npm test                          # lib/core.js
node auto-sender/test/e2e.mjs     # real Chromium with stand-ins for WhatsApp, Google and Meta (test/world.mjs)
```

The stand-ins are built from how those pages are known to look. They can't prove that the real WhatsApp Web works the
same: that is what the test message to yourself is for.
