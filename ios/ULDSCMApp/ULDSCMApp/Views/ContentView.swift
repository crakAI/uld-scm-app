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
                VStack(spacing: 0) {
                    homeHeaderBar
                    Divider()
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
                }
                .background(Color(.systemGroupedBackground))
                .toolbar(.hidden, for: .navigationBar)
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

    private var homeHeaderBar: some View {
        HStack(spacing: 10) {
            HStack(spacing: 9) {
                AKELogoMark()
                    .frame(width: 34, height: 28)
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 1) {
                    Text("ULD Stock")
                        .font(.headline.weight(.bold))
                    Text("\(store.settings.station) · AKE · \(store.settings.time)")
                        .font(.caption2.monospaced())
                        .foregroundStyle(.secondary)
                }
            }

            Spacer()

            HStack(spacing: 6) {
                Button {
                    summarySheetTab = .stock
                } label: {
                    Text("Summary")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 10)
                        .frame(height: 34)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
                        .foregroundStyle(Color.primary)
                }
                .buttonStyle(.plain)

                Button {
                    showHistorySheet = true
                } label: {
                    Image(systemName: "clock.arrow.circlepath")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(width: 34, height: 34)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
                        .foregroundStyle(Color.primary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Saved SCM history")

                Button {
                    showSettingsSheet = true
                } label: {
                    Image(systemName: "gearshape")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(width: 34, height: 34)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
                        .foregroundStyle(Color.primary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Settings")
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Color(.secondarySystemGroupedBackground))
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

private struct AKEContourShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let w = rect.width
        let h = rect.height
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + h * 0.62))
        path.addLine(to: CGPoint(x: rect.minX + w * 0.72, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}

private struct AKELogoMark: View {
    var body: some View {
        ZStack {
            AKEContourShape()
                .fill(
                    LinearGradient(
                        colors: [
                            Color(red: 37 / 255, green: 99 / 255, blue: 235 / 255),
                            Color(red: 29 / 255, green: 78 / 255, blue: 216 / 255),
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )

            AKEContourShape()
                .stroke(Color.white.opacity(0.35), lineWidth: 1.2)

            Text("AKE")
                .font(.system(size: 9, weight: .heavy, design: .monospaced))
                .foregroundStyle(Color.white)
                .offset(x: -1.5, y: -0.5)
        }
    }
}

