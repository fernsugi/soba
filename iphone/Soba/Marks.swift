import Foundation

/// One piece of a text and how it looks: “**Hi**” is “Hi” in bold.
struct Mark: Equatable {
    var words = ""
    var bold = false, slanted = false, gone = false, code = false, soft = false, big = false
    /// The small “(site)” behind the name of a link, so nobody is led astray.
    var site = false
    var url: URL?
}

/// What stands together on the page. A list line and a quote get a row of their own, so a long line goes on under its words and not under the dot.
struct Row: Equatable {
    /// “• ”, “1. ” or “✅ ”, with the space in front for a list inside a list. Plain lines and quotes have none.
    var sign = Mark()
    /// The longest sign of the same list, so all words start at the same place.
    var wide = ""
    /// The row before belongs to the list, too. So there is a little air in between.
    var next = false
    var quote = false
    var marks: [Mark] = []
    var plain: Bool { sign.words.isEmpty && !quote }
}

/// A small Markdown reader. Helpers like to write **bold**, lists and [links](https://…), and Soba shows them the way they're meant.
/// The browser version has the same one, web/js/marks.js. Both follow the same examples: web/tests/markdown.json. Changed something here? Change it there, too.
/// Everything in here counts letters like the browser does (UTF-16), so both cut a text in the same places.
struct Marks {
    /// `heads`: a short line that ends with “:” is a small heading. `cut`: the end is missing, so what's still open ends there.
    /// `exact`: only addresses count, and every sign stays. That's for a message you send: you see what the other person gets.
    static func read(_ text: String, heads: Bool = false, cut: Bool = false, exact: Bool = false) -> [Mark] {
        var m = Marks(heads: heads, cut: cut, exact: exact)
        m.all(text)
        return m.tidy()
    }
    /// Only the words, for a title or a small line.
    static func bare(_ text: String) -> String { read(text).filter { !$0.site }.map(\.words).joined() }

    private let heads: Bool, cut: Bool, exact: Bool
    private var bits: [Mark] = [], open: [String: Int] = [:], first = true

    private init(heads: Bool, cut: Bool, exact: Bool) { self.heads = heads; self.cut = cut; self.exact = exact }

    // MARK: what the signs look like

    private static func find(_ pattern: String, _ how: NSRegularExpression.Options = []) -> NSRegularExpression { try! NSRegularExpression(pattern: pattern, options: how) }
    private static let word = #"\p{L}\p{M}\p{N}"#
    /// In these languages a word may touch the next one, like in “이건 *중요*해요”.
    private static let touches = #"\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}"#
    private static let letter = find("[\(word)]")
    /// A letter or number in every other language. So “5*3*2” and “it`s” stay as they are.
    private static let near = find("(?![\(touches)])[\(word)]")
    /// Slanted words start and end like words do. So “^_^” and “*.txt” stay as they are.
    private static let starts = find(#"[*_~`\[]*[\p{L}\p{N}\p{Cs}\p{RI}\p{Extended_Pictographic}\p{Ps}\p{Pi}\p{Sc}"'+…]"#)
    private static let ends = find(#"[\p{L}\p{M}\p{N}\p{Cs}\p{RI}\p{Extended_Pictographic}\p{Pe}\p{Pf}\p{Sc}"'+.,:;!?…%。、！？][*_~`]*$"#)
    private static let place = #"https?://[^\s<>"“”„«»「」、。]+"#
    private static let address = find(place)
    /// One after the other: a little face like (*^_^*), a sign with “\” in front, code, a link with a name, an address, and stars, lines or waves around words.
    private static let sign = find(#"[(（](?!`|\*\*[^*]{1,9}\*\*[)）])(?:[^\s()（）\p{L}\p{N}]|[\p{L}\p{N}](?![\p{L}\p{N}])){2,12}[)）]|\\[!-/:-@\[-`{-~]|`+|!?\[|<?"# + place + #"|\*+|_+|~~+"#)
    private static let named = find(#"!?\[((?:[^\[\]\\]|\\.|\[[^\[\]]*\])*)\]\(\s*<?([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)"#)
    private static let mail = find(#"^mailto:([^?]+)"#, .caseInsensitive), http = find("^https?://", .caseInsensitive), looksLikeOne = find(#"^(?:https?:|www\.)"#, .caseInsensitive)
    private static let front = find(#"^(?:https?://)?(?:www\.)?"#), pathOnly = find(#"^(?:[/?#:][\p{L}\p{M}\p{N}/?#:@!$&'*+,;=.~%_-]*)?\z"#), faceEnds = find(#"^[^(\[（]{0,6}[)）]"#)
    private static let cutLink = find(#"!?\[([^\[\]\n]*)\]\([^()\s]*…$"#)
    private static let fence = find(#"^\s*```+[^`]*$"#), rule = find(#"^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,})$"#), quote = find(#"^\s*(?:>\s*)*>(?:\s+|$)"#), title = find(#"^\s{0,3}(#{1,6})\s+(?=\S)"#), titleEnd = find(#"\s#+$"#)
    private static let item = find(#"^(\s*)(?:([-*])\s+(?:\[([ xX])\]\s+)?|[0-9]{1,3}[.)]\s+)(?=\S)"#), noHead = find("^[•\\-–*0-9]")
    private static let side = find(#"(?<!\\)\|"#), newLine = find(#"<br ?/?>"#, .caseInsensitive), dash = find("^:?-+:?$"), onlyDashes = find(#"^[\s|:-]+$"#)

    private static func has(_ what: NSRegularExpression, _ s: String) -> Bool { what.firstMatch(in: s, range: NSRange(location: 0, length: s.utf16.count)) != nil }
    /// The words without what was found.
    private static func off(_ what: NSRegularExpression, _ s: String, _ instead: String = "") -> String { what.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: s.utf16.count), withTemplate: instead) }
    private static func trim(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// A real web address. Never anything that could run in the app.
    private static func web(_ s: String) -> URL? {
        guard has(http, s), let url = URL(string: s), url.host()?.isEmpty == false else { return nil }
        return url
    }
    /// An address without the dot, bracket or star that belongs to the sentence. “…/wiki/Soba_(food)” keeps its own bracket.
    private func trimmed(_ s: String) -> String {
        var s = s
        for sign in ["**", "~~"] where open[sign] != nil { if let r = s.range(of: sign) { s = String(s[..<r.lowerBound]) } }
        let extra = open.isEmpty ? ".,;:!?'’)]`" : ".,;:!?'’)]`*_~"
        var end = s.endIndex
        while end > s.startIndex, extra.contains(s[s.index(before: end)]) { end = s.index(before: end) }
        if s.contains("("), let r = s.range(of: ")", range: end..<s.endIndex) { end = r.upperBound }
        return String(s[..<end])
    }
    /// The boxes in one line of a table.
    private static func boxes(_ line: String) -> [String] {
        var s = trim(line)
        if s.hasPrefix("|") { s.removeFirst() }
        if s.hasSuffix("|"), !s.hasSuffix("\\|") { s.removeLast() }
        return off(side, s, "\u{0}").components(separatedBy: "\u{0}").map { box in
            let all = off(newLine, box, "\u{0}").components(separatedBy: "\u{0}").map(trim).filter { !$0.isEmpty }.joined(separator: ", ")
            return all.isEmpty ? "–" : all
        }
    }
    /// The line of dashes under the names in a table.
    private static func dashes(_ names: String, _ line: String?) -> Bool {
        guard let line, line.contains("|"), names.contains("|"), has(onlyDashes, line) else { return false }
        let all = boxes(line)
        return all.allSatisfy { has(dash, $0) } && all.count == boxes(names).count
    }

    // MARK: pieces

    private mutating func put(_ words: String, _ look: Mark = Mark()) {
        guard !words.isEmpty else { return }
        var bit = look
        bit.words = words
        bits.append(bit)
    }
    /// Everything since the opening sign gets the look, and both signs go away.
    private mutating func shut(_ sign: String) {
        guard let from = open.removeValue(forKey: sign) else { return }
        bits[from].words = ""
        for i in bits.indices.dropFirst(from + 1) {
            if sign == "~~" { bits[i].gone = true; continue }
            if sign.count != 2 { bits[i].slanted = true }
            if sign.count != 1 { bits[i].bold = true }
        }
    }
    /// The real place stands behind the name. Another address as the name? Then you see the real one. Only the address alone needs no place behind it: “bad.example (bank.example)” does.
    private mutating func link(_ name: String, _ address: String, _ url: URL, _ look: Mark) {
        let host = url.host(percentEncoded: false)?.lowercased() ?? "", site = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host, start = Self.off(Self.front, name.lowercased())
        let told = start.hasPrefix(site) && Self.has(Self.pathOnly, String(start.dropFirst(site.count))), fake = !told && Self.has(Self.looksLikeOne, name), plain = name.isEmpty || fake
        var look = look
        look.url = url
        put(plain ? address : name, look)
        look.url = nil; look.soft = true; look.site = true
        if plain ? url.user()?.isEmpty == false : !told { put(" (\(site))", look) }
    }
    /// The words of one line. `last`: here the text was cut off.
    private mutating func read(_ words: String, _ look: Mark, _ last: Bool) {
        let s = words as NSString, end = s.length, signs = exact ? Self.address : Self.sign
        func part(_ from: Int, _ to: Int) -> String { from < to ? s.substring(with: NSRange(location: from, length: to - from)) : "" }
        func fits(_ what: NSRegularExpression, _ from: Int, _ to: Int) -> Bool { from >= 0 && from < to && to <= end && what.firstMatch(in: words, options: .anchored, range: NSRange(location: from, length: to - from)) != nil }
        func near(_ i: Int) -> Bool { fits(Self.near, i, i + 1) }
        func empty(_ i: Int) -> Bool { i < 0 || i >= end || Self.trim(part(i, i + 1)).isEmpty }
        var at = 0
        while true {
            let m = signs.firstMatch(in: words, range: NSRange(location: at, length: end - at)), start = m?.range.location ?? end
            put(part(at, start), look)
            guard let m else { return }
            let sign = s.substring(with: m.range), c = sign.first!, n = m.range.length
            at = start + n
            switch c {
            case "(", "（": put(sign, look)
            case "\\": put(start > 0 && part(start - 1, start) == "¯" ? sign : String(sign.dropFirst()), look) // “¯\_(ツ)_/¯” keeps its arm.
            case "`":
                var stop = at
                while true { // The same number of signs ends it, not more.
                    let r = s.range(of: sign, options: .literal, range: NSRange(location: stop, length: end - stop))
                    guard r.location != NSNotFound else { stop = last ? end : -1; break }
                    stop = r.location
                    guard stop + n < end, s.character(at: stop + n) == 96 else { break }
                    stop += n
                    while stop < end, s.character(at: stop) == 96 { stop += 1 }
                }
                let inside = part(at, stop)
                if Self.trim(inside).isEmpty || (near(start - 1) && near(at)) || Self.has(Self.faceEnds, inside) { put(sign, look); continue } // “it`s”, and “( ´∀`)” is a face, too.
                var code = look
                code.code = true
                put(inside, code)
                at = min(stop + n, end)
            case "!", "[":
                guard let all = Self.named.firstMatch(in: words, options: .anchored, range: NSRange(location: start, length: end - start)) else { put(sign, look); continue }
                let to = s.substring(with: all.range(at: 2)), label = Self.trim(Self.bare(s.substring(with: all.range(at: 1))))
                if let m = Self.mail.firstMatch(in: to, range: NSRange(location: 0, length: to.utf16.count)) {
                    let mail = (to as NSString).substring(with: m.range(at: 1))
                    put(label.isEmpty || label == mail ? mail : "\(label) (\(mail))", look)
                } else if let url = Self.web(to) { link(c == "!" && !label.isEmpty ? "🖼️ \(label)" : label, to, url, look) } // A picture is only a link. Nothing is loaded from other places.
                else { put(sign, look); continue }
                at = start + all.range.length
            case "h", "<":
                let framed = c == "<" && at < end && s.character(at: at) == 62, plain = c == "<" ? String(sign.dropFirst()) : sign, address = framed ? plain : trimmed(plain)
                if c == "<", !framed { put("<", look) }
                if let url = Self.web(address) { link("", address, url, look) } else { put(address, look) }
                at = framed ? at + 1 : start + (c == "<" ? 1 : 0) + address.utf16.count
            default:
                let known = sign == "~~" || (c != "~" && n < 4), loose = c == "*" && n > 1 // Two stars are nearly always meant. One star or line can be many things.
                let opens = known && (loose ? !empty(at) && part(at, at + 1) != "/" && !(near(start - 1) && near(at)) : fits(Self.starts, at, min(at + 4, end)) && !(c == "*" ? near(start - 1) : fits(Self.letter, start - 1, start)))
                let closes = loose ? !empty(start - 1) : Self.has(Self.ends, part(max(0, start - 4), start)) && !(c == "*" ? near(at) : c == "_" && fits(Self.letter, at, at + 1))
                let one = String(c), done = !closes ? [] : open[sign] != nil ? [sign] : n == 3 && open[one] != nil && open[one + one] != nil ? [one, one + one] : []
                for sign in done { shut(sign) }
                if !done.isEmpty { continue }
                put(sign, look)
                if opens { open[sign] = bits.count - 1 }
            }
        }
    }

    // MARK: lines

    private mutating func line(_ look: Mark = Mark()) { if !first { put("\n", look) }; first = false }
    private func headed(_ words: String) -> Bool { heads && words.utf16.count < 80 && words.hasSuffix(":") && !Self.has(Self.noHead, words) }
    private mutating func all(_ text: String) {
        let lines = (cut ? Self.off(Self.cutLink, text, "$1…") : text).components(separatedBy: "\n")
        var code = 0, table = false, steps: [Int] = []
        for (i, words) in lines.enumerated() {
            let last = cut && i == lines.count - 1
            if exact { line(); read(words, Mark(bold: headed(words)), false); continue }
            if Self.has(Self.fence, words), code == 0 || Self.trim(words).hasSuffix("```") { code = code == 0 ? 1 : 0; open = [:]; continue }
            if code > 0 { line(Mark(code: code > 1)); put(words, Mark(code: true)); code = 2; continue }
            if table, Self.dashes(lines[i - 1], words) { continue }
            let names = !table && Self.dashes(words, i + 1 < lines.count ? lines[i + 1] : nil)
            table = names || (table && words.contains("|"))
            line()
            if table { // Side by side is too wide for a phone. So each line stays one line: “Tea · 500”.
                for (n, box) in Self.boxes(words).enumerated() { open = [:]; if n > 0 { put(" · ", Mark(soft: true)) }; read(box, Mark(bold: names), last) }
                open = [:]; continue
            }
            if Self.trim(words).isEmpty { open = [:]; continue }
            if Self.has(Self.rule, words) { open = [:]; put("· · ·", Mark(soft: true)); continue }
            var rest = words, look = Mark()
            func found(_ what: NSRegularExpression) -> NSTextCheckingResult? { what.firstMatch(in: rest, range: NSRange(location: 0, length: rest.utf16.count)) }
            func drop(_ m: NSTextCheckingResult) -> String { (rest as NSString).substring(from: m.range.length) }
            if let m = found(Self.quote) { open = [:]; rest = drop(m); look.soft = true; put("▎ ", look) }
            if let m = found(Self.title) {
                look.bold = true; look.big = m.range(at: 1).length < 3; open = [:]
                read(Self.trim(Self.off(Self.titleEnd, Self.trim(drop(m)))), look, last); open = [:]; continue
            }
            if let m = found(Self.item) {
                let s = rest as NSString, space = s.substring(with: m.range(at: 1)), deep = space.replacingOccurrences(of: "\t", with: "    ").utf16.count, box = m.range(at: 3)
                while let step = steps.last, step >= deep { steps.removeLast() }
                open = [:]
                let dot = m.range(at: 2).location == NSNotFound ? s.substring(with: NSRange(location: m.range(at: 1).length, length: m.range.length - m.range(at: 1).length)) : box.location == NSNotFound ? "• " : s.substring(with: box) == " " ? "⬜ " : "✅ "
                put(String(repeating: "\u{2003}", count: steps.count) + dot, look)
                steps.append(deep); rest = drop(m)
            } else if !rest.hasPrefix(" "), !rest.hasPrefix("\t") { steps = [] }
            if headed(words) { look.bold = true }
            read(rest, look, last)
        }
        if cut { for sign in ["***", "**", "___", "__", "~~"] { shut(sign) } }
    }
    private static let listed = find(#"^\x{2003}*(?:[•⬜✅]|[0-9]{1,3}[.)])\s+"#)
    /// The same pieces again, row by row. All plain lines that follow each other stay together, with their empty lines.
    static func rows(_ marks: [Mark]) -> [Row] {
        var lines: [(before: Mark, marks: [Mark])] = [(Mark(), [])]
        for m in marks {
            for (n, part) in m.words.components(separatedBy: "\n").enumerated() {
                var bit = m
                if n > 0 { bit.words = "\n"; lines.append((bit, [])) }
                if !part.isEmpty { bit.words = part; lines[lines.count - 1].marks.append(bit) }
            }
        }
        var rows: [Row] = []
        for var (before, line) in lines {
            if let one = line.first, one.soft, one.words.hasPrefix("▎ ") {
                line[0].words.removeFirst(2)
                if line[0].words.isEmpty { line.removeFirst() }
                before.soft = true
                if rows.last?.quote == true { rows[rows.count - 1].marks += [before] + line } else { rows.append(Row(quote: true, marks: line)) }
                continue
            }
            if let one = line.first, !one.big, !one.code, one.url == nil, let m = listed.firstMatch(in: one.words, range: NSRange(location: 0, length: one.words.utf16.count)) {
                let words = one.words as NSString
                line[0].words = words.substring(from: m.range.length)
                if line[0].words.isEmpty { line.removeFirst() }
                if !line.isEmpty {
                    var sign = one
                    sign.words = words.substring(to: m.range.length)
                    rows.append(Row(sign: sign, next: rows.last?.sign.words.isEmpty == false, marks: line))
                    continue
                }
                line = [one] // Only a sign and no words: that's no list.
            }
            if rows.last?.plain == true { rows[rows.count - 1].marks += [before] + line } else { rows.append(Row(marks: line)) }
        }
        // Each list, and each list inside it, has its own longest sign.
        func deep(_ row: Row) -> Int { row.sign.words.prefix { $0 == "\u{2003}" }.count }
        var from = 0
        while from < rows.count {
            var to = from + 1
            if !rows[from].sign.words.isEmpty { while to < rows.count, rows[to].next { to += 1 } }
            for i in from..<to where !rows[i].sign.words.isEmpty {
                rows[i].wide = rows[from..<to].filter { deep($0) == deep(rows[i]) }.map(\.sign.words).max { $0.count < $1.count } ?? ""
            }
            from = to
        }
        return rows
    }
    /// Pieces that look the same become one.
    private func tidy() -> [Mark] {
        var out: [Mark] = []
        for bit in bits where !bit.words.isEmpty {
            if var before = out.last, bit.url == nil {
                let words = before.words
                before.words = bit.words
                if before == bit { out[out.count - 1].words = words + bit.words; continue }
            }
            out.append(bit)
        }
        return out
    }
}
