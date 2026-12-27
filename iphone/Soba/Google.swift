import AuthenticationServices
import CryptoKit
import Foundation
import Security

/// Talks to the Google Sheets API with the signed-in person's own access.
struct GoogleSheets: Backend {
    let sheetID: String
    let auth: GoogleAuth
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

    static func escape(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.intersection(CharacterSet(charactersIn: "\u{0}"..."\u{7f}"))) ?? s
    }

    private func send(_ method: String, _ url: String, _ body: Data? = nil) async throws -> Data {
        for attempt in 0...1 {
            var r = URLRequest(url: URL(string: url)!, timeoutInterval: 25)
            r.httpMethod = method
            r.httpBody = body
            r.setValue("Bearer \(try await auth.token(fresh: attempt == 1))", forHTTPHeaderField: "Authorization")
            if body != nil { r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
            let (data, response) = try await URLSession.shared.data(for: r)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            if code == 200 { return data }
            if code == 401, attempt == 0 { continue }
            throw SobaError(text: Self.words(code), signedOut: code == 401, maybeSaved: method != "GET" && code >= 500, noTab: method == "GET" && code == 400)
        }
        throw SobaError(text: Self.words(401), signedOut: true)
    }
    private static func words(_ code: Int) -> String {
        switch code {
        case 401: say("Please sign in again.")
        case 403: say("This Google account can’t open the Soba sheet.")
        case 404: say("The Soba sheet wasn’t found.")
        case 429: say("Google needs a short break. Try again in a minute.")
        default: say("Google Sheets didn’t answer (\(code)). Please try again.")
        }
    }
}

/// Google sign-in in Apple's own secure browser window. No password ever reaches the app.
actor GoogleAuth {
    static let scope = "https://www.googleapis.com/auth/spreadsheets"
    let clientID: String
    private var access: (token: String, until: Date)?
    private var renewing: Task<String, Error>?

    init(clientID: String) { self.clientID = clientID }

    nonisolated var ready: Bool { clientID.hasSuffix(".apps.googleusercontent.com") }
    nonisolated var scheme: String { clientID.split(separator: ".").reversed().joined(separator: ".") }
    nonisolated var signedIn: Bool { Keychain.read() != nil }

    @MainActor func signIn() async throws {
        let verifier = Self.random(48), state = Self.random(24)
        let redirect = "\(scheme):/oauth2redirect"
        var c = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        c.queryItems = ["client_id": clientID, "redirect_uri": redirect, "response_type": "code", "scope": Self.scope,
                        "state": state, "code_challenge": Self.challenge(verifier), "code_challenge_method": "S256",
                        "prompt": "select_account"] // Always ask which Google account to use.
            .map { URLQueryItem(name: $0.key, value: $0.value) }
        let back = try await Browser().open(c.url!, scheme: scheme)
        let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ n: String) -> String? { items.first { $0.name == n }?.value }
        guard value("state") == state, let code = value("code") else { throw SobaError(text: say("Google sign-in didn’t finish. Please try again.")) }
        try await exchange(["code": code, "code_verifier": verifier, "redirect_uri": redirect, "grant_type": "authorization_code"])
    }

    func token(fresh: Bool) async throws -> String {
        if !fresh, let access, access.until > Date() { return access.token }
        if let renewing { return try await renewing.value }
        guard let refresh = Keychain.read() else { throw SobaError(text: say("Please sign in."), signedOut: true) }
        let job = Task { () throws -> String in
            try await self.exchange(["refresh_token": refresh, "grant_type": "refresh_token"])
            return self.access?.token ?? ""
        }
        renewing = job
        defer { renewing = nil }
        return try await job.value
    }

    /// Forgets the sign-in on this phone only. Google's “revoke” would end it for every phone and browser that uses Soba, so it isn't used here. (Tofu found that.)
    func signOut() async {
        Keychain.save(nil)
        access = nil
    }

    private func exchange(_ fields: [String: String]) async throws {
        struct Reply: Decodable { var access_token: String; var expires_in: Double; var refresh_token: String?; var scope: String? }
        struct Problem: Decodable { var error: String }
        var r = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!, timeoutInterval: 25)
        r.httpMethod = "POST"
        r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        r.httpBody = Data(fields.merging(["client_id": clientID]) { a, _ in a }
            .map { "\($0.key)=\(GoogleSheets.escape($0.value))" }.joined(separator: "&").utf8)
        let (data, response) = try await URLSession.shared.data(for: r)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let expired = (try? JSONDecoder().decode(Problem.self, from: data))?.error == "invalid_grant"
            if expired { Keychain.save(nil); access = nil }
            throw SobaError(text: expired ? say("Please sign in again.") : say("Google sign-in isn’t answering. Please try again."), signedOut: expired)
        }
        let reply = try JSONDecoder().decode(Reply.self, from: data)
        if let scope = reply.scope, !scope.split(separator: " ").contains(Substring(Self.scope)) {
            throw SobaError(text: say("Please tick the Google Sheets box when you sign in."), signedOut: true)
        }
        if let refresh = reply.refresh_token, !Keychain.save(refresh) { throw SobaError(text: say("This phone couldn’t save the sign-in.")) }
        access = (reply.access_token, Date().addingTimeInterval(reply.expires_in - 60))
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
