import Foundation

/// Words the app shows. They live in `Localizable.xcstrings`, in English, so a new language is only a new column there.
/// Two kinds of words never go through here, because the bros and the browser version need them just as they are:
/// 1. What the sheet says: tab names, the labels in column B, “To do”, “High”, “Everyone”, “Pick one:” and “send”.
/// 2. What the app writes into the sheet by itself, like `Soba.bookWish`.
func say(_ words: LocalizedStringResource) -> String { String(localized: words) }

extension Soba {
    /// The sheet always keeps the English word. This is only how it looks in the app.
    static func shown(_ v: String) -> String {
        switch v {
        case "High": say("High")
        case "Medium": say("Medium")
        case "Low": say("Low")
        case "To do": say("To do")
        case "In progress": say("In progress")
        case "Waiting": say("Waiting")
        case "Stuck": say("Stuck")
        case "Done": say("Done")
        default: v
        }
    }
}
