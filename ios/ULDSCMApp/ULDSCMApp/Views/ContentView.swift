import SwiftUI

struct ContentView: View {
    @Bindable var store: StockStore
    @Environment(\.openURL) private var openURL

    @State private var navigationPath: [String] = []
    @State private var summarySheetTab: SummarySheetTab?
    @State private var showHistorySheet = false
    @State private var showSettingsSheet = false
    @State private var pendingEmailDraft: EmailDraft?
    @State private var toastMessage: String?
    @State private var toastTask: Task<Void, Never>?

    var body: some View {
        ZStack(alignment: .bottom) {
            NavigationStack(path: $navigationPath) {
                AirlineListView(
                    store: store,
                    onSelectAirline: { code in
                        navigationPath = [code]
                    },
                    onOpenDamagedExport: {
                        summarySheetTab = .damaged
                    },
                    onToast: showToast
                )
                .navigationTitle("ULD Stock")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        HStack(spacing: 8) {
                            Text("SCM")
                                .font(.caption.weight(.heavy).monospaced())
                                .padding(.horizontal, 7)
                                .padding(.vertical, 5)
                                .background(Color.blue, in: RoundedRectangle(cornerRadius: 7))
                                .foregroundStyle(.white)

                            VStack(alignment: .leading, spacing: 0) {
                                Text("ULD Stock")
                                    .font(.subheadline.weight(.bold))
                                Text("\(store.settings.station) · AKE · \(store.settings.time)")
                                    .font(.caption2.monospaced())
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }

                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button {
                            summarySheetTab = .stock
                        } label: {
                            Text("Summary")
                                .font(.caption.weight(.semibold))
                        }

                        Button {
                            showHistorySheet = true
                        } label: {
                            Image(systemName: "clock.arrow.circlepath")
                        }
                        .accessibilityLabel("Saved SCM history")

                        Button {
                            showSettingsSheet = true
                        } label: {
                            Image(systemName: "gearshape")
                        }
                        .accessibilityLabel("Settings")
                    }
                }
                .navigationDestination(for: String.self) { airlineCode in
                    AirlineDetailView(
                        store: store,
                        airlineCode: airlineCode,
                        onComposeEmail: composeEmail,
                        onToast: showToast
                    )
                }
            }

            if let toastMessage {
                Text(toastMessage)
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.primary, in: Capsule())
                    .foregroundStyle(Color(.systemBackground))
                    .shadow(radius: 8, y: 4)
                    .padding(.bottom, 18)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.easeInOut(duration: 0.2), value: toastMessage)
        .preferredColorScheme(store.settings.theme.colorScheme)
        .sheet(item: $summarySheetTab) { initialTab in
            SummarySheetView(
                store: store,
                initialTab: initialTab,
                onComposeEmail: composeEmail,
                onToast: showToast
            )
        }
        .sheet(isPresented: $showHistorySheet) {
            HistorySheetView(store: store, onToast: showToast)
        }
        .sheet(isPresented: $showSettingsSheet) {
            SettingsSheetView(store: store, onToast: showToast)
        }
        .sheet(item: $pendingEmailDraft) { draft in
            MailComposerView(draft: draft)
                .ignoresSafeArea()
        }
    }

    private func composeEmail(_ draft: EmailDraft) {
        if MailComposerView.canSendMail {
            pendingEmailDraft = draft
        } else if let url = draft.mailtoURL() {
            openURL(url)
        } else {
            showToast("Unable to open mail app — use Copy instead")
        }
    }

    private func showToast(_ message: String) {
        toastTask?.cancel()
        toastMessage = message
        toastTask = Task {
            try? await Task.sleep(for: .seconds(2.1))
            guard !Task.isCancelled else { return }
            toastMessage = nil
        }
    }
}
