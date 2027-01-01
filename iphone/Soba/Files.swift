import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// A photo or a file next to your words. It's only in the open app, never in the phone's memory.
@MainActor @Observable final class Attached: Identifiable {
    enum Step { case going, there, not }
    /// What the phone gives us when it opens one.
    struct Opened: Sendable { var data: Data, type = "application/octet-stream", name: String? = nil, small: UIImage? = nil }

    nonisolated let id = UUID()
    private(set) var name: String
    /// It shows as a small picture. Not one that the phone knows? Then you see its name and its size.
    private(set) var photo: Bool
    private(set) var small: UIImage?
    private(set) var data = Data()
    @ObservationIgnored private(set) var type = ""
    fileprivate(set) var step = Step.going
    /// How much of it is up, from 0 to 1.
    private(set) var part = 0.0
    /// Nil when it's open already.
    @ObservationIgnored private var open: (() async throws -> Opened)?
    @ObservationIgnored fileprivate var job: Task<Void, Never>?

    // Where it is on its way to Google. Drive looks after these.
    @ObservationIgnored var mark: String?
    @ObservationIgnored var way: URL?
    @ObservationIgnored var got = 0
    @ObservationIgnored var saved = false
    @ObservationIgnored var maybe = false
    /// Made-up data has none.
    var link: String? { mark.map { "https://drive.google.com/file/d/\($0)/view" } }
    /// What stands below its name in a note. Its link counts only when it's in your Drive for sure. Nobody knows? Then the note says so.
    func below(going: Bool = false) -> String {
        guard let link else { return "" }
        return saved ? "\n" + link : going || maybe ? "\n" + say("(It may be in “Soba files” in your Drive already.)") : ""
    }

    init(_ name: String, photo: Bool = false, open: @escaping () async throws -> Opened) { self.name = name; self.photo = photo; self.open = open }

    /// The phone opens it when it's its turn. That can take a moment, because some photos are only in iCloud.
    fileprivate func load() async throws {
        guard let open else { return }
        let now = try await open()
        guard now.data.count <= Shelf.biggest else { throw Self.tooBig(name) }
        data = now.data; type = now.type; name = now.name ?? name; small = now.small; photo = now.small != nil
        self.open = nil
    }
    /// In small steps, so the ring isn't drawn a hundred times.
    func moved(_ now: Double) { if now == 0 || now - part > 0.04 { part = now } }

    nonisolated static func tooBig(_ name: String) -> SobaError { SobaError(text: say("\(name) is too big. 10 MB is the most.")) }
    nonisolated static func closed(_ name: String) -> SobaError { SobaError(text: say("Soba can’t open \(name).")) }
}

/// What you picked for one box and didn't send yet. They're on their way to Google the moment you pick them, so Send is fast. But they become files in your own Drive only when you tap it.
/// It lives longer than the box, so it's still there when you come back from Hall. The browser has the same one: web/js/files.js.
@MainActor @Observable final class Shelf {
    nonisolated static let most = 5, biggest = 10 * 1024 * 1024
    private(set) var files: [Attached] = []
    /// You tapped Send, and something is still going up. Until it's there, nothing new comes in and nothing goes out.
    private(set) var busy = false
    /// What the card said when you picked the first one.
    var saw: String?
    /// Counts up when your words and files went out, or came back. You left the card meanwhile and opened it again? Then its box is a new one, and this tells it.
    private(set) var round = 0
    /// One file goes up after the other, so a slow net has only one thing to do.
    @ObservationIgnored private var line: Task<Void, Never>?
    /// The store brings a file on its way. True when it's ready to go out with your words.
    @ObservationIgnored private let bring: (Attached) async -> Bool
    @ObservationIgnored private let tell: (String) -> Void
    init(bring: @escaping (Attached) async -> Bool, tell: @escaping (String) -> Void) { self.bring = bring; self.tell = tell }

    var there: Bool { files.allSatisfy { $0.step == .there } }

    func add(_ list: [Attached], for look: String) {
        for f in list where !busy {
            if files.count >= Self.most { return tell(say("Five at a time, please.")) }
            if files.isEmpty { saw = look }
            files.append(f); up(f)
        }
    }
    func again(_ f: Attached) { if f.step == .not { up(f) } }
    private func up(_ f: Attached) {
        f.step = .going; f.moved(0)
        let before = line
        f.job = Task {
            await before?.value
            guard !Task.isCancelled else { return }
            do { try await f.load() } catch { return Task.isCancelled ? () : drop(f, error) }
            guard !Task.isCancelled else { return }
            f.step = await bring(f) ? .there : .not
        }
        line = f.job
    }
    private func drop(_ f: Attached, _ no: Error) { out(f); tell(Store.words(no)) }
    private func out(_ f: Attached) {
        files.removeAll { $0 === f }
        f.job?.cancel()
        if files.isEmpty { saw = nil }
    }
    func remove(_ f: Attached) {
        out(f)
        // You tapped Send for it, and something didn't get through. Without that it never became a file in your Drive.
        if f.saved { tell(say("\(f.name) is still in “Soba files” in your Drive.")) }
        else if f.maybe { tell(say("\(f.name) may be in “Soba files” in your Drive already.")) }
    }
    /// Waits for all files. The ones that didn't work try again. You take one out meanwhile? Then nobody waits any more.
    func wait() async {
        let all = files.count
        busy = true; defer { busy = false }
        for f in files { again(f) }
        while files.count == all, files.contains(where: { $0.step == .going }) { try? await Task.sleep(for: .milliseconds(50)) }
    }
    /// They go out with your words, and the shelf is empty again.
    func take() -> [Attached] { defer { files = []; saw = nil; round += 1 }; return files }
    /// It didn't work. Nobody has to pick them again.
    func putBack(_ list: [Attached], for look: String) { files = list; saw = list.isEmpty ? nil : look; round += 1 }
    func clear() { for f in files { out(f) } }

    /// Your words with the name and the link of each file. You don't send them after all? Then they're words for a note.
    static func together(_ words: String, _ files: [Attached], sent: Bool = true) -> String {
        let names = files.map { f in "📎 " + f.name.split(whereSeparator: \.isWhitespace).joined(separator: " ") + (sent ? f.link.map { "\n" + $0 } ?? "" : f.below()) }
        return ([words.trimmed] + names).filter(\.filled).joined(separator: "\n")
    }
}

/// A file you sent before, as your sheet has it: “📎 name”, and its link on the next line.
struct SentFile: Identifiable, Hashable {
    var name: String
    /// Nil in the made-up data.
    var link: URL?
    /// Its number in Google Drive.
    var mark: String?
    var id: String { mark ?? name }
}
extension String {
    /// Your words and your files, each for itself. So no long link stands in the middle of your words. With `own`, a file without a link counts, too: that's how it looks in the made-up data. In a real sheet, “📎 Call Mom” is just words.
    func apart(own: Bool = false) -> (words: String, files: [SentFile]) {
        guard contains("📎") else { return (self, []) }
        let lines = components(separatedBy: "\n")
        var words: [String] = [], files: [SentFile] = [], skip = false
        for (i, line) in lines.enumerated() {
            if skip { skip = false; continue }
            guard let name = line.trimmed.wholeMatch(of: #/📎\s*(.+)/#)?.output.1 else { words.append(line); continue }
            let next = i + 1 < lines.count ? lines[i + 1].trimmed : ""
            if let mark = next.wholeMatch(of: #/https://drive\.google\.com/file/d/([A-Za-z0-9_-]+)(?:/\S*)?/#)?.output.1 { files.append(SentFile(name: String(name), link: URL(string: next), mark: String(mark))); skip = true }
            else if own, !next.hasPrefix("http"), name.contains(#/\.[A-Za-z0-9]{2,7}$/#) { files.append(SentFile(name: String(name))) }
            else { words.append(line) } // Just words, or another kind of link.
        }
        return (words.joined(separator: "\n").trimmed, files.reduce(into: []) { all, f in if !all.contains(where: { $0.id == f.id }) { all.append(f) } })
    }
    /// The same, but only with the names of the files. For a title, and for a row in a list.
    var withoutLinks: String { let (words, files) = apart(); return ([words] + files.map { "📎 " + $0.name }).filter(\.filled).joined(separator: "\n") }
}

// MARK: what you see

/// Your own words, and below them your files, each on a small card.
struct Mine: View {
    @Environment(Store.self) private var store
    var text: String
    /// A short request is big, like a title.
    var big = false
    var body: some View {
        let (words, files) = text.apart(own: store.isDemo)
        if words.filled { if big { Asked(text: words) } else { Linked(words, pick: true) } }
        if !files.isEmpty { VStack(alignment: .leading, spacing: 8) { ForEach(files) { FileCard(file: $0) } }.padding(.top, words.filled ? 6 : 2).padding(.bottom, 4) }
    }
}
/// Tap it, and Google Drive opens it.
struct FileCard: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    var file: SentFile
    @State private var small: UIImage?
    var body: some View {
        Button { if let link = file.link { openURL(link) } } label: {
            HStack(spacing: 12) {
                Group {
                    if let small { Image(uiImage: small).resizable().scaledToFill() } else { Theme.tint.overlay { Image(systemName: Self.sign(file.name)).font(.title3).foregroundStyle(Theme.word) } }
                }
                .frame(width: 52, height: 52).clipShape(.rect(cornerRadius: 12)).accessibilityHidden(true)
                Text(file.name).fontWeight(.semibold).lineLimit(2).truncationMode(.middle).multilineTextAlignment(.leading)
                if file.link != nil { Image(systemName: "arrow.up.forward").font(.footnote.bold()).foregroundStyle(Theme.soft).accessibilityHidden(true) }
            }
            .padding(10).padding(.trailing, 6).background(Theme.card, in: .rect(cornerRadius: 18)).contentShape(.rect)
        }
        .buttonStyle(.plain).disabled(file.link == nil).accessibilityHint(file.link == nil ? "" : say("Open link"))
        .task(id: file.id) { if Self.sign(file.name) == "photo" { small = await store.picture(file) } }
    }
    private static func sign(_ name: String) -> String { UTType(filenameExtension: (name as NSString).pathExtension)?.conforms(to: .image) == true ? "photo" : "doc" }
}

/// The small pictures above the box.
struct ShelfRow: View {
    var shelf: Shelf
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 12) { ForEach(shelf.files) { ShelfTile(file: $0, shelf: shelf) } }
                .padding(.top, 12).padding(.trailing, 14).padding(.horizontal, 6)
        }
    }
}
private struct ShelfTile: View {
    var file: Attached, shelf: Shelf
    var body: some View {
        Group {
            if file.step == .not { Button { shelf.again(file) } label: { look }.buttonStyle(.plain).accessibilityLabel(say("Try \(file.name) again")) }
            else { look.accessibilityElement(children: .ignore).accessibilityLabel(file.step == .going ? "\(file.name), \(say("Uploading…"))" : file.name) }
        }
        .overlay(alignment: .topTrailing) {
            Button { shelf.remove(file) } label: {
                Image(systemName: "xmark").font(.caption2.bold()).dynamicTypeSize(...DynamicTypeSize.xLarge).foregroundStyle(.white)
                    .frame(width: 26, height: 26).background(Theme.fill, in: .circle).overlay { Circle().stroke(Theme.bg, lineWidth: 3) }
                    .frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).offset(x: 15, y: -15).accessibilityLabel(say("Remove \(file.name)"))
        }
    }
    @ViewBuilder private var look: some View {
        if file.photo {
            ZStack {
                Theme.tint
                if let small = file.small { Image(uiImage: small).resizable().scaledToFill() }
                if file.step != .there { Color.black.opacity(file.small == nil ? 0.2 : 0.45); sign.foregroundStyle(.white) }
            }
            .frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 16)).contentShape(.rect)
        } else {
            HStack(spacing: 12) {
                if file.step != .there { sign.foregroundStyle(Theme.word) }
                VStack(alignment: .leading, spacing: 2) {
                    Text(file.name).fontWeight(.semibold).lineLimit(1).truncationMode(.middle)
                    if !file.data.isEmpty { Text(Int64(file.data.count), format: .byteCount(style: .file)).foregroundStyle(Theme.soft) }
                }
            }
            .font(.subheadline).padding(.leading, 14).padding(.trailing, 34).frame(maxWidth: 230, minHeight: 72)
            .background(Theme.card, in: .rect(cornerRadius: 16)).contentShape(.rect)
        }
    }
    /// A ring while it goes up. Didn't it work? Then a round arrow, to try it again.
    @ViewBuilder private var sign: some View {
        if file.step == .going {
            Circle().stroke(.foreground.opacity(0.35), lineWidth: 4)
                .overlay { Circle().trim(from: 0, to: 0.08 + file.part * 0.84).stroke(.foreground, style: .init(lineWidth: 4, lineCap: .round)).rotationEffect(.degrees(-90)) }
                .frame(width: 26, height: 26).animation(.easeOut(duration: 0.2), value: file.part)
        } else {
            Image(systemName: "arrow.clockwise").font(.system(size: 22, weight: .bold)).frame(width: 30, height: 30)
        }
    }
}

/// The + inside the box. Your phone's own windows open, and Soba only gets what you pick there.
struct PlusButton: View {
    @Environment(Store.self) private var store
    var shelf: Shelf
    /// What the card says right now.
    var look: String
    @State private var photos = false
    @State private var files = false
    @State private var picked: [PhotosPickerItem] = []

    var body: some View {
        Menu {
            Button("Photos", systemImage: "photo") { photos = true }
            Button("Files", systemImage: "folder") { files = true }
            Button("Paste", systemImage: "doc.on.clipboard") { paste() }
        } label: {
            Image(systemName: "plus").font(.system(size: 17, weight: .bold)).foregroundStyle(Theme.word)
                .frame(width: 36, height: 36).background(Theme.tint, in: .circle).frame(width: 50, height: 50).contentShape(.rect)
        }
        .disabled(shelf.busy).opacity(shelf.busy ? 0.35 : 1).accessibilityLabel("Add photos or files")
        // Nearly every app and every AI can open this kind of photo. The phone's own kind is newer, and some can't.
        .photosPicker(isPresented: $photos, selection: $picked, maxSelectionCount: max(1, Shelf.most - shelf.files.count), matching: .images, preferredItemEncoding: .compatible)
        .fileImporter(isPresented: $files, allowedContentTypes: [.item], allowsMultipleSelection: true) { if case .success(let list) = $0 { shelf.add(list.map(Opening.file), for: look) } }
        .onChange(of: picked) { _, list in
            guard !list.isEmpty else { return }
            picked = []
            shelf.add(list.map(Opening.photo), for: look)
        }
    }
    private func paste() {
        guard let image = UIPasteboard.general.image else { return store.show(say("There’s no photo to paste."), for: 5) }
        shelf.add([Attached(Opening.name, photo: true) { try await Opening.pasted(image) }], for: look)
    }
}

/// How the phone opens what you picked. All of it happens aside, so the screen never waits.
enum Opening {
    /// For a photo whose name the phone doesn't tell.
    static var name: String { say("Photo") + ".jpg" }

    @MainActor static func photo(_ item: PhotosPickerItem) -> Attached {
        Attached(name, photo: true) {
            if let snap = try? await item.loadTransferable(type: Snap.self) { return try await picture(snap.data, UTType(filenameExtension: (snap.name as NSString).pathExtension), snap.name) }
            guard let data = try? await item.loadTransferable(type: Data.self) else { throw Attached.closed(say("Photo")) }
            return try await picture(data, item.supportedContentTypes.first, name)
        }
    }
    /// A photo with its own name.
    private struct Snap: Transferable {
        var name: String, data: Data
        static var transferRepresentation: some TransferRepresentation {
            FileRepresentation(importedContentType: .image) { Snap(name: $0.file.lastPathComponent, data: try Data(contentsOf: $0.file)) }
        }
    }
    @MainActor static func file(_ url: URL) -> Attached {
        let type = UTType(filenameExtension: url.pathExtension)
        return Attached(url.lastPathComponent, photo: type?.conforms(to: .image) == true) { try await read(url, type) }
    }
    static func read(_ url: URL, _ type: UTType?) async throws -> Attached.Opened {
        let name = url.lastPathComponent, mine = url.startAccessingSecurityScopedResource()
        defer { if mine { url.stopAccessingSecurityScopedResource() } }
        let photo = type?.conforms(to: .image) == true, data = try await bring(url, name, most: photo ? 10 * Shelf.biggest : Shelf.biggest)
        return photo ? try await picture(data, type, name) : .init(data: data, type: type?.preferredMIMEType ?? "application/octet-stream")
    }
    /// How big a file is. Nil when the phone doesn't know, maybe because it's still in iCloud.
    private static func size(_ url: URL) -> Int? { var url = url; url.removeAllCachedResourceValues(); return try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize }
    /// Everything in a file. Is it only in iCloud? Then the phone fetches it first. You take it out meanwhile? Then the phone stops.
    private static func bring(_ url: URL, _ name: String, most: Int) async throws -> Data {
        if let size = size(url), size > most { throw Attached.tooBig(name) } // So a film never comes from iCloud only for a “no”.
        nonisolated(unsafe) let phone = NSFileCoordinator()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { done in
                DispatchQueue.global(qos: .userInitiated).async { // It waits here, so nothing else has to.
                    var got = Result<Data, Error>.failure(Attached.closed(name))
                    phone.coordinate(readingItemAt: url, error: nil) { here in
                        // Still no size? It could be far too big, so it doesn't come in, either.
                        guard let size = size(here) else { return }
                        if size > most { got = .failure(Attached.tooBig(name)) } else if let data = try? Data(contentsOf: here) { got = .success(data) }
                    }
                    done.resume(with: got)
                }
            }
        } onCancel: { phone.cancel() }
    }
    /// A photo you copied. Making a file of a big one takes a moment.
    static func pasted(_ image: UIImage) async throws -> Attached.Opened {
        guard let data = image.jpegData(compressionQuality: 0.9) else { throw Attached.closed(name) }
        return try await picture(data, .jpeg, name)
    }
    /// A very big photo gets a bit smaller. That's better than a “no”.
    static func picture(_ data: Data, _ type: UTType?, _ name: String) async throws -> Attached.Opened {
        let small = await copy(data)
        if data.count > Shelf.biggest {
            guard let less = smaller(data, 4096)?.jpegData(compressionQuality: 0.85) else { throw Attached.tooBig(name) }
            return .init(data: less, type: "image/jpeg", name: (name as NSString).deletingPathExtension + ".jpg", small: small)
        }
        return .init(data: data, type: type?.preferredMIMEType ?? "image/jpeg", name: name, small: small)
    }
    static func copy(_ data: Data) async -> UIImage? { smaller(data, 432) }
    /// A smaller copy, at most this long. The phone never has to unpack the whole photo for it, so five big ones are no problem.
    static func smaller(_ data: Data, _ most: Int) -> UIImage? {
        let how = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: most] as [CFString: Any]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let small = CGImageSourceCreateThumbnailAtIndex(source, 0, how as CFDictionary) else { return nil }
        return UIImage(cgImage: small)
    }
}
