import Foundation

/// Brings photos and files into the folder “Soba files” in your own Google Drive. Soba never changes who can open them: Google Drive decides that.
/// The browser has the same rules: web/js/google.js.
@MainActor final class Drive {
    private let auth: GoogleAuth, mine: SignIn
    /// The folder's ID. Two files at the same time look for it together, so there's only one folder.
    private var home: Task<String, Error>?
    /// When it looked for the folder, and how many seconds that's good for.
    private var looked = Date.distantPast
    static var calm: TimeInterval = 60
    nonisolated init(auth: GoogleAuth, mine: SignIn) { self.auth = auth; self.mine = mine }

    private static let google = "https://www.googleapis.com"
    /// Google takes a big file in pieces of this size, or in more of them at once. Only the last one may be smaller.
    static let piece = 256 * 1024
    /// And a file with more than 5 MB never goes up together with its name, says Google.
    static let big = 5_000_000

    /// Brings a file on its way the moment you pick it: all of it but the last piece. So it's no file in your Drive yet. It becomes one when you tap Send, and never if you don't.
    /// Its number comes first. So its link is known already, and it never gets there twice.
    func bring(_ file: Attached) async throws {
        if file.mark == nil { file.mark = try await ask("GET", "/drive/v3/files/generateIds?count=1&space=drive&type=files").said.ids?.first }
        guard file.mark != nil else { throw Self.notSaved() }
        file.way = nil
        let most = (file.data.count - 1) / Self.piece * Self.piece
        guard most > 0 else { return } // It's only one small piece, and that one goes with your words.
        do {
            guard let way = try await start(file) else { return }
            let there = try await put(way, file, 0..<most, loud: true).header("Range").split(separator: "-").last.flatMap { Int($0) }
            if let there { file.got = there + 1; file.way = way } // So much is there, says Google.
        } catch let e where Self.maybeLater(e) {} // The pieces didn't get there? No problem: then the whole file goes with your words.
    }

    /// You tapped Send: the last piece goes up, and now it's a file in your own Drive.
    func save(_ file: Attached) async throws {
        guard !file.saved else { return }
        let all = file.data.count
        if let way = file.way {
            // No net right now? Then the way stays good, and next time only this last piece has to go.
            do { file.saved = try await last(file) { try await put(way, file, file.got..<all) }.said.id != nil } catch let e as SobaError where e.code != nil {}
            if file.saved { return }
            file.way = nil // Google said no to it, so the whole file goes up.
        }
        do {
            if all > Self.big, let way = try await start(file) { file.saved = try await last(file) { try await put(way, file, 0..<all) }.said.id != nil }
            if !file.saved {
                let cut = "soba-\(UUID().uuidString)"
                _ = try await inFolder(file) { about in
                    let body = Data("--\(cut)\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".utf8) + about + Data("\r\n--\(cut)\r\nContent-Type: \(file.type)\r\n\r\n".utf8) + file.data + Data("\r\n--\(cut)--".utf8)
                    return try await self.last(file) { try await self.ask("POST", "/upload/drive/v3/files?uploadType=multipart&fields=id", body, ["Content-Type": "multipart/related; boundary=\(cut)"], wait: 60) }
                }
            }
        } catch let e as SobaError where e.code == 409 {} // It's there already, and only the answer got lost.
        file.saved = true
    }

    /// This one makes it a file in your Drive. The net breaks right then? Then it may be there, and nobody knows yet.
    private func last(_ file: Attached, _ work: () async throws -> Answer) async throws -> Answer {
        do { return try await work() } catch {
            if (error as? URLError)?.nothingSent == false || (error as? SobaError)?.code ?? 0 >= 500 { file.maybe = true }
            throw error
        }
    }

    /// A photo that Soba saved, to look at. Nil for everything else: Google shows Soba only its own files and the ones you picked, and a very big one would take too long.
    func photo(_ mark: String) async throws -> Data? {
        let one = "/drive/v3/files/\(mark)"
        do {
            let about = try await ask("GET", one + "?fields=mimeType,size,trashed").said
            guard about.trashed != true, about.mimeType?.hasPrefix("image/") == true, about.mimeType?.hasPrefix("image/svg") == false, let size = about.size.flatMap({ Int($0) }), size <= Shelf.biggest else { return nil }
            return try await ask("GET", one + "?alt=media", wait: 60).data
        } catch let e as SobaError where e.code == 403 || e.code == 404 { return nil } // Not Soba's file, or gone. Any other “no” may be over in a moment.
    }

    /// Tells Google about a file, and gets a way that is only for this one. Nil when Google's answer is odd.
    private func start(_ file: Attached) async throws -> URL? {
        let way = try await inFolder(file) { about in
            try await self.ask("POST", "/upload/drive/v3/files?uploadType=resumable&fields=id", about,
                               ["Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": file.type, "X-Upload-Content-Length": "\(file.data.count)"])
        }.header("Location")
        return way.hasPrefix(Self.google + "/upload/") ? URL(string: way) : nil
    }
    /// Does something with a file in the folder “Soba files”. Someone deleted the folder? Then the next try makes a new one.
    /// After a minute it looks again. Did you put the folder in the trash meanwhile? A new photo in there would be gone with it after 30 days.
    private func inFolder(_ file: Attached, _ work: (Data) async throws -> Answer) async throws -> Answer {
        struct About: Encodable { var id: String, name: String, parents: [String] }
        let before = home, look: Task<String, Error>
        if let before, abs(looked.timeIntervalSinceNow) <= Self.calm { look = before } else { look = Task { try await folder(before) }; looked = .now }
        home = look
        var id: String?
        do {
            id = try await look.value
            return try await work(JSONEncoder().encode(About(id: file.mark ?? "", name: file.name, parents: [id ?? ""])))
        } catch {
            if id == nil || (error as? SobaError)?.code == 404, home == look { home = nil }
            throw error
        }
    }
    /// Finds the folder, or makes it. Its hidden mark is only for Soba, so you can give it any name you like.
    private func folder(_ before: Task<String, Error>?) async throws -> String {
        // The one from a while ago is still good when Google says for sure that it isn't in the trash.
        if let known = try? await before?.value {
            do { if try await ask("GET", "/drive/v3/files/\(known)?fields=trashed").said.trashed == false { return known } } catch let e as SobaError where e.code == 404 {}
        }
        struct New: Encodable { var name = "Soba files", mimeType = Drive.kind, appProperties = ["soba": "files"] }
        let q = "mimeType='\(Self.kind)' and trashed=false and 'me' in owners and appProperties has { key='soba' and value='files' }"
        if let id = try await ask("GET", "/drive/v3/files?q=\(GoogleSheets.escape(q))&fields=\(GoogleSheets.escape("files(id)"))&pageSize=1").said.files?.first?.id { return id }
        guard let id = try await ask("POST", "/drive/v3/files?fields=id", JSONEncoder().encode(New()), ["Content-Type": "application/json"]).said.id else { throw Self.notSaved() }
        return id
    }
    private nonisolated static let kind = "application/vnd.google-apps.folder"

    // MARK: Google's answers

    private struct Answer {
        struct Said: Decodable { struct One: Decodable { var id: String? }; var id: String?, ids: [String]?, files: [One]?, mimeType: String?, size: String?, trashed: Bool? }
        var said: Said, data: Data, response: HTTPURLResponse
        func header(_ name: String) -> String { response.value(forHTTPHeaderField: name) ?? "" }
    }
    /// Brings a part of a file. This way is only for that one file, so it needs no key. Google's answer 308 means: I have this part, go on.
    private func put(_ way: URL, _ file: Attached, _ part: Range<Int>, loud: Bool = false) async throws -> Answer {
        var r = URLRequest(url: way, timeoutInterval: 60) // So long without any news.
        r.httpMethod = "PUT"
        r.setValue(file.type, forHTTPHeaderField: "Content-Type")
        r.setValue("bytes \(part.lowerBound)-\(part.upperBound - 1)/\(file.data.count)", forHTTPHeaderField: "Content-Range")
        return try await send(r, file.data.subdata(in: part), loud ? Ear { [weak file] part in Task { @MainActor in file?.moved(part) } } : nil)
    }
    private func ask(_ method: String, _ path: String, _ body: Data? = nil, _ headers: [String: String] = [:], wait: TimeInterval = 25) async throws -> Answer {
        for attempt in 0...1 {
            var r = URLRequest(url: URL(string: Self.google + path)!, timeoutInterval: wait)
            r.httpMethod = method
            for (name, value) in headers { r.setValue(value, forHTTPHeaderField: name) }
            r.setValue("Bearer \(try await auth.token(for: mine, fresh: attempt == 1))", forHTTPHeaderField: "Authorization")
            do { return try await send(r, body) } catch let e as SobaError where e.code == 401 && attempt == 0 {}
        }
        throw SobaError(text: SobaError.again, signedOut: true)
    }
    private func send(_ r: URLRequest, _ body: Data?, _ ear: Ear? = nil) async throws -> Answer {
        var r = r
        r.httpBody = body
        let (data, response) = try await URLSession.shared.data(for: r, delegate: ear)
        try auth.check(mine) // You signed out meanwhile? Then nothing goes on.
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) || response.statusCode == 308 else { throw Self.no((response as? HTTPURLResponse)?.statusCode ?? 0, data) }
        return Answer(said: (try? JSONDecoder().decode(Answer.Said.self, from: data)) ?? .init(), data: data, response: response)
    }

    /// Google Drive has its own kinds of “no”, and none of them is about your sheet. So nothing closes here.
    static func no(_ code: Int, _ data: Data) -> SobaError {
        struct Said: Decodable { struct Why: Decodable { var reason: String? }; struct No: Decodable { var errors: [Why]?, details: [Why]? }; var error: No? }
        let no = (try? JSONDecoder().decode(Said.self, from: data))?.error, why = Set(((no?.errors ?? []) + (no?.details ?? [])).compactMap(\.reason))
        if why.contains("storageQuotaExceeded") { return SobaError(text: say("Your Google Drive is full. Make some room, then try again.")) }
        // A sign-in from an older version of this app was only for sheets.
        if code == 403, !why.isDisjoint(with: ["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]) { return SobaError(text: say("Photos and files need a new sign-in, just once. Sign out under More, then sign in again.")) }
        return notSaved(code)
    }
    private static func notSaved(_ code: Int? = nil) -> SobaError { SobaError(text: say("Your file isn’t saved yet. Please try again."), code: code) }
    /// No net, or a “no” that may be over in a moment.
    private static func maybeLater(_ e: Error) -> Bool { e is URLError || (e as? SobaError)?.code != nil }
}

/// Hears how much of a file is up.
private final class Ear: NSObject, URLSessionTaskDelegate {
    private let moved: @Sendable (Double) -> Void
    init(_ moved: @escaping @Sendable (Double) -> Void) { self.moved = moved }
    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend all: Int64) {
        if all > 0 { moved(Double(totalBytesSent) / Double(all)) }
    }
}
