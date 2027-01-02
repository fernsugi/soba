import Foundation

/// The five tabs with one item per column, plus the list tabs.
enum Tab: String, CaseIterable, Codable {
    case inbox = "In", out = "Out", draft = "Draft", task = "Task"

    var fields: [String] {
        switch self {
        case .inbox: ["What?", "Why?", "How?", "Your reply"]
        case .out: ["Your request", "Agent’s answer", "Your reply"]
        case .draft: ["Where?", "Who?", "What?", "Why?", "Your reply"]
        case .task: ["What?", "Priority", "Status", "Until", "Agent’s note"]
        }
    }
    /// Sheet row of your own gold box. Tasks have none.
    var replyRow: Int? { self == .task ? nil : 2 + fields.count }
}

/// A block of cells. Rows and columns start at 1, as in the sheet.
struct Area: Equatable {
    var tab: String
    var row: Int, col: Int
    var rows: Int?, cols: Int?

    var a1: String {
        let name = "'\(tab.replacingOccurrences(of: "'", with: "''"))'"
        guard let cols else { return name }
        guard let rows else { return "\(name)!\(Self.letters(col))\(row):\(Self.letters(col + cols - 1))" } // From here to the end.
        return "\(name)!\(Self.letters(col))\(row):\(Self.letters(col + cols - 1))\(row + rows - 1)"
    }
    /// Reads "Hall!B48:E48" back into an area.
    init?(a1: String) {
        guard let cut = a1.lastIndex(of: "!") else { return nil }
        let ends = a1[a1.index(after: cut)...].split(separator: ":").map { cell -> (Int, Int)? in
            let l = cell.prefix { $0.isLetter }
            guard !l.isEmpty, let row = Int(cell.dropFirst(l.count)) else { return nil }
            return (row, l.unicodeScalars.reduce(0) { $0 * 26 + Int($1.value) - 64 })
        }
        guard let a = ends.first ?? nil, let b = ends.last ?? nil else { return nil }
        self.init(tab: a1[..<cut].trimmingCharacters(in: CharacterSet(charactersIn: "'")), row: a.0, col: a.1, rows: b.0 - a.0 + 1, cols: b.1 - a.1 + 1)
    }
    init(tab: String, row: Int = 1, col: Int = 1, rows: Int? = nil, cols: Int? = nil) {
        self.tab = tab; self.row = row; self.col = col; self.rows = rows; self.cols = cols
    }
    static func letters(_ n: Int) -> String {
        var n = n, s = ""
        while n > 0 { s = String(UnicodeScalar(UInt8(65 + (n - 1) % 26))) + s; n = (n - 1) / 26 }
        return s
    }
}

typealias Grid = [[String]]

/// Where the cells live: Google Sheets in the app, made-up data in tests.
protocol Backend: Sendable {
    func read(_ areas: [Area]) async throws -> [Grid]
    /// Words are stored exactly as typed, so "=1+1" or "+1" never becomes a formula.
    func write(_ area: Area, _ values: Grid) async throws
    func clear(_ area: Area) async throws
    /// Swaps exactly these words for others, in every box of `area` that says just them. All in one step. Says how many there were.
    func swap(_ area: Area, _ old: String, _ new: String) async throws -> Int
    /// Adds one row under the block that touches `area`, in a single step, and says where it went.
    func append(under area: Area, _ row: [String]) async throws -> Area
    /// How many rows the tab has, also the empty ones.
    func rows(of tab: String) async throws -> Int
}

/// Hall and Bin only grow. We read just their newest rows, so a very long one stays quick and small.
struct Long: Sendable {
    let tab: String, first: Int, cols: Int
    static let hall = Long(tab: "Hall", first: 4, cols: 5), bin = Long(tab: "Bin", first: 2, cols: 2)
}
/// Remembers where the newest rows are, so the next look can start there.
actor Ends {
    static let step = 200
    private var want: [String: Int] = [:], last: [String: Int] = [:]
    func start(_ l: Long) -> Int? { last[l.tab].map { max(l.first, $0 - (want[l.tab] ?? Self.step) + 1) } }
    /// Nil means: look for the end again.
    func saw(_ l: Long, _ row: Int?) { last[l.tab] = row }
    func more(_ tab: String) { want[tab, default: Self.step] += Self.step }
}

struct SobaError: LocalizedError, Equatable {
    var text: String
    var changed = false
    var signedOut = false
    /// Google may have saved it before the answer got lost.
    var maybeSaved = false
    /// Google doesn't know that tab. An older sheet may not have Custom or Book yet.
    var noTab = false
    /// What may stand in the sheet now, without a check.
    var doubt: Doubt?
    var errorDescription: String? { text }
    static var changed: SobaError { SobaError(text: say("Someone just updated this. Take another look, then try again."), changed: true) }
    /// Google’s yes ends sometimes, in Testing even every seven days. Nothing is broken then, so the words are calm.
    static var again: String { say("Google asks for a new sign-in now and then. That’s normal. Your sheet is safe.") }
    static func unsure(signedOut: Bool = false) -> SobaError {
        SobaError(text: say("The connection dropped while saving. Check if it’s there before you do it again."), signedOut: signedOut, maybeSaved: true)
    }
}

/// Words we wrote into an item, but the connection dropped before we could check them.
struct Doubt: Equatable { var item: Item, cell: Int, text: String }

struct Item: Identifiable, Hashable {
    var tab: Tab
    var col: Int
    var cells: [String]
    /// A draft is one draft to one person. “Email” alone would mix up two drafts that use the same column.
    var id: String { "\(tab.rawValue)-\(col)-\(cells[0])" + (tab == .draft ? "-\(cells[1])" : "") }
    /// Everything but your own words. When this changes, words you typed before need a second look.
    var version: String { cells.dropLast().joined(separator: "\u{1F}") }
    /// While you change a reply, a newer reply in that box counts, too. So an old edit never writes over it unseen.
    var fullVersion: String { cells.joined(separator: "\u{1F}") }
    var said: String { cells.last ?? "" }
    /// ⏳ in front of any line means: not done yet, the team is still on it. Only the newest words count, the ones after the last “— Name”.
    /// Does it also ask you something with “Pick one”, further down? Then it's your turn, unless ⏳ comes first.
    var stillGoing: Bool {
        guard tab == .out, cells[1].unicodeScalars.contains("⏳") else { return false }
        let lines = cells[1].split(whereSeparator: \.isNewline).map { String($0).trimmed }.filter(\.filled)
        let start = lines.dropLast().lastIndex(where: Self.signs).map { $0 + 1 } ?? 0
        let newest = lines[start...]
        return newest.first.map(Self.busy) == true || (pickLine == nil && newest.contains(where: Self.busy))
    }
    /// A line like “— Mochi”, and one that starts with ⏳. Both may be **bold** or in a title.
    private static func signs(_ l: String) -> Bool { l.count < 25 && l.range(of: "^[*_]*— ", options: .regularExpression) != nil }
    private static func busy(_ l: String) -> Bool { l.bareEmoji.range(of: "^(?:#+ )?[*_]*⏳", options: .regularExpression) != nil }
    /// The words after the last “— Name” but one. A “Pick one” line belongs to the bro above it.
    private var newestPart: String {
        let lines = cells[1].split(whereSeparator: \.isNewline).map { String($0).trimmed }.filter { $0.filled && $0.range(of: Self.pick, options: [.regularExpression, .caseInsensitive]) == nil }
        let start = lines.dropLast().lastIndex(where: Self.signs).map { $0 + 1 } ?? 0
        return lines[start...].joined(separator: "\n")
    }
    var answered: Bool { tab == .out && cells[1].filled }
    /// Waiting for you, not for the team.
    var needsYou: Bool {
        guard !said.filled else { return false }
        switch tab {
        case .inbox: return cells[0].filled
        case .draft: return cells[2].filled
        case .out: return answered && !stillGoing
        case .task: return false
        }
    }
    /// A draft needs a name and some words before it can go.
    var canSend: Bool { tab == .draft && cells[1].filled && cells[2].filled }
    /// The bros may be sending it already, so "send" can't be changed afterwards.
    var sending: Bool { tab == .draft && said.trimmed.lowercased() == "send" }
    /// An app you're asked to open, in In or in the newest part of an answer. Only a clear "open Claude" or "open our chat in Claude" counts, not a bro's signature.
    var app: HelperApp? {
        guard tab == .inbox || tab == .out, needsYou else { return nil }
        let words = Marks.bare(tab == .inbox ? cells[0...2].joined(separator: "\n") : newestPart)
        return HelperApp.allCases.first { words.range(of: $0.asks, options: [.regularExpression, .caseInsensitive]) != nil }
    }
}

extension Item {
    /// Where a bro asks: How in In, the answer itself in Out.
    private var asked: String { tab == .out ? cells[1] : cells[2] }
    /// The line there that sets your one-tap answers: “Pick one: yes / no / later”.
    fileprivate static let pick = #"^\W*pick one\W*[:：]"#
    private var lastPick: (line: Substring, over: Bool)? {
        let lines = asked.split(whereSeparator: \.isNewline)
        guard let i = lines.lastIndex(where: { $0.range(of: Self.pick, options: [.regularExpression, .caseInsensitive]) != nil }) else { return nil }
        return (lines[i], lines[(i + 1)...].contains { String($0).trimmed.bareEmoji.range(of: "^[*_]*[⏳✅]", options: .regularExpression) != nil })
    }
    /// A line with ⏳ or ✅ below it means a bro took your answer already, so that question is over.
    private var pickLine: Substring? { lastPick.flatMap { $0.over ? nil : $0.line } }
    private var offered: [String] {
        guard let line = pickLine, let head = line.range(of: Self.pick, options: [.regularExpression, .caseInsensitive]) else { return [] }
        let rest = String(line[head.upperBound...]).replacingOccurrences(of: "／", with: "/"), extra = CharacterSet.whitespaces.union(.init(charactersIn: "“”\"*_`「」"))
        // With spaces around the slashes, a date like 1/9 stays in one piece.
        let list = rest.components(separatedBy: rest.contains(" / ") ? " / " : "/").map { $0.trimmingCharacters(in: extra) }.filter(\.filled)
        return (2...4).contains(list.count) && list.allSatisfy { $0.count < 23 } && Set(list.map { $0.lowercased() }).count == list.count ? list : []
    }
    /// A big step like “Post it on X” is never a button. Two or more other answers still are, and then the whole line stays on the card, so nothing is hidden.
    private var choices: [String] {
        let safe = offered.filter { !Self.big($0) }
        return safe.count > 1 ? safe : []
    }
    /// An answer button never says send, share, publish, delete, pay or buy, also not in other big languages. For a big step you type the word yourself.
    /// No list has every language. The house rule is the real guard: a tap here is a choice, and a big step needs your yes in the AI's own chat. (Tofu's list, the same as in the browser version.)
    private static let bigWords = [
        #"\b(?:(?:re-?)?(?:send|sent|share|publish|delete|erase|wipe|pay|buy|purchase|submit)(?:s|d|ed)?|(?:re-?)?(?:send|shar|publish|delet|eras|wip|pay|buy|purchas|submitt)ing|(?:post|order) (?:it|this|now))\b"#,
        "送信|(?<!見)送(?:る|っ|り|付|金)|提出|共有|シェア|公開|投稿|削除|消(?:す|去|して)|(?<!取り)消し|支払|払(?:う|っ|い)|振り?込|購入|買(?:う|っ|い(?!物))|注文|設定を",
        "发送|發送|寄出|寄给|分享|共享|公开|发布|發布|删除|刪除|删掉|支付|付款|购买|購買|转账|轉帳",
        "보(?:내|낼|낸|냄|냅)|발송|전송|제출|공유|게시|공개|올(?:려|리기|릴)|삭제|지(?:우기|워|울)|결제|지불|송금|이체|구매|구입|주문|설정을",
        "отправ|пошл|поделит|опублик|удал|сотри|оплат|заплат|купи|ส่ง|แชร์|ลบ|จ่าย|ซื้อ|เผยแพร่|भेज|साझा|हटा|मिटा|भुगतान|खरीद|ارسل|أرسل|إرسال|شارك|مشاركة|احذف|حذف|ادفع|دفع|شراء|اشتر|انشر|نشر",
        #"(?<!\p{L})(?:"#
            + #"env[ií](?:a|o|e|ar|al[oa]|en|ado)|m[aá]nd(?:a|ar|are|al[oa]|e)|invi(?:a|o|are|al[oa])|compart(?:e|ir|a|o)|compartilh(?:a|e|ar)|partilh(?:a|e|ar)"#
            + #"|condivid(?:i|ere|o)|publi(?:ca|car|que|co|er|ez|e|é)|pubblic(?:a|are|o)|b[oó]rr(?:a|ar|al[oa]|e)|elim[ií]n(?:a|ar|are|al[oa]|e)|apag(?:a|ar|ue)"#
            + #"|exclu(?:i|ir|a)|cancell(?:a|are)|pag(?:a|ar|are|o|ue|al[oa])|compr(?:a|ar|are|o|e|al[oa])|envo(?:ie|yer|yez)|partag(?:e|er|ez)|supprim(?:e|er|ez)"#
            + #"|efface[rz]?|pa(?:ie|ye|yer|yez)|ach(?:ète|eter|etez)|(?:ab|ver)?(?:senden?|schicken?)|teilen?|veröffentlichen?|löschen?|(?:be)?zahlen?|kaufen?"#
            + #"|verst(?:uur|uren)|verzend(?:en)?|de(?:el|len)|publice(?:er|ren)|verwijder(?:en)?|beta(?:al|len)|ko(?:op|pen)|kirim(?:kan)?|bagikan|hapus|bayar|beli"#
            + #"|terbitkan|gönder|paylaş|sil|öde|satın al|yayınla|gửi|chia sẻ|x[oó][aá]|thanh toán|mua|đăng|ipadala|ibahagi|burahin|bayaran|bilhin"#
            + #")(?!\p{L})"#,
    ].joined(separator: "|")
    private static func big(_ words: String) -> Bool { words.precomposedStringWithCompatibilityMapping.range(of: bigWords, options: [.regularExpression, .caseInsensitive]) != nil }
    /// “Which one?” and “Write your name” need your own words, so “Go for it” is no answer there. In English, Korean and Japanese.
    /// The browser has the same two, OPEN_WHAT and OPEN_HOW in web/js/sheet.js. Both follow the same examples: web/tests/quick.json.
    private static let openWhat = #"^[^\p{L}\p{N}_]*(?:which|what|when|where|who|how)\b|언제(?!든|나)|어디|누구|누가|무엇|무슨|뭐|뭘|어느|어떤|어떻게|몇|얼마|왜|(?:いつ|どこ|誰|だれ|何|なに)(?![かも])|どの|どれ|どちら|どっち|どう(?![かぞ])|いくつ|いくら|なぜ"#
    private static let openHow = #"\b(?:write|type|reply|say|tell|pick|choose|which)\b|(?:써|적어|골라|알려|답해|답장해|말해|정해|선택해|입력해) ?(?:줘|주|봐)|(?:書い|答え|教え|決め|選択し|入力し|返事し|返信し|伝え|知らせ)て|選んで"#
    /// How, or the answer in Out, without the line that your buttons say already.
    var how: String {
        guard !quick.isEmpty, quick.count == offered.count, let line = pickLine else { return asked }
        return String(asked[..<line.startIndex] + asked[line.endIndex...]).replacingOccurrences(of: #"\n{3,}"#, with: "\n\n", options: .regularExpression).trimmed
    }
    /// Answers you can give with one tap. A bro can set them with a line in How: “Pick one: yes / no / later”.
    /// Without that line: Write “yes” or “later”, or Write 1, 2 or 3. An answer in Out needs that line, so nothing there is a guess.
    var quick: [String] {
        guard tab == .inbox || tab == .out, needsYou else { return [] }
        if lastPick != nil { return choices }
        guard tab == .inbox else { return [] }
        // “Don't write “delete” yet” is a warning, so “delete” is no answer to tap.
        let how = cells[2].replacingOccurrences(of: #"\b(?:\w+n[’']t|cannot|not|never|no need to)(?: (?:just|ever|only|need to|have to))? (?:write|type|reply|say)(?: with)? (?:[“"][^”"\n]*[”"]|\w{1,2}\b)(?:(?:,|,? (?:or|and)) (?:[“"][^”"\n]*[”"]|\w{1,2}\b))*"#, with: "", options: [.regularExpression, .caseInsensitive])
        let all = NSRange(how.startIndex..., in: how)
        func find(_ pattern: String) -> [String] {
            let r = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive)
            return r?.matches(in: how, range: all).compactMap { Range($0.range(at: 1), in: how).map { String(how[$0]) } } ?? []
        }
        var list = find(#"\b(?:write|type|reply|say)(?: with)? ((?:\w{1,2}, )*\w{1,2},? or \w{1,2})\b"#).first
            .map { $0.replacingOccurrences(of: ",? or ", with: ",", options: .regularExpression).split(separator: ",").map { String($0).trimmed } } ?? []
        // Every quoted answer in that sentence counts, so “yes” never stands alone without its “no”.
        list += find(#"\b(?:write|type|reply|say)(?: with)? ([“"][^.\n!?]*)"#).flatMap { $0.matches(of: #/[“"]([^”"\n]{1,22})[”"]/#).map { String($0.1) } }
        var seen = Set<String>()
        list = list.filter { $0.filled && seen.insert($0.lowercased()).inserted }
        if !list.isEmpty { return list.contains(where: Self.big) ? [] : Array(list.prefix(4)) }
        // "Ok" is no answer to "Reply with a name", so then you write your own.
        func open(_ words: String, _ pattern: String) -> Bool { words.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        return open(cells[2], Self.openHow) || open(cells[0], Self.openWhat) ? [] : [say(LocalizedStringResource("Go for it", comment: "A button. The words go into the sheet as the user’s reply. Never use a word like send, delete or pay here.")),
                                                        say(LocalizedStringResource("Not now", comment: "A button. Next to “Go for it”, these words go into the sheet as the user’s reply."))]
    }
}

/// Words, and the bro who signed them. No name means we don't know who it was, and then we never guess.
struct Voice: Equatable { var name: String?; var text: String }

extension String {
    /// Splits an answer at its signs, like a last line “— Mochi”. Only the name of a bro in Role counts, so a quote keeps its “— Somebody”.
    func voices(_ names: [String]) -> [Voice] {
        let known = names.map(\.trimmed).filter(\.filled)
        let lines = replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n"), last = lines.lastIndex(where: \.filled) ?? 0
        guard !known.isEmpty, contains("—") || contains("–"),
              let sign = try? NSRegularExpression(pattern: #"(?:^|\s)[*_]*[—–]\s*[*_]*("# + known.map(NSRegularExpression.escapedPattern).joined(separator: "|") + #")([^\p{L}\p{N}]*)$"#, options: .caseInsensitive)
        else { return filled ? [Voice(text: trimmed)] : [] }
        let signs = lines.map { line -> (before: String, name: String, tail: String)? in
            guard let m = sign.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)), let all = Range(m.range, in: line),
                  let name = Range(m.range(at: 1), in: line), let tail = Range(m.range(at: 2), in: line) else { return nil }
            return (String(line[..<all.lowerBound]), String(line[name]), String(line[tail]))
        }
        /// A sign on a line of its own.
        func alone(_ i: Int) -> Bool { signs[i].map { !$0.before.filled } ?? false }
        let lastSign = lines.indices.last { $0 == last ? signs[$0] != nil : alone($0) } ?? -1
        /// A blank line and just “— Momo” can still be one answer. So this looks for words before the next sign.
        func anotherAnswer(_ i: Int) -> Bool {
            if i >= lastSign || lines[i + 1].filled { return false }
            // A list can pair each item with a name, like “• Soup — Pip”.
            if lines[i].fits(#"^\s*(?:>\s*)*(?:(?:[•◦▪*+–—✅⬜👉-]\uFE0F?|\d+[.)])\s|\d\uFE0F?\u20E3|[①-⑳🔟・])"#) { return false }
            var next = i + 2
            while next < lastSign, !lines[next].filled { next += 1 }
            return !alone(next)
        }
        var list: [Voice] = [], part: [String] = []
        func close(_ name: String?, tail: String = "") {
            var words = part.joined(separator: "\n").trimmed
            part = []
            guard words.filled else { return }
            // In “(a note — Pip)” the last bracket belongs to the note. A smiley like :) before it closes nothing. Japanese has wide brackets, and some people mix them.
            var open = 0
            for c in words.unicodeScalars { if c == "(" || c == "（" { open += 1 } else if c == ")" || c == "）", open > 0 { open -= 1 } }
            words += String(tail.unicodeScalars.filter { $0 == ")" || $0 == "）" }.prefix(open))
            // “Pick one: …” under a sign still belongs to that bro.
            if name == nil, !list.isEmpty, !words.contains("\n"), words.range(of: Item.pick, options: [.regularExpression, .caseInsensitive]) != nil { list[list.count - 1].text += "\n\n" + words }
            else { list.append(Voice(name: name, text: words)) }
        }
        for (i, line) in lines.enumerated() {
            // A sign has its own line, or it follows the last words. It may also end a paragraph before another signed answer, but “Who — Pip?” stays a question.
            // The browser has the same rules, voices in web/js/sheet.js. “I asked — Pip” at the end of a paragraph can still look like a sign.
            if let s = signs[i], i == last || alone(i) || (anotherAnswer(i) && s.tail.fits(#"^[*_\s)）\p{Extended_Pictographic}\p{Emoji_Component}]*$"#)) {
                part.append(s.before)
                close(known.first { $0.caseInsensitiveCompare(s.name) == .orderedSame }, tail: s.tail)
            } else { part.append(line) }
        }
        close(nil)
        return list
    }
}
extension Item {
    /// The one bro who wrote this question, draft or note, and the words without the sign. A draft's own words are never touched.
    func signed(_ names: [String]) -> (name: String?, cells: [String]) {
        var cells = cells, found: [String] = []
        for i in tab == .inbox ? [0, 1, 2] : tab == .draft ? [3] : tab == .task ? [4] : [] {
            let list = cells[i].voices(names)
            guard list.count == 1, let name = list[0].name else { if list.count > 1 { return (nil, self.cells) }; continue }
            found.append(name)
            cells[i] = i == 2 ? how.voices(names).first?.text ?? "" : list[0].text // Without the line that the buttons say.
        }
        return Set(found).count == 1 ? (found[0], cells) : (nil, self.cells)
    }
}

/// Plain web links: they open the app when it's on the phone, and the website when it isn't.
enum HelperApp: String, CaseIterable {
    case claude = "Claude", codex = "Codex", chatgpt = "ChatGPT"
    /// “Open Claude”, “Open the Claude app”, and “Open our chat “Tofu” in the Claude app”.
    /// Not after a no, like “Don't open Claude” or “You don't have to open Claude”.
    /// Korean and Japanese put the no at the end, like “열지 마세요” or “開かないで”, so only a clear yes counts there.
    var asks: String { english + #"|\#(rawValue)(?: ?앱)?(?:[을를]|에서 [^.!?\n]{1,60}[을를])? ?(?:열어|열고|여세요)"#
        + #"|\#(rawValue)(?:アプリ)?(?:を|で[^。！？\n]{1,60}を)開(?:いて(?!は|も|い)|き)"# }
    private var english: String { #"(?<!\b(?:don['’]t|do not|never|no need to|don['’]t (?:need|have) to|do not (?:need|have) to) )\bopen (?:(?:the |your )?|[^.!?\n]{1,60} in (?:the |your )?)\#(rawValue)\b"# }
    var link: URL {
        switch self {
        case .claude: URL(string: "https://claude.ai/code/")!
        case .codex: URL(string: "https://chatgpt.com/codex/open-app")!
        case .chatgpt: URL(string: "https://chatgpt.com/")!
        }
    }
}

struct Message: Identifiable, Equatable { var row: Int; var when, from, to, text: String; var id: Int { row } }
struct Bro: Identifiable, Equatable { var name, role, now: String; var id: String { name } }
/// One of your own wishes in Custom, written down by a bro in one short line. An older sheet may have your full words next to it: they stay there, the app doesn't show them.
struct Wish: Identifiable, Equatable { var row: Int; var when, text: String; var id: Int { row } }
/// One page of your Book, written by a bro from the good parts of Hall and Bin.
struct Leaf: Identifiable, Hashable {
    var row: Int, chapter, title, text, from: String
    var id: Int { row }
    /// The first line, without its dot.
    var hint: String { String(Marks.bare(text).split(whereSeparator: \.isNewline).first { String($0).filled } ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "•·▎-–* \t\u{2003}")) }
}
struct Chapter: Identifiable, Equatable { var name: String; var pages: [Leaf]; var id: String { name } }
struct Binned: Identifiable, Hashable {
    /// The small buttons on top of Bin.
    enum Kind: CaseIterable {
        case question, request, task, draft, other
        var title: String {
            switch self { case .question: say("Questions"); case .request: say("Requests"); case .task: say("Tasks"); case .draft: say("Drafts"); case .other: say("Other") }
        }
    }
    var kind: Kind {
        switch item?.tab {
        case .inbox: .question
        case .out: .request
        case .task: .task
        case .draft: .draft
        case nil: .other
        }
    }
    let row: Int, when: String, text: String
    /// The saved words as an item again. Nil when a bro saved them in another way: then you see them just as they are.
    let item: Item?
    var id: Int { row }

    init(row: Int, when: String, text: String) {
        self.row = row; self.when = when; self.text = Soba.unmarked(text); item = Self.read(self.text)
    }
    private static func read(_ text: String) -> Item? {
        guard let cut = text.range(of: " | "), let tab = Tab(rawValue: text[..<cut.lowerBound].trimmingCharacters(in: .whitespaces)) else { return nil }
        // Some bros wrote “What:” or “Note:”, so the small differences don't matter.
        let labels = tab.fields.map { f in
            (f.hasSuffix("note") ? "(?:Agent[’']s )?note" : f.replacingOccurrences(of: "?", with: "").replacingOccurrences(of: "’", with: "[’']")) + #"\??:[ \t]*"#
        }
        func find(_ pattern: String, _ from: String.Index) -> Range<String.Index>? {
            text.range(of: pattern, options: [.regularExpression, .caseInsensitive], range: from..<text.endIndex)
        }
        let skip = #"[^\p{L}|]*"# // Some helpers copy the label with its emoji.
        guard var at = find("^" + skip + labels[0], cut.upperBound)?.upperBound else { return nil }
        var cells: [String] = []
        for label in labels.dropFirst() {
            guard let next = find(#"\s\|\s"# + skip + label, at) else { return nil }
            cells.append(String(text[at..<next.lowerBound]))
            at = next.upperBound
        }
        cells.append(String(text[at...]))
        return Item(tab: tab, col: 0, cells: cells.map { $0.trimmed == "(blank)" ? "" : $0.trimmed })
    }

    var title: String {
        if let item { return item.title }
        let first = text.replacingOccurrences(of: " | ", with: "\n").split(separator: "\n").first { $0.contains(" ") } ?? Substring(text)
        return String(first).trimmed
    }
    /// All the words inside, without our own labels. So “reply” doesn't find every single row.
    var words: String { item?.cells.filter(\.filled).joined(separator: "\n") ?? text }
    /// Finds “Done”, and also the word for it that you see in your own language.
    func has(_ find: String, shown: (String) -> String = Soba.shown) -> Bool {
        words.has(find) || item.map { $0.tab == .task && $0.cells[1...2].contains { shown($0).has(find) } } == true
    }
}

struct Snapshot: Equatable {
    var items: [Tab: [Item]] = [:]
    var hall: [Message] = []
    var bros: [Bro] = []
    var bin: [Binned] = []
    var custom: [Wish] = []
    var book: [Leaf] = []
    /// “Hall” or “Bin”, when the sheet has older rows that we didn't read.
    var older: Set<String> = []

    /// The pages under their chapters, in the order of the sheet.
    func chapters(_ find: String = "") -> [Chapter] {
        let q = find.trimmed
        return book.filter { p in q.isEmpty || [p.chapter, p.title, p.text].contains { $0.has(q) } }.reduce(into: []) { all, p in
            if let i = all.firstIndex(where: { $0.name.lowercased() == p.chapter.lowercased() }) { all[i].pages.append(p) } else { all.append(Chapter(name: p.chapter, pages: [p])) }
        }
    }
    /// You asked for your Book, and a bro is on it or will be soon.
    var bookOnItsWay: Bool { self[.out].contains { $0.cells[0].range(of: Soba.bookStart, options: [.regularExpression, .caseInsensitive]) != nil && (!$0.answered || $0.stillGoing) } }

    subscript(_ tab: Tab) -> [Item] { items[tab] ?? [] }
    /// Your turn: questions, then drafts, then answers.
    var forYou: [Item] { ([Tab.inbox, .draft, .out].flatMap { self[$0] }).filter(\.needsYou) }
    /// Only what's left to do. A done task goes away here, and the bros move it to Bin.
    var openTasks: [Item] {
        let order = ["Stuck", "In progress", "To do", "Waiting", ""]
        return self[.task].filter { $0.cells[2] != "Done" }.sorted { (order.firstIndex(of: $0.cells[2]) ?? 4) < (order.firstIndex(of: $1.cells[2]) ?? 4) }
    }
    /// Everything else you asked for or replied to. `Store.withTeam` puts the newest first.
    var withTeam: [Item] { ([Tab.out, .draft, .inbox].flatMap { self[$0].reversed() }).filter { !$0.needsYou } }
    var needs: Int { forYou.count }

    // How a change looks before the sheet has it. Doing it twice is harmless.
    mutating func change(_ item: Item, _ edit: (inout Item) -> Void) {
        guard let i = items[item.tab]?.firstIndex(where: { $0.id == item.id }) else { return }
        edit(&items[item.tab]![i])
    }
    mutating func remove(_ item: Item) { items[item.tab]?.removeAll { $0.id == item.id } }
    mutating func wipe(_ old: Binned) { bin.removeAll { $0 == old } }
    mutating func ask(_ text: String) {
        let used = Set(self[.out].map(\.col))
        let col = (Soba.firstCol...).first { !used.contains($0) } ?? Soba.firstCol
        items[.out] = (self[.out] + [Item(tab: .out, col: col, cells: [text, "", ""])]).sorted { $0.col < $1.col }
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    var filled: Bool { !trimmed.isEmpty }
    /// Some keyboards put a hidden letter after an emoji. It looks the same, but the iPhone compares whole letters, so a search for “⏳” would miss it.
    var bareEmoji: String { String(unicodeScalars.filter { $0 != "\u{FE0F}" }) }
    /// Does it look like this? It reads sign by sign, just like the browser. The iPhone's other search compares whole letters, and “1️⃣” is one letter there.
    func fits(_ pattern: String) -> Bool { (try? NSRegularExpression(pattern: pattern))?.firstMatch(in: self, range: NSRange(startIndex..., in: self)) != nil }
    /// Wide letters, like “ｓｏｂａ” from a Japanese keyboard, find the same words.
    func has(_ words: String) -> Bool {
        func find(_ words: String, in all: String) -> Bool { all.range(of: words, options: [.caseInsensitive, .widthInsensitive], locale: .current) != nil }
        if find(words, in: self) { return true }
        let some = words.light
        return some.filled && find(some, in: light)
    }
    /// Without the signs of Markdown, quickly. So “bold word” finds “a **bold** word”, too.
    var light: String {
        let all = Array(utf8), signs = Array("*_~`[]\\".utf8)
        guard all.contains(where: signs.contains) else { return self }
        var out: [UInt8] = [], i = 0
        out.reserveCapacity(all.count)
        while i < all.count {
            // “](https://…)” goes away as a whole.
            if all[i] == UInt8(ascii: "]"), i + 1 < all.count, all[i + 1] == UInt8(ascii: "("),
               let end = all[(i + 2)...].firstIndex(where: { $0 <= 32 || $0 == UInt8(ascii: "(") || $0 == UInt8(ascii: ")") }), all[end] == UInt8(ascii: ")") { i = end + 1; continue }
            if !signs.contains(all[i]) { out.append(all[i]) }
            i += 1
        }
        return String(decoding: out, as: UTF8.self)
    }
    /// The words around the first match, on one line.
    func around(_ words: String) -> String? {
        guard let r = range(of: words, options: [.caseInsensitive, .widthInsensitive], locale: .current) else { return nil }
        var from = index(r.lowerBound, offsetBy: -24, limitedBy: startIndex) ?? startIndex, to = index(r.upperBound, offsetBy: 60, limitedBy: endIndex) ?? endIndex
        // Cut between words, never inside one.
        if from > startIndex, let gap = self[from..<r.lowerBound].firstIndex(where: \.isWhitespace) { from = index(after: gap) }
        if to < endIndex, let gap = self[r.upperBound..<to].lastIndex(where: \.isWhitespace) { to = gap }
        let line = self[from..<to].split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return (from > startIndex ? "…" : "") + line + (to < endIndex ? "…" : "")
    }
}
extension Array where Element == [String] {
    func at(_ row: Int, _ col: Int) -> String {
        guard row >= 1, row <= count, col >= 1, col <= self[row - 1].count else { return "" }
        return self[row - 1][col - 1]
    }
    var width: Int { map(\.count).max() ?? 0 }
}

/// Every Soba action. Each write re-reads the cells first and stops if they changed.
struct Soba {
    static let priorities = ["High", "Medium", "Low"]
    static let statuses = ["To do", "In progress", "Waiting", "Stuck", "Done"]
    /// What a menu shows. What stands in the sheet now is always there too, also when it's empty or another word, so it can have its checkmark.
    static func choices(_ list: [String], _ now: String) -> [String] { list.contains(now) ? list : list + [now] }
    static let firstCol = 3
    /// What “Make my Book” writes in Out for you. Nobody clears Bin for it.
    static let bookWish = "Please make my Book 📖 Write the good parts of Hall and Bin in it. Make it easy to read, with Markdown: one bold line first, then small headlines and short lists."
    /// Older versions of the app asked with other words after the 📖. Did you write it yourself, like a new Book says? “Please make my Book” counts, too. “Please make my booking” is something else.
    static let bookStart = #"^\s*(?:please )?make my book(?:\s*📖|[\s.!。！]*$)"#
    let backend: Backend
    var clock: () -> Date = { Date() }
    /// Read only the newest rows of Hall and Bin. Built and tested, but off until it ran with a real, long sheet.
    var onlyNewest = false
    let ends = Ends()

    func load() async throws -> Snapshot {
        do { if let s = try await look() { return s } }
        catch let e as SobaError where e.noTab {
            // Rows were deleted below us? Then the end is somewhere else now.
            let far = [await ends.start(.hall) ?? 0 > Long.hall.first, await ends.start(.bin) ?? 0 > Long.bin.first]
            if !far.contains(true) { throw e }
        }
        await ends.saw(.hall, nil); await ends.saw(.bin, nil)
        guard let s = try await look() else { throw SobaError(text: say("The sheet looks different today. Please try again.")) }
        return s
    }
    /// Nil when Hall or Bin is empty where the newest rows were. Then someone cleared or moved them.
    private func look() async throws -> Snapshot? {
        let names = Tab.allCases.map(\.rawValue) + ["Hall", "Role", "Bin"]
        async let hallSpot = newest(.hall), binSpot = newest(.bin)
        let spots = try await [hallSpot, binSpot]
        let areas = Tab.allCases.map { Area(tab: $0.rawValue) } + [spots[0], Area(tab: "Role"), spots[1]]
        // An older sheet may not have the newest tabs yet. Everything else still opens.
        var grids: [Grid] = [], extra: [String] = []
        for some in [["Custom", "Book"], ["Custom"], ["Book"], []] {
            do { grids = try await backend.read(areas + some.map { Area(tab: $0) }); extra = some; break }
            catch let e as SobaError where e.noTab && !some.isEmpty {}
        }
        guard grids.count == names.count + extra.count else { throw SobaError(text: say("The sheet looks different today. Please try again.")) }
        var s = Snapshot()
        for (i, tab) in Tab.allCases.enumerated() {
            let g = grids[i]
            try Self.inPlace(tab, (3...10).map { g.at($0, 2) })
            s.items[tab] = g.width < Self.firstCol ? [] : (Self.firstCol...g.width).compactMap { col in
                let cells = (0..<tab.fields.count).map { g.at(3 + $0, col) }
                return cells.contains(where: \.filled) ? Item(tab: tab, col: col, cells: cells) : nil
            }
        }
        let hall = grids[4], role = grids[5], bin = grids[6]
        func more(_ tab: String) -> Grid { extra.firstIndex(of: tab).map { grids[names.count + $0] } ?? [] }
        let custom = more("Custom"), book = more("Book")
        s.hall = hall.indices.compactMap { i in
            let m = (2...5).map { hall.at(i + 1, $0) }
            return spots[0].row + i >= Long.hall.first && m.contains(where: \.filled) ? Message(row: spots[0].row + i, when: m[0], from: m[1], to: m[2], text: m[3]) : nil
        }
        if role.width >= Self.firstCol {
            s.bros = (Self.firstCol...role.width).compactMap { c in
                role.at(2, c).filled ? Bro(name: role.at(2, c), role: role.at(3, c), now: role.at(4, c)) : nil
            }
        }
        s.bin = bin.indices.compactMap { i in
            spots[1].row + i >= Long.bin.first && bin.at(i + 1, 2).filled ? Binned(row: spots[1].row + i, when: bin.at(i + 1, 1), text: bin.at(i + 1, 2)) : nil
        }
        for (l, spot, last) in [(Long.hall, spots[0], s.hall.last?.row), (Long.bin, spots[1], s.bin.last?.row)] {
            if spot.row > l.first { if last == nil { return nil }; s.older.insert(l.tab) }
            await ends.saw(l, last ?? l.first - 1)
        }
        s.custom = custom.indices.dropFirst().compactMap { i in
            custom.at(i + 1, 2).filled ? Wish(row: i + 1, when: custom.at(i + 1, 1), text: custom.at(i + 1, 2)) : nil
        }
        s.book = book.indices.dropFirst().compactMap { i in
            let c = (1...4).map { book.at(i + 1, $0).trimmed }
            return c[1].filled || c[2].filled ? Leaf(row: i + 1, chapter: c[0].filled ? c[0] : say("More"), title: c[1].filled ? c[1] : c[0].filled ? c[0] : say("A page"), text: c[2], from: c[3]) : nil
        }
        return s
    }

    /// “Show older”: the next look brings 200 more.
    func more(_ tab: String) async { await ends.more(tab) }
    /// The newest rows of Hall or Bin, to the end.
    private func newest(_ l: Long) async throws -> Area {
        let all = Area(tab: l.tab, row: 1, col: 1, rows: nil, cols: l.cols)
        guard onlyNewest else { return all }
        if await ends.start(l) == nil { await ends.saw(l, try await findEnd(l)) }
        guard let start = await ends.start(l), start > l.first else { return all }
        return Area(tab: l.tab, row: start, col: 1, rows: nil, cols: l.cols)
    }
    /// A filled row close to the end. Even in a million rows, a few tiny looks find it.
    private func findEnd(_ l: Long) async throws -> Int {
        var low = l.first - 1, high = try await backend.rows(of: l.tab)
        while high - low > 400 {
            let step = (high - low) / 16, spots = Array(stride(from: low + step, to: high - 2, by: step))
            let seen = try await backend.read(spots.map { Area(tab: l.tab, row: $0, col: 1, rows: 3, cols: l.cols) })
            guard let hit = seen.lastIndex(where: { $0.contains { $0.contains(where: \.filled) } }) else { high = spots[0]; continue }
            low = spots[hit]
            if hit + 1 < spots.count { high = spots[hit + 1] }
        }
        return low
    }
    /// Someone added or moved a row? Then your words would land in the wrong box, so we stop and say it.
    private static func inPlace(_ tab: Tab, _ labels: [String]) throws {
        guard labels.indices.contains(where: { y in tab.fields.indices.contains { $0 != y && labels[y].has(tab.fields[$0]) } }) else { return }
        throw SobaError(text: say("The rows in “\(tab.rawValue)” are different now. Soba stops here, so your words don’t land in the wrong box. Please put the rows back the way they were."), changed: true)
    }

    func ask(_ text: String) async throws {
        let text = try need(text, say("Write your request first."))
        let col = try await freeColumn(.out)
        try await put(Area(tab: "Out", row: 3, col: col, rows: 1, cols: 1), [[text]])
    }

    /// Writes your reply, or changes the one that's there.
    func reply(_ item: Item, _ text: String) async throws {
        let text = try need(text, say("Write your reply first."))
        guard item.tab.replyRow != nil else { throw SobaError(text: say("You can’t reply there.")) }
        guard !item.sending else { throw SobaError(text: say("The team may be sending it already.")) }
        // “send” is a big word, so it never goes on a draft that isn't complete.
        if item.tab == .draft, Self.saysSend(text), !item.canSend { throw SobaError(text: Self.noName) }
        try await same(item)
        try await fill(item, item.cells.count - 1, text)
    }

    static var noName: String { say("There’s no name on this draft yet, so it can’t be sent.") }
    /// “send”, “Send it!” or “ok, send” means the Send button. “Send it, but shorter” is a change, “send?” is a question, and “send 2” may mean the second one.
    /// The browser has the same one, saysSend in web/js/sheet.js. Both follow the same examples: web/tests/send.json.
    static func saysSend(_ text: String) -> Bool {
        let words = text.lowercased().replacingOccurrences(of: "thank you", with: "thanks").split { !$0.isLetter && !$0.isNumber }.map(String.init)
        return words.contains("send") && words.allSatisfy { ["send", "it", "this", "now", "please", "just", "ok", "okay", "yes", "thanks"].contains($0) }
            && text.unicodeScalars.filter { "~～〜".unicodeScalars.contains($0) }.count < 2 && !text.unicodeScalars.contains { "?？؟¿❓❔⁉❌❎✖✗✘🚫⛔🛑✋🙅👎🤔⏳⏸".unicodeScalars.contains($0) }
    }

    /// Your own request can change until the team has answered it.
    func rewrite(_ item: Item, _ text: String) async throws {
        let text = try need(text, say("Write your request first."))
        guard item.tab == .out, !item.answered else { throw SobaError(text: say("The team has answered this already. Send a reply instead.")) }
        try await same(item)
        try await fill(item, 0, text)
    }

    func setTask(_ item: Item, status: String? = nil, priority: String? = nil) async throws {
        var item = item
        try await same(item)
        if let status { try await fill(item, 2, status); item.cells[2] = status }
        if let priority { try await fill(item, 1, priority) }
    }

    /// Save a copy, check the copy, and only then clear the column.
    /// Did the net drop halfway last time? Then today's copy is in Bin already, and the second try doesn't add one more.
    func moveToBin(_ item: Item) async throws {
        try await same(item)
        let copy = item.tab.rawValue + " | " + zip(item.tab.fields, item.cells)
            .map { "\($0): \($1.filled ? $1 : "(blank)")" }.joined(separator: " | ")
        let now = stamp()
        try await add(.bin, [now, copy]) { bin in
            bin.indices.contains { bin.at($0 + 1, 2) == copy && bin.at($0 + 1, 1).hasPrefix(now.prefix(10)) }
        }
        try await afterSaving {
            try await same(item)
            try await backend.clear(column(item.tab, item.col))
        }
    }

    /// Behind the words that are about to go, before a number that's nowhere else. The browser has the same one.
    static let going = " 🗑️ "
    /// The net dropped in the middle of a delete? Then the mark is still in the sheet, but Soba never shows it.
    static func unmarked(_ words: String) -> String {
        words.range(of: going + #"[0-9a-f]{8}\z"#, options: .regularExpression).map { String(words[..<$0.lowerBound]) } ?? words
    }
    /// Wipes the words of one finished item in Bin, for good. Only its time stays, so every row keeps its place, and a bro who saves something in that very moment loses nothing.
    /// Two finished things can have the very same words, and the rows can move in any moment. So the box gets a mark first, one that's nowhere else. Is the right time next to it? Only then Soba empties the box with the mark, wherever it is by now.
    /// `page` is what you saw when you tapped. Were there two alike, and a bro moved one of them away a blink ago? Then the other one stays, too.
    func wipe(_ old: Binned, seen page: [Binned] = []) async throws {
        func all() async throws -> [[String]] { let g = try await backend.read([Area(tab: "Bin", row: 1, col: 1, rows: nil, cols: 2)])[0]; return g.indices.map { [g.at($0 + 1, 1), g.at($0 + 1, 2)] } }
        func twins(_ lines: [[String]]) -> Bool { lines.filter { $0[0] == old.when && Self.unmarked($0[1]) == old.text }.count > 1 }
        let alike = SobaError(text: say("Two things in Bin say the same, with the same time. Soba can’t tell them apart, so both are still there. You can clear one in your sheet."), changed: true)
        let lines = try await all(), was = old.row <= lines.count ? lines[old.row - 1][1] : ""
        guard was.filled, lines[old.row - 1][0] == old.when, Self.unmarked(was) == old.text else { throw SobaError.changed } // The bros made the Book, and the rows moved? Then this could be something else.
        guard !twins(lines), !twins(page.map { [$0.when, $0.text] }) else { throw alike }
        // Google's search skips some boxes, like one with a formula. And words that begin like a formula could turn into one. Those stay.
        let marked = old.text + Self.going + UUID().uuidString.prefix(8).lowercased(), can = old.text.first.map { !"=+'".contains($0) } == true
        let hit = can ? try await stillThere { try await backend.swap(Area(tab: "Bin", row: old.row, col: 2, rows: 1, cols: 1), was, marked) } : 0
        let now = try await all(), mine = now.filter { $0[1] == marked }
        guard hit == 1 else { throw now == lines ? SobaError(text: say("Soba can’t delete this one, so it’s still in Bin. You can clear it in your sheet."), changed: true) : SobaError.changed }
        let column = Area(tab: "Bin", row: 1, col: 2, rows: nil, cols: 1), right = mine.first?[0] == old.when, two = right && twins(now)
        // Not the one you chose? Or nobody can tell? Then it gets its own words back.
        guard right, !two else { _ = try await stillThere { try await backend.swap(column, marked, was) }; throw two ? alike : SobaError.changed }
        // Only from here on, words can be gone.
        guard try await saving({ try await backend.swap(column, marked, "") }) == 1 else { throw SobaError.changed }
    }
    /// The net drops before the last step? No words are gone yet, for sure. So you just try again.
    private func stillThere<T>(_ work: () async throws -> T) async throws -> T {
        do { return try await work() } catch var e as SobaError { e.maybeSaved = false; throw e }
    }

    // MARK: helpers

    func stamp() -> String { Self.stamp(clock()) }
    /// In this phone's own time zone: "2026-12-27 09:30 JST", or "2026-12-27 01:30 GMT+1".
    static func stamp(_ date: Date, zone: TimeZone = .current) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zone
        f.dateFormat = "yyyy-MM-dd HH:mm"
        return f.string(from: date) + " " + (zone.identifier == "Asia/Tokyo" ? "JST" : zone.abbreviation(for: date) ?? "UTC")
    }

    private func column(_ tab: Tab, _ col: Int) -> Area {
        Area(tab: tab.rawValue, row: 3, col: col, rows: tab.fields.count, cols: 1)
    }
    private func same(_ item: Item) async throws {
        let both = try await backend.read([column(item.tab, item.col), Area(tab: item.tab.rawValue, row: 3, col: 2, rows: 8, cols: 1)]), now = both[0]
        try Self.inPlace(item.tab, (1...8).map { both[1].at($0, 1) })
        guard item.cells.indices.allSatisfy({ now.at($0 + 1, 1) == item.cells[$0] }) else { throw SobaError.changed }
    }
    private func freeColumn(_ tab: Tab) async throws -> Int {
        let g = try await backend.read([Area(tab: tab.rawValue)])[0]
        try Self.inPlace(tab, (3...10).map { g.at($0, 2) })
        var col = Self.firstCol
        while (3..<(3 + tab.fields.count)).contains(where: { g.at($0, col).filled }) { col += 1 }
        return col
    }
    /// Adds a whole row in one step, so a bro writing at the same moment gets a different row.
    private func add(_ l: Long, _ row: [String], unless there: (Grid) -> Bool) async throws {
        var from = try await newest(l), grid = try await backend.read([from])[0]
        if from.row > l.first, !grid.contains(where: { $0.contains(where: \.filled) }) { // Someone cleared the newest rows.
            await ends.saw(l, nil)
            from = try await newest(l); grid = try await backend.read([from])[0]
        }
        if there(grid) { return }
        let last = grid.lastIndex { $0.contains(where: \.filled) }.map { max(from.row + $0, l.first - 1) } ?? l.first - 1
        let spot = try await saving { try await backend.append(under: Area(tab: l.tab, row: last, col: 1, rows: 1, cols: row.count), row) }
        guard spot.tab == l.tab, spot.col == 1, spot.row > last else { throw SobaError(text: say("That landed in an odd place. Please check the sheet."), changed: true) }
        try await afterSaving { try await check(spot, [row]) }
    }
    /// Writes one cell of an item, then reads the whole item back. Did someone change it in that very moment?
    /// Then your words come out again, so a “send” or a “yes” never stays under something you haven't read.
    private func fill(_ item: Item, _ i: Int, _ text: String) async throws {
        let mine = Doubt(item: item, cell: i, text: text)
        do {
            try await saving { try await backend.write(box(mine), [[text]]) }
            try await afterSaving {
                let now = try await backend.read([column(item.tab, item.col)])[0]
                guard now.at(i + 1, 1) == text else { throw SobaError(text: say("The sheet shows something else in that box. Take another look."), changed: true) }
                if try await takeOut(mine, now) { throw SobaError.changed }
            }
        } catch var e as SobaError where e.maybeSaved { e.doubt = mine; throw e }
    }
    private func box(_ d: Doubt) -> Area { Area(tab: d.item.tab.rawValue, row: 3 + d.cell, col: d.item.col, rows: 1, cols: 1) }
    /// True when your words stood in an item that is another one now, and are out again.
    private func takeOut(_ d: Doubt, _ now: Grid) async throws -> Bool {
        let others = d.item.cells.indices.filter { $0 != d.cell }
        guard now.at(d.cell + 1, 1) == d.text, others.contains(where: { now.at($0 + 1, 1) != d.item.cells[$0] }) else { return false }
        // An old reply never goes under new words. And moved to Bin meanwhile? Then nothing stays behind in that column.
        let empty = 3 + d.cell == d.item.tab.replyRow || others.allSatisfy { !now.at($0 + 1, 1).filled }
        try await put(box(d), [[empty ? "" : d.item.cells[d.cell]]])
        return true
    }
    /// The connection is back: look at those words once more.
    func settle(_ d: Doubt) async throws -> Bool { try await takeOut(d, try await backend.read([column(d.item.tab, d.item.col)])[0]) }
    /// Writes only into empty cells or the one we just checked, then reads it back.
    private func put(_ area: Area, _ values: Grid) async throws {
        try await saving { try await backend.write(area, values) }
        try await afterSaving { try await check(area, values) }
    }
    /// A lost answer doesn't mean a lost save. "Try again" is only safe when nothing left the phone.
    private func saving<T>(_ work: () async throws -> T) async throws -> T {
        do { return try await work() }
        catch let e as SobaError { throw e.maybeSaved ? SobaError.unsure() : e }
        catch let e as URLError where [.notConnectedToInternet, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed].contains(e.code) { throw e }
        catch { throw SobaError.unsure() }
    }
    /// The words are in the sheet already, so any trouble from here means "look first".
    private func afterSaving(_ work: () async throws -> Void) async throws {
        do { try await work() }
        catch let e as SobaError where e.changed { throw e }
        catch { throw SobaError.unsure(signedOut: (error as? SobaError)?.signedOut == true) }
    }
    private func check(_ area: Area, _ values: Grid) async throws {
        let now = try await backend.read([area])[0]
        for (r, line) in values.enumerated() {
            for (c, v) in line.enumerated() where now.at(r + 1, c + 1) != v {
                throw SobaError(text: say("The sheet shows something else in that box. Take another look."), changed: true)
            }
        }
    }
    private func need(_ text: String, _ message: String) throws -> String {
        let t = text.trimmed.replacingOccurrences(of: "\r\n", with: "\n")
        guard !t.isEmpty else { throw SobaError(text: message) }
        guard t.count <= 20000 else { throw SobaError(text: say("That’s too long for one box.")) }
        return t
    }
}
