# Soba in your browser 🍜

Your Soba sheet as a web page. On a phone it looks like the iPhone app. On a computer you see the menu, the list and the open one side by side. It opens your own Google Sheet, and there is no server of ours in between.

## Three doors 🚪

- 👀 **Just look around:** made-up words. No sign-in, and nothing is saved.
- 🌱 **Start new:** Soba makes a fresh sheet in your own Google Drive. Then it shows you how to invite your first AI.
- 🍜 **Open my Soba:** sign in with Google, then pick your sheet.

Is Google not set up yet? Then the page shows “Just look around” and “Start by hand”, which leads to the blank sheet. So nobody meets a shut door.

## Try it at home 🥢

You need [Node](https://nodejs.org) 22 or newer. Nothing else gets installed. In a terminal, go into this folder first (`cd web`).

```bash
node dev/server.mjs
```

- <http://localhost:4180> is Soba with made-up words.
- <http://localhost:4180/dev/pretend.html> has a pretend Google sign-in. Tap 🧪 and make trouble: no net, “slow down”, a sheet that isn’t shared any more, or a friend who writes at the same time.

It only answers your own computer. Close it with Control + C.

## Check it ✅

```bash
npm test
```

It takes about a minute. The page checks tap and type in a real Chrome, so they need Chrome on your computer. They use their own empty Chrome, never yours.

## Turn on Google 🔑

This is only for the person who puts the page online. Everyone else just taps a door.

Did you copy Soba to your own address? Then you need your own client ID, because ours only works on our page. Without it your page is fine, too: it shows the made-up words, and no doors to Google.

1. Go to [Google Cloud](https://console.cloud.google.com) and make a new project.
2. Turn on three things: **Google Sheets API**, **Google Picker API** and **Google Drive API**. (Soba asks Drive only one thing: “Which account is this?”)
3. Fill in the page that people see when they sign in. Who can use it? “External”. Add only one kind of access: `.../auth/drive.file`. It’s the light one: Soba can open only the sheet you pick or start with it.
4. Make a **client ID** for a “Web application”. Under “Authorized JavaScript origins”, write the address of your page, like `https://soba.example`. To try it at home, also add `http://localhost` and `http://localhost:4180`.
5. Try it on your own computer first: copy `config.js` to `config.local.js`, write the client ID in the copy, and start `node dev/server.mjs --google`. The copy stays on your computer.
6. Ready to go online? Write the client ID for your real address in `config.js`. It isn’t a password. Everyone who opens the page can see it, and that’s okay: it only works on your address.
   - Do you use our “Put Soba online” job on GitHub? Then leave `config.js` as it is. Open your repo’s Settings → Secrets and variables → Actions → Variables, and make `GOOGLE_CLIENT_ID`, and `GOOGLE_TRIAL` with the word `yes`. The job writes them into the page. So nobody who copies your files gets them by accident.
7. Try it on the real page before everybody else. With `trial: true` (or `GOOGLE_TRIAL` = `yes`) the doors to Google show only at your address with `#try` at the end, like `https://soba.example/#try`. Everyone else still sees the page without them. In Google’s settings it says “Testing”, so only the people on your list can sign in.
8. All good? Open it for everyone: change “Testing” to “In production”, and take the trial away.

## Put it online 🌍

Any place for plain files works. Copy everything except `dev`, `tests` and `config.local.js`. It needs an `https://` address. Don’t send the header `Cross-Origin-Opener-Policy: same-origin`, or Google’s sign-in window can’t talk to the page.

In our own repo the job “Put Soba online” does it: a change in `web` is merged into `main`, all tests run, and the new page goes online. Is one test red? Then the old page stays. So merging means “live”.

Google also asks for a page with your privacy words. Ours is `privacy.html`. Read it, and change what’s different for you, like the link for questions.

## What stays private 🤫

- Your sheet goes straight from Google to your browser. Nobody else is in between, and there are no ads and no counters.
- Google’s key stays in the open page only. Close the page, and it’s gone. It ends after about one hour anyway.
- Your browser keeps a few small things: which sheet you opened last, a mark for the sign-in, when it first saw a card, words you typed but didn’t send yet, and notes with words that may not be saved. Words and notes are kept with a code for your account and the ID of your sheet. They aren’t encrypted. It never keeps a copy of your sheet.
- “Sign out” closes your sheet in every tab of this browser, and clears all of it. Only what other accounts didn’t send yet waits here for them. [Your privacy](privacy.html) says more.
- Want to end Soba’s access for good? Open your Google Account, look for the apps with access to it, and remove Soba there. That can sign you out of Soba on your iPhone too.

## Good to know 💡

- It looks for news every 30 seconds while the page is open. When Google says “slow down”, it waits longer each time, up to about 10 minutes.
- Two people write at the same moment? Soba looks before it writes and looks again after. When something changed, it stops, tells you, and gives you your words back. Google Sheets has no real lock, so a tiny gap stays.
- Each time your AIs make your Book, they move the old rows of Hall and Bin to the Freezer, a hidden tab in your sheet. Soba itself never moves or deletes old rows. More than 1,000 rows in Hall or Bin? Then a quiet line there offers to make your Book.
- You always see who wrote it. Your own words sit in a green box. A helper’s words have a face and a name, read from the last line, like “— Mochi”. No name there? Then it says “Your team”. A name is only a label, not a proof, so it never allows anything.
- Home is for what needs you. “With the team” below it means: you wrote something, and your AIs still have to deal with it. So it has a clock, never a check mark.
- Has nothing changed on something under “With the team” for more than a day? Then it says for how long, and its page has a “Move to Bin” button. Never for a draft: it may not be sent yet. The sheet has no time for a card, so this browser counts from the moment it first saw these words, up to the last news from the sheet. So it may say too little, but never too much.
- An answer isn’t finished yet? Your AI starts a line with ⏳. Then it waits under “With the team”, too, without an “All done” button.
- Your wishes, like “Call me Captain”, live in the Custom tab, and the good parts of old things live in the Book tab. You can read both here. An older sheet without these tabs opens too.
- “Make my Book” is the small book at the top of Bin. It only writes one wish in Out. Your AIs do the work, and nothing gets deleted.
- An answer button never says things like “send” or “delete”. Only a draft has “Send it”: it needs a name, and you have five seconds to undo. On a computer you can look at another tab, and the five seconds go on. On a phone, leaving Soba saves right away, because the page may never wake up again. A small line under “Send it” says so before you tap. Signing out stops a tap you could still undo, in every tab, and a note without your words tells you. Typing “send” in a draft’s box does the same. No word list is perfect, so your AIs have a rule too: a tap is never a yes for a big step.
- On a computer, Enter sends and Shift + Enter makes a new line. On a phone, Enter always makes a new line.
- Soba speaks English, Korean and Japanese. It takes the one your browser asks for. Want another one? Tap the small globe at the bottom of More. On a computer it’s at the bottom left. It changes right away, and this browser remembers it. Your sheet and your messages stay as they are. An AI wrote the Korean and Japanese words. Does one sound odd? Please [tell us](https://github.com/fernsugi/soba/issues), one line is enough.
- Your page speaks Korean or Japanese? Then the invitation asks your AI to write to you in that language, too. The invitation itself, [Your privacy](privacy.html) and the words in a fresh sheet are in English for now.
- Words that people and AIs write in the sheet are never translated, and Arabic or Hebrew starts on the right.
- It works in Safari 17.2, Chrome 120 and Firefox 125, or newer.

## What’s where 🗺️

- `js/sheet.js` knows the sheet: which box is what, and how to write in it safely.
- `js/store.js` keeps what you see and saves behind the scenes, in order. Undo lives here.
- `js/google.js` talks to Google. `js/demo.js` is the made-up sheet, `js/story.js` is the small story in “Just look around”, and `js/friends.js` has the made-up helpers in it.
- `js/marks.js` reads Markdown, like `**bold**`, lists and links. It gives back plain pieces, so words from the sheet never become a part of the page. Its `rows` puts the pieces in rows, so a long line in a list can go on under its words. The iPhone app can follow the same examples: `tests/markdown.json`.
- `js/app.js` draws the pages, `js/art.js` draws the bowl and the small pictures, and `style.css` has all colors and sizes.
- `js/words.js` puts every sentence in your language, and `lang/en.json` is the list of all of them. Changed a sentence? Run `node dev/words.mjs`. [Add your language](../docs/add-your-language.md) shows the rest.
- `js/blank.js` and `js/house.js` are the fresh sheet for “Start new”: its look, and the house rules for your AIs. Changed something there? `node dev/blank-file.mjs ../docs/blank-soba.xlsx` makes the same sheet as a file, for people who start by hand.

## Still to check 🔎

- [x] The real Google with a practice sheet: sign in, pick it, ask, answer, send, undo. A sheet we didn’t pick stayed closed.
- [ ] A sheet where you may only look, with the real Google.
- [x] “Start new” with the real Google, on an iPhone.
- [x] Signing in and picking the sheet in one Google window, with the real Google, on a Mac. Google’s other way, a list inside our page, got stuck there: some browsers hide Google’s cookies in it, like Brave and Safari.
- [ ] Coming back after one day.
- [ ] The small globe on a real phone.
- [ ] Safari and Firefox on a computer, and an Android phone, with the real Google.
- [x] What Chrome tells a screen reader: every button has a name, every page has one big title, and the words are easy to read, in light and dark.
- [ ] Listening to it with a real screen reader, like VoiceOver.
- [x] The blank sheet, put into a new Google Sheet with File → Import. Every tab, menu, color and rule arrived, and the Freezer stayed hidden.

Coming next: reading only the newest part of Hall and Bin. Today each look reads all of both.
