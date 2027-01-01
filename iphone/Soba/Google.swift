import AuthenticationServices
import CryptoKit
import Foundation
import os
import Security

/// Talks to the Google Sheets API with the signed-in person's own access.
struct GoogleSheets: Backend {
    let sheetID: String
    let auth: GoogleAuth
    /// The sign-in this page was opened with. Late work from here never uses another one.
    private let mine: SignIn
    private let drive: Drive
    init(sheetID: String, auth: GoogleAuth) { self.sheetID = sheetID; self.auth = auth; mine = auth.current; drive = Drive(auth: auth, mine: mine) }
    private var base: String { "https://sheets.googleapis.com/v4/spreadsheets/\(sheetID)/values" }

    func read(_ areas: [Area]) async throws -> [Grid] {
        struct Reply: Decodable { struct R: Decodable { var values: [[String]]? }; var valueRanges: [R]? }
        let query = areas.map { "ranges=" + Self.escape($0.a1) }.joined(separator: "&")
        let data = try await send("GET", "\(base):batchGet?\(query)&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE")
        return try JSONDecoder().decode(Reply.self, from: data).valueRanges?.map { $0.values ?? [] } ?? []
    }
    func write(_ area: Area, _ values: Grid) async throws {
        struct Body: Encodable { var range: String; var majorDimension = "ROWS"; var values: Grid }
        _ = try await send("PUT", "\(base)/\(Self.escape(area.a1))?valueInputOption=RAW",
                           JSONEncoder().encode(Body(range: area.a1, values: values)))
    }
    func clear(_ area: Area) async throws {
        _ = try await send("POST", "\(base)/\(Self.escape(area.a1)):clear", Data("{}".utf8))
    }
    func append(under area: Area, _ row: [String]) async throws -> Area {
        struct Body: Encodable { var majorDimension = "ROWS"; var values: Grid }
        struct Reply: Decodable { struct U: Decodable { var updatedRange: String }; var updates: U }
        let data = try await send("POST", "\(base)/\(Self.escape(area.a1)):append?valueInputOption=RAW&insertDataOption=OVERWRITE", JSONEncoder().encode(Body(values: [row])))
        guard let spot = Area(a1: try JSONDecoder().decode(Reply.self, from: data).updates.updatedRange) else { throw SobaError(text: say("Google answered in a new way. Please check the sheet.")) }
        return spot
    }

    func rows(of tab: String) async throws -> Int {
        struct Reply: Decodable { struct S: Decodable { var properties: P }; struct P: Decodable { var title: String; var gridProperties: G? }; struct G: Decodable { var rowCount: Int? }; var sheets: [S]? }
        let data = try await send("GET", "https://sheets.googleapis.com/v4/spreadsheets/\(sheetID)?fields=" + Self.escape("sheets.properties(title,gridProperties.rowCount)"))
        return try JSONDecoder().decode(Reply.self, from: data).sheets?.first { $0.properties.title == tab }?.properties.gridProperties?.rowCount ?? 0
    }

    func bring(_ file: Attached) async throws { try await drive.bring(file) }
    /// All of them at the same time. Does one not get there? The others still do.
    func save(_ files: [Attached]) async throws {
        let no = await withTaskGroup(of: Error?.self) { [drive] all in
            for f in files { all.addTask { do { try await drive.save(f); return nil } catch { return error } } }
            return await all.reduce(nil) { $0 ?? $1 }
        }
        if let no { throw no }
    }
    func photo(_ mark: String) async throws -> Data? { try await drive.photo(mark) }

    static func escape(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.intersection(CharacterSet(charactersIn: "\u{0}"..."\u{7f}"))) ?? s
    }

    private func send(_ method: String, _ url: String, _ body: Data? = nil) async throws -> Data {
        for attempt in 0...1 {
            var r = URLRequest(url: URL(string: url)!, timeoutInterval: 25)
            r.httpMethod = method
            r.httpBody = body
            r.setValue("Bearer \(try await auth.token(for: mine, fresh: attempt == 1))", forHTTPHeaderField: "Authorization")
            if body != nil { r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
            let (data, response) = try await URLSession.shared.data(for: r)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            if method == "GET" { try auth.check(mine) } // Read for someone who has left? Then nobody gets to see it.
            if code == 200 { return data }
            if code == 401, attempt == 0 { continue }
            throw Self.no(code, data, reading: method == "GET")
        }
        throw SobaError(text: SobaError.again, signedOut: true)
    }
    /// Google said no. Is it about the sheet itself? Then you can pick another one.
    static func no(_ code: Int, _ data: Data, reading: Bool) -> SobaError {
        struct Said: Decodable { struct No: Decodable { var message: String? }; var error: No? }
        let said = (try? JSONDecoder().decode(Said.self, from: data))?.error?.message ?? ""
        let tab = code == 400 ? said.firstMatch(of: #/Unable to parse range: '?([^'!]+)/#).map { String($0.output.1) } : nil
        return SobaError(text: tab.map { say("We can’t find the \($0) tab here. Is this your Soba? If you gave the tab a new name, change it back.") } ?? words(code, reading: reading),
                         signedOut: code == 401, maybeSaved: !reading && code >= 500, noTab: reading && code == 400, wrongSheet: reading && (tab != nil || code == 403 || code == 404))
    }
    private static func words(_ code: Int, reading: Bool) -> String {
        switch code {
        case 401: SobaError.again
        // Not picked yet, gone, or not shared with you any more. Google may say the same for all of them.
        case 403 where reading, 404 where reading: say("Soba only opens a sheet you picked. Please pick yours once. Not in the list? Then try another Google account.")
        case 403: say("You can look at this sheet, but not write in it. Ask the owner to let you edit.")
        case 404: say("The Soba sheet wasn’t found.")
        case 429: say("Google needs a short break. Try again in a minute.")
        default: say("Google Sheets didn’t answer (\(code)). Please try again.")
        }
    }
}

/// One person's visit, from sign-in to sign-out. It holds nothing: it only tells two visits apart.
final class SignIn: Sendable {}

/// Google sign-in in Apple's own secure browser window. No password ever reaches the app.
actor GoogleAuth {
    /// The light kind of access: only the sheet you pick, nothing else in your Drive.
    static let scope = "https://www.googleapis.com/auth/drive.file"
    /// Older versions of this app asked for all your sheets. Such a sign-in goes on until it ends.
    private static let old = "https://www.googleapis.com/auth/spreadsheets"
    let clientID: String
    private var access: (token: String, until: Date)?
    private var renewing: Task<String, Error>?
    private let visit = OSAllocatedUnfairLock(initialState: SignIn())
    nonisolated var current: SignIn { visit.withLock { $0 } }
    /// From here on, everything that began before is over: it gets no access, and a late answer from Google changes nothing.
    private func turnThePage() {
        visit.withLock { $0 = SignIn() }
        access = nil; renewing?.cancel(); renewing = nil
    }
    nonisolated func check(_ mine: SignIn) throws {
        guard mine === current else { throw SobaError(text: SobaError.again, signedOut: true) }
    }

    init(clientID: String) { self.clientID = clientID }

    nonisolated var ready: Bool { clientID.hasSuffix(".apps.googleusercontent.com") }
    nonisolated var scheme: String { clientID.split(separator: ".").reversed().joined(separator: ".") }
    nonisolated var signedIn: Bool { Keychain.read() != nil }
    nonisolated private var redirect: String { "\(scheme):/oauth2redirect" }

    /// `picking`: Google also shows your sheets, in the same window. Gives the ID of the one you pick.
    @MainActor func signIn(picking: Bool) async throws -> String? {
        await turnThePage()
        let verifier = Self.random(48), state = Self.random(24)
        let back = try await Browser().open(page(picking: picking, state: state, verifier: verifier), scheme: scheme)
        let answer = try Self.answer(back, state: state, picking: picking)
        try await finish(["code": answer.code, "code_verifier": verifier, "redirect_uri": redirect, "grant_type": "authorization_code"])
        return answer.sheet
    }
    /// The address of Google's own page.
    nonisolated func page(picking: Bool, state: String, verifier: String) -> URL {
        var ask = ["client_id": clientID, "redirect_uri": redirect, "response_type": "code", "scope": Self.scope,
                   "state": state, "code_challenge": Self.challenge(verifier), "code_challenge_method": "S256",
                   "prompt": "select_account"] // Always ask which Google account to use.
        if picking { ask["prompt"] = "consent"; ask["trigger_onepick"] = "true"; ask["mimetypes"] = "application/vnd.google-apps.spreadsheet" } // The list of your sheets only comes with “consent”.
        var c = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        c.queryItems = ask.map { URLQueryItem(name: $0.key, value: $0.value) }
        return c.url!
    }
    /// What Google sends back. Without our own `state` it isn't an answer to us, so nothing in it counts.
    static func answer(_ back: URL, state: String, picking: Bool) throws -> (code: String, sheet: String?) {
        let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ n: String) -> String? { items.first { $0.name == n }?.value }
        let mine = value("state") == state
        if mine, value("error") == "access_denied" { throw CancellationError() } // You tapped “Cancel” in there.
        guard mine, let code = value("code") else { throw SobaError(text: say("Google sign-in didn’t finish. Please try again.")) }
        guard picking else { return (code, nil) }
        let sheet = (value("picked_file_ids") ?? "").prefix { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") } // With more than one, there's a comma between them.
        guard !sheet.isEmpty else { throw SobaError(text: say("Google didn’t tell Soba which sheet you picked. Please try again.")) }
        return (code, String(sheet))
    }
    /// The new person is in. Their access, their place in the Keychain and their visit all begin in the same step.
    func finish(_ fields: [String: String]) async throws {
        let mine = current
        let reply = try await ask(fields, for: mine)
        turnThePage()
        // Without a sign-in to keep, the one from before must not stay either.
        guard Keychain.save(reply.refresh_token), reply.refresh_token != nil else { Keychain.save(nil); throw SobaError(text: say("This phone couldn’t save the sign-in.")) }
        keep(reply)
    }

    func token(for mine: SignIn, fresh: Bool) async throws -> String {
        try check(mine)
        if !fresh, let access, access.until > Date() { return access.token }
        let job: Task<String, Error>
        if let renewing { job = renewing } else {
            guard let refresh = Keychain.read() else { throw SobaError(text: say("Please sign in."), signedOut: true) }
            job = Task { try await self.renew(refresh, for: mine) }
            renewing = job
        }
        defer { if mine === current, renewing == job { renewing = nil } }
        let answer = await job.result
        try check(mine) // Someone signed out while Google was thinking.
        return try answer.get()
    }
    private func renew(_ refresh: String, for mine: SignIn) async throws -> String {
        let reply = try await ask(["refresh_token": refresh, "grant_type": "refresh_token"], for: mine)
        if let new = reply.refresh_token, !Keychain.save(new) { throw SobaError(text: say("This phone couldn’t save the sign-in.")) }
        keep(reply)
        return reply.access_token
    }

    /// Forgets the sign-in on this phone only. Google's “revoke” would end it for every phone and browser that uses Soba, so it isn't used here. (Tofu found that.)
    func signOut() {
        turnThePage()
        Keychain.save(nil)
    }

    private struct Reply: Decodable { var access_token: String; var expires_in: Double; var refresh_token: String?; var scope: String? }
    private func keep(_ reply: Reply) { access = (reply.access_token, Date().addingTimeInterval(reply.expires_in - 60)) }
    /// Asks Google. After the answer, nothing is written down for a visit that is over.
    private func ask(_ fields: [String: String], for mine: SignIn) async throws -> Reply {
        struct Problem: Decodable { var error: String }
        var r = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!, timeoutInterval: 25)
        r.httpMethod = "POST"
        r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        r.httpBody = Data(fields.merging(["client_id": clientID]) { a, _ in a }
            .map { "\($0.key)=\(GoogleSheets.escape($0.value))" }.joined(separator: "&").utf8)
        let (data, response) = try await URLSession.shared.data(for: r)
        try check(mine)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let expired = (try? JSONDecoder().decode(Problem.self, from: data))?.error == "invalid_grant"
            if expired { Keychain.save(nil); access = nil }
            throw SobaError(text: expired ? SobaError.again : say("Google sign-in isn’t answering. Please try again."), signedOut: expired)
        }
        let reply = try JSONDecoder().decode(Reply.self, from: data)
        if let scope = reply.scope, Set(scope.split(separator: " ").map(String.init)).isDisjoint(with: [Self.scope, Self.old]) {
            throw SobaError(text: say("Please tick the box for the files you pick when you sign in."), signedOut: true)
        }
        return reply
    }

    static func random(_ count: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: count)
        precondition(SecRandomCopyBytes(kSecRandomDefault, count, &bytes) == errSecSuccess)
        return web(Data(bytes))
    }
    static func challenge(_ verifier: String) -> String { web(Data(SHA256.hash(data: Data(verifier.utf8)))) }
    private static func web(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

@MainActor private final class Browser: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    func open(_ url: URL, scheme: String) async throws -> URL {
        try await withCheckedThrowingContinuation { done in
            let s = ASWebAuthenticationSession(url: url, callback: .customScheme(scheme)) { [self] back, error in
                session = nil
                if let back { done.resume(returning: back) }
                else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin { done.resume(throwing: CancellationError()) }
                else { done.resume(throwing: SobaError(text: say("Google sign-in couldn’t open. Please try again."))) }
            }
            s.presentationContextProvider = self
            session = s
            s.start()
        }
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }
}

/// The sign-in stays in this phone's Keychain. It is never backed up to another device.
enum Keychain {
    private static let query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: Bundle.main.bundleIdentifier ?? "soba", kSecAttrAccount: "google"]

    /// Soba may look at the sheet while the phone is locked, but only after you unlocked it once since it was turned on.
    private static let open = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    /// Gives a sign-in from an older version the same rule, without touching the sign-in itself.
    static func allowLooks() { SecItemUpdate(query as CFDictionary, [kSecAttrAccessible: open] as CFDictionary) }

    static func read() -> String? {
        var out: CFTypeRef?
        let q = query.merging([kSecReturnData: true]) { a, _ in a }
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    @discardableResult static func save(_ value: String?) -> Bool {
        SecItemDelete(query as CFDictionary)
        guard let value else { return true }
        let q = query.merging([kSecValueData: Data(value.utf8), kSecAttrAccessible: open]) { a, _ in a }
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
}
