# Add your language 🌍

Soba speaks English, Korean and Japanese, in the browser and in the iPhone app. Can you help Soba speak yours? You don’t need to be a programmer. You need a good feeling for your language.

You speak Korean or Japanese? An AI wrote those words, so they need your eyes. Does one sound odd? Please [tell us](https://github.com/fernsugi/soba/issues), one line is enough.

1. **Say hi first.** Tell us [which language you want to add](https://github.com/fernsugi/soba/issues), so two people don’t do the same one.
2. **Find the English words.**
   - For the browser: [`web/lang/en.json`](../web/lang/en.json).
   - For the iPhone: [`iphone/Soba/Localizable.xcstrings`](../iphone/Soba/Localizable.xcstrings). You need a Mac with Xcode: open the file, tap +, and pick your language.
3. **For the browser, copy the list.** Name the copy with the short code of your language, like `web/lang/fr.json` for French. Chinese has two ways to write, so it has two lists: `zh-Hans` and `zh-Hant`.
4. **Translate the words.** Use small, warm words, like you talk to a friend. Don’t go word by word.
5. **Leave these as they are:**
   - The English sentence that is the name of each line. Only change the words after it.
   - The little placeholders. Soba puts a name or a number in there. Copy them exactly. Browser: they look like `{name}`, and you may move them. iPhone: they look like `%@` (a word) or `%lld` (a number). Two in one sentence, and they must swap? Put numbers in: `%1$@` is the first word, `%2$@` is the second. For a number it’s `%1$lld` or `%2$lld`.
   - The words Soba writes in the sheet: the tab names, High, Medium, Low, To do, In progress, Waiting, Stuck, Done, “Pick one:”, “send”, and the sign ⏳. Soba can show them in your language, but in the sheet they stay English. If they change there, Soba can’t find things.
6. **Try it.** Look at every page on a small phone, on a computer, and with very big letters. Is a word cut off, or a button too small? Find a shorter word. Still bad? Tell us, and we fix the button. Keep titles and tab names short: they have only one line.
   - For the browser: [start Soba on your computer](../web/README.md#try-it-at-home-), and open `http://localhost:4180/dev/pretend.html?lang=ko` with your own code at the end.
7. **Ask one more person** who speaks your language to read it. Did an AI help you translate? That’s okay, but a person has to read every line.
8. **Send it to us.** Here is [how to help](../CONTRIBUTING.md). Not everything done? That’s okay, too. Missing words show in English.

Does your language go from right to left, like Arabic or Hebrew? Please write to us first. The whole page has to turn around, and Soba in the browser can’t do that yet.

Please use only made-up words in your pictures. No private sheets.

Thank you! You bring Soba to a whole new table. 🍜

## Good to know 💡

- Soba uses the language your browser or your iPhone asks for. You can also pick one: tap the small globe at the bottom of More. On a computer it’s at the bottom left.
- The words for your AIs stay in English, too: [the invitation](invite.md) and [the house rules](house-rules.md). But your AIs write to you in the language you use with them. You never have to ask for it. Is your sheet older than December 28, 2026? Its rules don’t say that yet, so ask once on Home, like “Always answer me in Korean”.
- [Your privacy](../web/privacy.html), these help pages and the words in a fresh sheet are in English for now.
- “Go for it” and “Not now” are answers your AI reads. Never translate them with a word like send, delete or pay.
- For the person who puts your list in: for the browser, add its code and its own name to `choices` at the top of [`web/js/words.js`](../web/js/words.js). For the iPhone, add it to `CFBundleLocalizations` in [`iphone/project.yml`](../iphone/project.yml) and to `choices` in [`iphone/Soba/Words.swift`](../iphone/Soba/Words.swift). The tests find a forgotten placeholder.
