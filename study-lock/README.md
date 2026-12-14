# Study Lock

A Safari (and Chrome) extension for studying on YouTube without the distractions.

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

## Install it in Safari on your Mac

You need Xcode (free, from the Mac App Store). This is a one-time setup.

1. Get this folder onto your Mac: pull this branch, or download the `study-lock` zip and unzip it.
2. Open Terminal in the folder that holds `study-lock` and run:

   ```bash
   xcrun safari-web-extension-converter study-lock --macos-only --app-name "Study Lock"
   ```

   Press Enter to accept the suggested settings. Xcode opens with a new "Study Lock" project.
3. In Xcode, click the project at the top of the left sidebar. For **each** target (Study Lock and Study Lock
   Extension), open **Signing & Capabilities** and set **Team** to your Apple ID ("Personal Team"). Add your Apple
   ID under **Add an Account…** if it isn't listed. A free Apple ID is enough.
4. Press **⌘R** (Product → Run). A small Study Lock window opens. You can close it, but keep the app in your
   Applications or wherever Xcode put it: Safari loads the extension from it.
5. In Safari, open **Settings → Extensions** and tick **Study Lock**. Then:
   - set it to allow every website (**Edit Websites… → Other websites: Allow**). Without this, Safari asks site by
     site and the study session can't close other websites.
   - tick **Allow in Private Browsing**, or a private window gets around it.

If Study Lock doesn't appear in Safari's list: **Safari → Settings → Advanced → Show features for web developers**,
then **Develop → Allow Unsigned Extensions**. Safari turns this off every time it quits, so setting the Team in
step 3 is the better fix.

To update after a change: pull, then press ⌘R in Xcode again.

## Chrome

`chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick the `study-lock` folder.

## What it can't do

- It works inside the browser it's installed in. Other browsers and Mac apps aren't covered. To lock those during
  study, use **System Settings → Screen Time** (Downtime with only Safari allowed, or App Limits).
- Anything you install yourself, you can switch off in Safari's settings. Study Lock makes cheating slow and
  deliberate, not impossible.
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
