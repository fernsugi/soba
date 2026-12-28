import SwiftUI
import UserNotifications

@main struct SobaApp: App {
    @State private var store = Store()
    @Environment(\.scenePhase) private var phase

    /// The phone keeps no copy of your sheet in its files, and the one from an older version goes away.
    init() {
        URLCache.shared.removeAllCachedResponses()
        URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0)
        UNUserNotificationCenter.current().delegate = Bell.shared
        // The number on Home is gold too: gold always means "your turn".
        let bar = UITabBarAppearance(), edge = UITabBarAppearance()
        edge.configureWithTransparentBackground() // As the phone does it at the end of a page.
        for place in [bar, edge].flatMap({ [$0.stackedLayoutAppearance, $0.inlineLayoutAppearance, $0.compactInlineLayoutAppearance] }) {
            for item in [place.normal, place.selected] { item.badgeBackgroundColor = UIColor(Theme.gold); item.badgeTextAttributes = [.foregroundColor: UIColor(Theme.onGold)] }
        }
        UITabBar.appearance().standardAppearance = bar
        UITabBar.appearance().scrollEdgeAppearance = edge
    }

    var body: some Scene {
        WindowGroup {
            Group {
                switch store.phase {
                case .starting: Theme.home.ignoresSafeArea() // The phone's own start picture, a moment longer.
                case .welcome: WelcomeView()
                case .open: MainView()
                }
            }
            .environment(store)
            .fontDesign(.rounded)
            .task {
                Bell.shared.tapped = { store.homeCalls += 1 }
                await store.start()
            }
            .alert("One thing to check", isPresented: Binding(get: { store.notice != nil }, set: { if !$0 { store.seen() } })) {
                Button("OK") {}
            } message: { Text(store.notice ?? "") }
            .alert("Are these words yours?", isPresented: Binding(get: { store.asksWhose }, set: { _ in })) {
                // “Cancel” here, or the iPhone adds its own button, and that one would answer nothing.
                Button("Yes, keep them", role: .cancel) { store.theyAreMine(true) }
                Button("No, throw them away", role: .destructive) { store.theyAreMine(false) }
            } message: { Text("Some words weren’t saved before this new sign-in. Soba only shows them if they’re yours.") }
            .onChange(of: phase) { _, now in
                if now == .background { Task { await store.wentAway() } }
                if now == .active { Task { await store.cameBack() } }
            }
            .task(id: phase) {
                guard phase == .active else { return }
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(30))
                    if !Task.isCancelled, store.phase == .open { await store.quietRefresh() }
                }
            }
        }
        .backgroundTask(.appRefresh(Bell.look)) { await store.wakeUp() }
    }
}

struct WelcomeView: View {
    @Environment(Store.self) private var store

    var body: some View {
        GeometryReader { g in
            ScrollView { // With very big letters the words need more room than the screen has.
                VStack(spacing: 18) {
                    Spacer()
                    SmileBowl().frame(width: 190)
                    Text("Soba").font(.system(size: 44, weight: .bold, design: .rounded))
                    Text("Your team, your sheet,\none warm bowl.").font(.title3).multilineTextAlignment(.center).opacity(0.9)
                    Spacer()
                    if !store.problem.isEmpty {
                        Text(store.problem).multilineTextAlignment(.center).padding(12)
                            .background(.black.opacity(0.25), in: .rect(cornerRadius: 12))
                    }
                    Button { Task { await store.signIn() } } label: {
                        Group { if store.signingIn { ProgressView().tint(Theme.goldInk) } else { Text("Sign in with Google") } }
                            .frame(maxWidth: .infinity, minHeight: 32)
                    }
                    .buttonStyle(.borderedProminent).tint(Theme.gold).foregroundStyle(Color(hex: 0x3B2800)).fontWeight(.bold)
                    .disabled(!store.auth.ready || store.signingIn)
                    if !store.auth.ready {
                        Text("Google sign-in isn’t set up yet.").font(.subheadline).opacity(0.85)
                    }
                    Button("Try it with made-up data") { Task { await store.openDemo() } }
                        .frame(minHeight: 44).foregroundStyle(.white)
                }
                .padding(24)
                .frame(maxWidth: .infinity, minHeight: g.size.height)
            }.scrollBounceBehavior(.basedOnSize)
        }
        .foregroundStyle(.white)
        .background(Theme.home.ignoresSafeArea())
    }
}
