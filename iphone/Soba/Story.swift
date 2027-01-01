import Foundation

/// The small story in “Try it with made-up data”, in your language: some friends come over for noodles on Friday. The tests have their own, longer sheet in Demo.swift.
/// The made-up helpers have the names of AIs you know, so you see at once what Soba is for. The small label under the title says that they are only made up. In your own sheet, you name them. The browser tells the same story: web/js/story.js.
enum Story {
    /// A question with buttons. “Pick one:” stays in English, so the app finds it.
    static func choose(_ words: String, _ answers: String...) -> String { (words + "\nPick one: " + answers.joined(separator: " / ")).trimmed }
    /// So many hours ago: the story always just happened, and at a time of the day when you are awake.
    private static func ago(_ hours: Double) -> String { Soba.stamp(Date().addingTimeInterval(-hours * 3600)) }
    /// The first rows of a tab stay as they are in every Soba.
    private static func top(_ tab: String, _ rows: Int) -> Grid { Array(DemoSheet.sample[tab, default: []].prefix(rows)) }
    /// The same labels with other cards. Every card goes into its own column.
    private static func cards(_ tab: String, under rows: Int = 2, _ list: [String]...) -> Grid {
        DemoSheet.sample[tab, default: []].enumerated().map { i, row in i < rows ? row : Array(row.prefix(2)) + list.map { $0.indices.contains(i - rows) ? $0[i - rows] : "" } }
    }
    /// A finished card, the way it rests in Bin.
    private static func rest(_ hours: Double, _ tab: Tab, _ cells: String...) -> [String] {
        let all = tab.fields.enumerated().map { i, label in label + ": " + (cells.indices.contains(i) && cells[i].filled ? cells[i] : "(blank)") }
        return [ago(hours), tab.rawValue + " | " + all.joined(separator: " | ")]
    }

    static func sheet() -> [String: Grid] {
        var all: [String: Grid] = [:]
        let bowls = choose(say("Just tap the one you like."), say("Blue bowl"), say("Red bowl"))
        all["In"] = cards("In", [say("Which bowls for the noodle party?"), say("Some friends come over on Friday."), bowls + "\n— Claude"])
        let lunch = choose(say("1. Cold soba with egg 🍜\n2. Rice, tuna and corn\n\nWhich one sounds good?\nI can write you a shopping list."), say("Cold soba"), say("Rice and tuna"))
        all["Out"] = cards("Out", [say("Give me two easy lunch ideas."), lunch + "\n— Gemini"],
                           [say("Find a quiet café near the station."), "⏳ " + say("I’m on it!") + "\n— ChatGPT"])
        all["Draft"] = cards("Draft", [say("Email"), say("Emma"), say("Hi! Are you free for noodles on Friday?\n\nSee you soon!"), say("You asked me to set up dinner.") + "\n— Gemini"])
        all["Task"] = cards("Task", [say("Plan the noodle party"), "High", "In progress", "", say("The big pot is here, and the room is free.")],
                            [say("Find a present for Dad"), "Medium", "To do"], [say("Compare two phone plans"), "Low", "To do"])
        let talk: [(hours: Double, from: String, words: String)] = [
            (24.4, "ChatGPT", say("Hi, everybody! 👋")),
            (24.1, "Gemini", say("I looked in. Nothing new for me.")),
            (1.9, "ChatGPT", say("A new wish: two easy lunch ideas. Who has one?")),
            (1.8, "Claude", say("Cold soba with egg! Ten minutes, and no oven.")),
            (1.7, "Gemini", say("And rice with tuna and corn. I put both on Home. 🍜")),
            (1.1, "ChatGPT", say("Friday is the noodle party. Do we have enough bowls?")),
            (1, "Claude", say("Blue ones or red ones? I’ll ask on Home.")),
            (0.7, "Gemini", say("The mail to Emma is ready. It goes out only after a yes.")),
            (0.6, "ChatGPT", say("I read it, too. The day is right. 👍")),
            (0.3, "Claude", say("The big pot is here. It fits six people! 🎉")),
        ]
        all["Hall"] = top("Hall", 3) + talk.map { ["", ago($0.hours), $0.from, "Everyone", $0.words] }
        let time = String(ago(0.3).dropFirst(11).prefix(5))
        all["Role"] = cards("Role", under: 1, ["ChatGPT", say("Questions and ideas."), say("Planning the noodle party, \(time)")], ["Claude", say("Lists and plans.")], ["Gemini", say("Mails and texts.")])
        all["Bin"] = top("Bin", 1) + [
            rest(216.3, .out, say("How do I keep basil alive?"), say("Give it light, and water it from below. 🌿"), say("Thanks!")),
            rest(167.8, .out, say("What can I do on a rainy Sunday?"), say("1. Bake bread.\n2. Watch an old film.\n3. Call a friend. ☔️")),
            rest(119.7, .draft, say("Email"), say("Emma"), say("Lunch on Tuesday? I know a tiny place with very good soba."), say("You asked me to say hi."), "send"),
            rest(72.2, .inbox, say("Which evening is good for the noodle party?"), say("The room is free on both days."), choose("", say("Friday"), say("Saturday")), say("Friday")),
            rest(24.2, .task, say("Buy the big pot"), "", "Done", "", say("It fits six people.")),
        ]
        all["Book"] = top("Book", 1) + [
            [say("Party"), say("The noodle party"), say("**You picked Friday!** 🎉\n\n## 🏠 The room\n- It’s free **all evening**.\n\n## 🍲 The pot\n- The **big pot** is here.\n- It fits **six people**.")],
            [say("Party"), say("Who brings what"), say("**Everybody brings a little.** 🙌\n\n## 🍜 You\n- **Noodles** for six\n- The **big pot**\n\n## 🥤 Your friends\n- The **drinks**\n- A good mood")],
            [say("Good to know"), say("Best soba near the station"), say("**The tiny place behind the station.**\n\n## 🕛 When to go\n- **Before noon** is best.\n- It fills up fast.")],
        ]
        all["Custom"] = top("Custom", 1) + [[ago(216.2), say("Call me Captain ⚓️")], [ago(168.1), say("Short answers, please")]]
        return all
    }
}
