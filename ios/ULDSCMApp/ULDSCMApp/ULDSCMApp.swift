import SwiftUI

@main
struct ULDSCMApp: App {
    @State private var store = StockStore()

    var body: some Scene {
        WindowGroup {
            ContentView(store: store)
        }
    }
}
