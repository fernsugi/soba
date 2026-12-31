import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// A try-out, only with made-up data: photos and files next to your words. Nothing is saved or sent anywhere.
struct Attached: Identifiable {
    let id = UUID()
    var name: String
    /// Nil when the phone can’t tell. Then it doesn’t go on the shelf, because it could be too big.
    var bytes: Int?
    /// A small copy to look at. Not a picture? Then you see the name and the size.
    var small: UIImage?
}

/// What you picked and didn't send yet. The same limits as in the browser.
struct Shelf {
    static let most = 5, biggest = 10 * 1024 * 1024
    var files: [Attached] = []

    /// Puts one on the shelf. Can't it? Then you get a short note that says why.
    mutating func add(_ file: Attached) -> String? {
        if files.count >= Self.most { return say("Five at a time, please.") }
        guard let bytes = file.bytes else { return say("Soba can’t open \(file.name).") }
        if bytes > Self.biggest { return say("\(file.name) is too big. 10 MB is the most.") }
        files.append(file)
        return nil
    }
    /// Your words, with one line for each file.
    func with(_ words: String) -> String {
        ([words.trimmed] + files.map { "📎 \($0.name)" }).filter(\.filled).joined(separator: "\n")
    }
    static func small(_ data: Data) async -> UIImage? {
        await UIImage(data: data)?.byPreparingThumbnail(ofSize: CGSize(width: 216, height: 216))
    }
}

/// The small pictures above the box.
struct ShelfRow: View {
    @Binding var shelf: Shelf
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 12) {
                ForEach(shelf.files) { file in
                    Group {
                        if let small = file.small {
                            Image(uiImage: small).resizable().scaledToFill().frame(width: 72, height: 72).clipShape(.rect(cornerRadius: 16)).accessibilityLabel(file.name)
                        } else {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(file.name).fontWeight(.semibold).lineLimit(1).truncationMode(.middle)
                                Text(Int64(file.bytes ?? 0), format: .byteCount(style: .file)).foregroundStyle(Theme.soft)
                            }
                            .font(.subheadline).padding(.leading, 14).padding(.trailing, 34).frame(maxWidth: 200, minHeight: 72)
                            .background(Theme.card, in: .rect(cornerRadius: 16)).accessibilityElement(children: .combine)
                        }
                    }
                    .overlay(alignment: .topTrailing) {
                        Button { shelf.files.removeAll { $0.id == file.id } } label: {
                            Image(systemName: "xmark").font(.caption2.bold()).dynamicTypeSize(...DynamicTypeSize.xLarge).foregroundStyle(.white)
                                .frame(width: 26, height: 26).background(Theme.fill, in: .circle).overlay { Circle().stroke(Theme.bg, lineWidth: 3) }
                                .frame(width: 44, height: 44).contentShape(.rect)
                        }
                        .offset(x: 15, y: -15).accessibilityLabel(say("Remove \(file.name)"))
                    }
                }
            }.padding(.top, 12).padding(.trailing, 14).padding(.horizontal, 6)
        }
    }
}

/// The + right next to Send. Your phone's own windows open: Soba only gets what you pick.
struct PlusButton: View {
    @Environment(Store.self) private var store
    @Binding var shelf: Shelf
    @State private var photos = false
    @State private var files = false
    @State private var picked: [PhotosPickerItem] = []

    var body: some View {
        Menu {
            Button("Photos", systemImage: "photo") { photos = true }
            Button("Files", systemImage: "folder") { files = true }
            Button("Paste", systemImage: "doc.on.clipboard") { paste() }
        } label: {
            Image(systemName: "plus").font(.title3.bold()).dynamicTypeSize(...DynamicTypeSize.xLarge)
                .frame(width: 50, height: 50).foregroundStyle(.white).background(Theme.fill, in: .circle)
        }
        .accessibilityLabel("Add photos or files")
        .photosPicker(isPresented: $photos, selection: $picked, maxSelectionCount: Shelf.most, matching: .images)
        .fileImporter(isPresented: $files, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let list) = result { Task { for url in list { await open(url) } } }
        }
        .onChange(of: picked) { _, list in
            guard !list.isEmpty else { return }
            picked = []
            Task {
                for item in list {
                    guard let data = try? await item.loadTransferable(type: Data.self) else { continue }
                    await add(photo: data, type: item.supportedContentTypes.first)
                }
            }
        }
    }

    private func add(photo data: Data, type: UTType?) async {
        // The phone doesn't tell a photo's real name, so it gets a simple one.
        let name = say("Photo") + "." + (type?.preferredFilenameExtension ?? "jpg")
        put(Attached(name: name, bytes: data.count, small: await Shelf.small(data)))
    }
    private func open(_ url: URL) async {
        let allowed = url.startAccessingSecurityScopedResource()
        defer { if allowed { url.stopAccessingSecurityScopedResource() } }
        let about = try? url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
        let bytes = about?.fileSize
        var small: UIImage?
        if about?.contentType?.conforms(to: .image) == true, let bytes, bytes <= Shelf.biggest, let data = try? Data(contentsOf: url) { small = await Shelf.small(data) }
        put(Attached(name: url.lastPathComponent, bytes: bytes, small: small))
    }
    private func paste() {
        guard let image = UIPasteboard.general.image, let data = image.jpegData(compressionQuality: 0.9) else { store.show(say("There’s no photo to paste."), for: 5); return }
        Task { await add(photo: data, type: .jpeg) }
    }
    private func put(_ file: Attached) { if let note = shelf.add(file) { store.show(note, for: 5) } }
}
