import SwiftUI

enum AirlineWorkspaceTab: String, CaseIterable, Identifiable {
    case keypad
    case serials
    case scm

    var id: String { rawValue }
}

struct AirlineDetailView: View {
    @Bindable var store: StockStore
    let airlineCode: String
    let onComposeEmail: (EmailDraft) -> Void
    let onToast: (String) -> Void

    @State private var activeTab: AirlineWorkspaceTab = .keypad
    @State private var keypadBuffer = ""
    @State private var markDamaged = false
    @State private var highlightedSerial: String?
    @State private var showClearConfirm = false

    private var ulds: [ULDRecord] {
        store.ulds(for: airlineCode)
    }

    private var damagedCount: Int {
        store.damagedULDs(for: airlineCode).count
    }

    private var hasSavedAirlineData: Bool {
        !ulds.isEmpty || store.effectiveCount(for: airlineCode) > 0
    }

    private var hasAnyClearableState: Bool {
        hasSavedAirlineData || !keypadBuffer.isEmpty || markDamaged
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                reconcileBanner

                Picker("Workspace Tab", selection: $activeTab) {
                    Text("Keypad").tag(AirlineWorkspaceTab.keypad)
                    Text("Serials (\(ulds.count))").tag(AirlineWorkspaceTab.serials)
                    Text("SCM").tag(AirlineWorkspaceTab.scm)
                }
                .pickerStyle(.segmented)

                switch activeTab {
                case .keypad:
                    KeypadTabView(
                        store: store,
                        airlineCode: airlineCode,
                        keypadBuffer: $keypadBuffer,
                        markDamaged: $markDamaged,
                        highlightedSerial: $highlightedSerial,
                        onToast: onToast
                    )
                case .serials:
                    SerialsTabView(
                        store: store,
                        airlineCode: airlineCode,
                        highlightedSerial: highlightedSerial,
                        onToast: onToast
                    )
                case .scm:
                    SCMTabView(
                        store: store,
                        airlineCode: airlineCode,
                        onComposeEmail: onComposeEmail,
                        onToast: onToast
                    )
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
        }
        .background(Color(.systemGroupedBackground))
        .toolbar(.visible, for: .navigationBar)
        .navigationTitle(airlineCode)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 1) {
                    Text(airlineCode)
                        .font(.headline.monospaced())
                    Text(
                        damagedCount > 0
                            ? "\(ulds.count) AKE logged · \(damagedCount) DMG"
                            : "\(ulds.count) AKE logged"
                    )
                    .font(.caption2.monospaced())
                    .foregroundStyle(.secondary)
                }
            }

            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    if !hasSavedAirlineData {
                        keypadBuffer = ""
                        markDamaged = false
                        onToast("Cleared keypad")
                    } else {
                        showClearConfirm = true
                    }
                } label: {
                    Text("Clear")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.red)
                }
                .disabled(!hasAnyClearableState)
            }
        }
        .alert("Clear \(airlineCode)", isPresented: $showClearConfirm) {
            Button("Cancel", role: .cancel) {}
            Button("Clear \(airlineCode)", role: .destructive) {
                store.clearAirline(airlineCode)
                keypadBuffer = ""
                markDamaged = false
                highlightedSerial = nil
                onToast("Cleared \(airlineCode)")
            }
        } message: {
            Text("Clear all logged AKE units and tally for \(airlineCode)?")
        }
    }

    @ViewBuilder
    private var reconcileBanner: some View {
        if let manual = store.manualTally(for: airlineCode), manual != ulds.count {
            let diff = manual - ulds.count
            HStack(spacing: 10) {
                Text(
                    diff > 0
                        ? "Tally is \(manual), \(ulds.count) serials logged (\(diff) missing)"
                        : "Tally is \(manual), \(ulds.count) serials logged"
                )
                .font(.caption.weight(.semibold))
                .foregroundStyle(.orange)

                Spacer()

                Button("Match Serials") {
                    store.syncTallyToSerials(airlineCode: airlineCode)
                    onToast("\(airlineCode) count synced to logged serials")
                }
                .font(.caption.weight(.bold))
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color.orange, in: RoundedRectangle(cornerRadius: 8))
                .foregroundStyle(.white)
            }
            .padding(10)
            .background(Color.orange.opacity(0.14), in: RoundedRectangle(cornerRadius: 12))
        }
    }
}
