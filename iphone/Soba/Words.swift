import Foundation
import Observation
import os

/// Words the app shows. They live in `Localizable.xcstrings`, in English, so a new language is only a new column there.
/// Two kinds of words never go through here, because the bros and the browser version need them just as they are:
/// 1. What the sheet says: tab names, the labels in column B, “To do”, “High”, “Everyone”, “Pick one:” and “send”.
/// 2. What the app writes into the sheet by itself, like `Soba.bookWish`.
func say(_ words: LocalizedStringResource) -> String {
    guard let picked = Language.shared.locale else { return String(localized: words) }
    var words = words
    words.locale = picked
    return String(localized: words)
}

/// The language you picked under More. It stays on this phone, and it never changes a word in your sheet.
final class Language: Observable, @unchecked Sendable {
    static let shared = Language()
    /// Every language has its own name for itself, so you always find yours again.
    static let choices = [("en", "English"), ("ja", "日本語"), ("ko", "한국어")]
    private static let key = "language"
    private let watch = ObservationRegistrar(), now: OSAllocatedUnfairLock<String?>
    private let memory: UserDefaults

    init(memory: UserDefaults = .standard) {
        self.memory = memory
        let saved = memory.string(forKey: Self.key)
        now = .init(initialState: Self.choices.contains { $0.0 == saved } ? saved : nil)
    }
    /// Nil is “Automatic”: the phone decides, as before.
    var picked: String? {
        get { watch.access(self, keyPath: \.picked); return now.withLock { $0 } }
        set {
            let new = Self.choices.contains { $0.0 == newValue } ? newValue : nil
            watch.withMutation(of: self, keyPath: \.picked) { now.withLock { $0 = new } }
            if let new { memory.set(new, forKey: Self.key) } else { memory.removeObject(forKey: Self.key) }
            memory.synchronize() // Written down at once. Else it's lost when the app ends in this very moment.
        }
    }
    /// The picked language, with the clock and the calendar of this phone.
    var locale: Locale? {
        guard let picked else { return nil }
        var parts = Locale.Components(locale: .current)
        parts.languageComponents = .init(identifier: picked)
        return Locale(components: parts)
    }
    /// The language you see right now.
    var code: String { picked ?? Bundle.main.preferredLocalizations.first ?? "en" }
}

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
