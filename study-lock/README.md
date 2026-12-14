# Study Lock

A Chrome extension for studying on YouTube without the distractions. It can also be packaged for Safari later.

- **YouTube shows only your study channels, all the time.** Videos, playlists and channel pages from Rajat Arora
  (@rajataroraofficial) and PW Commerce Wallah Class 12 (@pwcommercewallahclass12) open. Every other video,
  channel, Shorts, the home feed, subscriptions and trending are closed. Recommendations, comments and end screen
  suggestions are hidden. Live chat and playlists stay.
- **The YouTube home page becomes your study home**: your channels, with links to their videos, playlists and live
  classes, and a search box that searches inside each channel. YouTube's own search is closed, because it mixes in
  every channel.
- **Study sessions.** Click the Study Lock button in the toolbar and pick 25 min, 45 min, 1 hr, 90 min, 2 hr or a
  custom time. Until the timer ends, every website except your study channels is closed: Google Docs, Notion,
  ChatGPT, everything. There is no stop button, and the channel list is locked until the session ends.

Change the channels on the settings page (the **Edit** link in the popup). Paste a channel's address, like
`youtube.com/@rajataroraofficial`.

## Install it in Chrome on your Mac

1. Unzip `study-lock.zip` and put the `study-lock` folder somewhere it can stay, like Documents. Chrome loads the
   extension from that folder, so moving or deleting it removes Study Lock.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `study-lock` folder.
4. Click the puzzle piece in Chrome's toolbar and pin **Study Lock**, so its button is always there.
5. On the Study Lock card, click **Details** and turn on **Allow in Incognito**. Without it, an Incognito window gets
   around a study session. The popup reminds you until it's on.
6. Reload any YouTube tabs that were open before.

To update after a change: replace the folder, then click the reload arrow on the Study Lock card in
`chrome://extensions`.

## Safari (later)

Safari needs the extension packaged as a Mac app with Xcode:
`xcrun safari-web-extension-converter study-lock --macos-only --app-name "Study Lock"`, set the Team to your Apple
ID in Signing & Capabilities for both targets, press ⌘R, then tick Study Lock in Safari → Settings → Extensions,
allow it on every website and in Private Browsing.

## What it can't do

- It works in Chrome only. Safari, other browsers and Mac apps aren't covered. To lock those during study, use
  **System Settings → Screen Time** (Downtime with only Chrome allowed, or App Limits).
- Anything you install yourself, you can switch off at `chrome://extensions`. Study Lock makes cheating slow and
  deliberate, not impossible.
- Chrome's own pages (new tab, settings) and PDF files opened in Chrome aren't covered.
- Sign in to YouTube before a session: Google's sign-in page is closed during one.
- YouTube changes its page layout from time to time. The channel check uses YouTube's oEmbed service, which rarely
  changes, but the hidden recommendations and comments may need a small update to `youtube.css` when the layout
  changes.

## How it works

| File | Job |
| --- | --- |
| `shared.js` | The rules: which pages are which, channel matching, sessions, storage |
| `youtube.js` + `youtube.css` | On YouTube: checks who made each video or playlist (oEmbed, then the page's own channel link), pauses anything that isn't allowed, hides distractions |
| `guard.js` | On every other website: covers the page during a study session |
| `screen.js` | The full page screens (study home, search, closed pages, session countdown) |
| `popup.*`, `options.*`, `ui.css` | Toolbar popup and settings page |

Tests: `node --test study-lock/test/*.test.mjs` (rules) and `node study-lock/test/e2e.mjs` (real Chromium against a
fake YouTube and a fake website on this machine; add `--shots <dir>` for screenshots).
