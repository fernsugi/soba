# Soba for iPhone 🍜

Your Soba sheet as a small app. One thing at a time: read it, tap, done.

It’s not in the App Store. Today it’s only for people who can build an app on a Mac. New to Soba? Start with [the sheet](../README.md). You don’t need the app.

## Take a look first, no sign-in 👀

You need a Mac with Xcode (we used 26.3) and XcodeGen (`brew install xcodegen`). The app needs iOS 18 or newer.

1. Copy `Config.example.xcconfig` and name the copy `Config.xcconfig`.
2. In this folder, run `xcodegen generate`.
3. Open `Soba.xcodeproj`, pick an iPhone simulator, and press Run.
4. Tap “Try it with made-up data”. Then write a wish, like “Dinner with eggs?”, or tap an answer: made-up helpers bring something back in a few seconds.

## Use it with your own Soba 🥢

1. In [Google Cloud](https://console.cloud.google.com), make a project. Turn on three things: the **Google Sheets API**, the **Google Picker API** and the **Google Drive API** (for your photos and files). Did you put the browser version online yourself? Then use the same project.
2. Set up the page that people see when they sign in. Add only one kind of access: `.../auth/drive.file`. It’s the light one. Leave the page in “Testing”, and add your own Google account as a test user.
3. Make a **client ID**. Type: iOS. Bundle ID: the same name as `APP_ID` in `Config.xcconfig`.
4. Fill in `Config.xcconfig`: the app’s name, the client ID, and your Apple team. Each one has a line there that explains it. Your sheet can stay empty.
5. Run `xcodegen generate` again, and run the app on your iPhone. Sign in, and pick your sheet in Google’s window. Done! 🎉

While it’s in “Testing”, Google asks you to sign in again every 7 days. Is your Soba an Excel file? Open it in Google Sheets first, and choose “Save as Google Sheets”.

## What the app can see 🤫

- It asks Google only for **the sheet you pick**, like the browser version. Everything else in your Drive stays closed. Your iPhone remembers which sheet it was, and “Sign out” forgets it.
- Did you sign in with an older version? That one asked for all your sheets, and it goes on until you sign out. Sign out and in again, and the app asks only for the light kind of access. Google’s own page about your account may still list the bigger one, until you remove Soba there. Then you sign in again everywhere, also in the browser, and maybe pick your sheet once more.
- **Photos and files you add** go straight from your iPhone to your own Google Drive, in the folder “Soba files”. A big one is on its way the moment you pick it, but it becomes a file there only after you tap Send. Only its name and its link go in your sheet. To show you a photo again later, the app gets it from your Drive, and it keeps no copy in its files. Soba never changes who can open it: Google Drive decides that. And Soba never asks for all your photos. It only gets the ones you pick.
- It talks only to Google. No ads, no tracking, no server of ours.
- Your sign-in stays in your iPhone’s Keychain. “Sign out” forgets it on this phone.
- The app keeps no copy of your sheet in its files. Only your own words that may not be saved yet wait on your phone, until you’ve seen the note about them. That note can have the names and links of photos and files you tried to send, but never the files themselves. It also remembers a short code for each card, and when it first saw it. So it rings only once, and the newest cards come first. Nobody can read your words from such a code, and “Sign out” clears them.
- A note on your phone says only a number, like “2 things for you”. It never shows words from your sheet.

## Good to know 💡

- Home is for what needs you. “With the team” below it means: you wrote something, and your AIs still have to deal with it. The newest change comes first there.
- Send and Move to Bin wait 5 seconds, so you can Undo. Leaving the app saves right away. Signing out stops it: nothing goes out, and the card is back next time.
- Did Google end the sign-in by itself? The next person could be someone else, so nothing unsaved stays on the phone. The start page says that something is missing, but not what.
- Two people on one iPhone? Every sign-in is its own visit, and nothing goes along to the next person. We tested that with two made-up people, not yet with two real Google accounts.
- “Send it” only writes “send” in the sheet. Your AI does the sending, and it may ask again in its own chat. Typing “send” in a draft’s box does the same: it needs a name, and you can Undo.
- Google Sheets has no real lock. The app looks at a box right before and right after it writes. Two people in the same box in the same second can still clash. After your reply it looks for two more minutes: if someone wrote over your words, you get them back in a note.
- Each look reads all of Hall and Bin today, so a sheet with many thousands of rows gets slow. Reading only the newest part comes next.
- Notes can be late, sometimes by hours: the iPhone decides when Soba may look. They stop when you swipe Soba away in the list of open apps.
- Want answers with one tap? Your AIs end a question with a line like “Pick one: yes / no / later”. Two to four short choices become buttons, but never words like “send” or “delete”. Is one of those in the line? Then the others stay buttons if there are at least two, and you still see the whole line.

- Old rows of Hall and Bin can rest in the Freezer, a hidden tab. Your AIs move them there when they make your Book. This app never moves or deletes old rows.

## Words and languages 🌍

- Soba speaks English, Korean and Japanese. It follows the language of your phone. Want another one? Tap the small globe under More. Only Soba's own words change, never your messages.
- All words you see are in `Soba/Localizable.xcstrings`, in English. The English sentence is also the name of each line. In the code they go through `say("…")` or straight into SwiftUI.
- Words of the sheet, like the tab names, “High” or “Pick one:”, never go in there. A test watches that.
- Want to add your language? [This page](../docs/add-your-language.md) shows how. A missing word shows in English. Add your language to `CFBundleLocalizations` in `project.yml` and to `choices` in `Soba/Words.swift`, too: a test looks if every line is there.

## Check it ✅

In Xcode, press Command + U. The tests use made-up words and never touch a real sheet.
