import SwiftUI

@main
struct ULDSCMApp: App {
    @State private var store = StockStore()
    @State private var showSplash = true

    var body: some Scene {
        WindowGroup {
            ZStack {
                ContentView(store: store)

                if showSplash {
                    SplashOverlayView(hapticEnabled: store.settings.hapticFeedback) {
                        withAnimation(.easeInOut(duration: 0.32)) {
                            showSplash = false
                        }
                    }
                    .transition(.opacity.combined(with: .scale(scale: 1.04)))
                    .zIndex(10)
                }
            }
        }
    }
}
