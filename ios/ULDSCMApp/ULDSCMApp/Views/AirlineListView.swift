import SwiftUI

struct AirlineListView: View {
    @Bindable var store: StockStore
    let onSelectAirline: (String) -> Void
    let onOpenDamagedExport: () -> Void
    let onToast: (String) -> Void

    @State private var showResetConfirm = false

    var body: some View {
        let summaries = store.airlineSummaries()

        ScrollView {
            VStack(spacing: 12) {
                summaryStrip(summaries: summaries)

                HStack {
                    Text("AIRLINES")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.secondary)
                        .tracking(0.8)

                    Spacer()

                    Button {
                        showResetConfirm = true
                    } label: {
                        Text("Reset All")
                            .font(.caption.weight(.semibold))
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6)
                            .background(Color.red.opacity(0.14), in: RoundedRectangle(cornerRadius: 8))
                            .foregroundStyle(.red)
                    }
                    .disabled(!store.hasAnyStock)
                    .opacity(store.hasAnyStock ? 1 : 0.4)
                }
                .padding(.horizontal, 2)

                VStack(spacing: 8) {
                    ForEach(summaries) { item in
                        AirlineRowView(
                            summary: item,
                            onTapRow: { onSelectAirline(item.code) },
                            onDecrement: {
                                SoundFeedback.shared.play(
                                    .minus,
                                    soundEnabled: store.settings.soundFeedback,
                                    hapticEnabled: store.settings.hapticFeedback
                                )
                                store.adjustTally(airlineCode: item.code, delta: -1)
                            },
                            onIncrement: {
                                SoundFeedback.shared.play(
                                    .plus,
                                    soundEnabled: store.settings.soundFeedback,
                                    hapticEnabled: store.settings.hapticFeedback
                                )
                                store.adjustTally(airlineCode: item.code, delta: 1)
                            }
                        )
                    }
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
        }
        .background(Color(.systemGroupedBackground))
        .alert("Reset All Counts & Serials", isPresented: $showResetConfirm) {
            Button("Cancel", role: .cancel) {}
            Button("Reset All", role: .destructive) {
                store.clearAllStock()
                onToast("All counts and serials reset to zero")
            }
        } message: {
            Text("Reset ALL airline counts and AKE serials to zero?")
        }
    }

    private func summaryStrip(summaries: [AirlineSummary]) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("TOTAL AKE")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .tracking(0.6)
                Text("\(store.grandTotal)")
                    .font(.title2.weight(.bold).monospacedDigit())
            }

            Spacer()

            if store.grandDamagedTotal > 0 {
                Button(action: onOpenDamagedExport) {
                    VStack(spacing: 2) {
                        Text("DAMAGED")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.red)
                            .tracking(0.6)
                        Text("\(store.grandDamagedTotal)")
                            .font(.title2.weight(.bold).monospacedDigit())
                            .foregroundStyle(.red)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(Color.red.opacity(0.14), in: RoundedRectangle(cornerRadius: 10))
                    .overlay(
                        RoundedRectangle(cornerRadius: 10)
                            .stroke(Color.red.opacity(0.55), lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
            }

            Spacer()

            VStack(alignment: .trailing, spacing: 2) {
                Text("AIRLINES ACTIVE")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .tracking(0.6)
                Text("\(store.activeAirlinesCount) / \(summaries.count)")
                    .font(.title2.weight(.bold).monospacedDigit())
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
        )
    }
}

private struct AirlineRowView: View {
    let summary: AirlineSummary
    let onTapRow: () -> Void
    let onDecrement: () -> Void
    let onIncrement: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: onTapRow) {
                HStack(spacing: 12) {
                    Text("\(summary.effectiveCount)")
                        .font(.system(size: 26, weight: .bold, design: .monospaced))
                        .foregroundStyle(summary.effectiveCount == 0 ? Color.secondary : Color.blue)
                        .frame(minWidth: 42, alignment: .trailing)

                    VStack(alignment: .leading, spacing: 3) {
                        Text(summary.code)
                            .font(.system(size: 18, weight: .bold, design: .monospaced))
                            .foregroundStyle(.primary)

                        HStack(spacing: 6) {
                            statusBadge
                            if summary.damagedCount > 0 {
                                Text("\(summary.damagedCount) DMG")
                                    .font(.caption2.weight(.bold).monospaced())
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.red.opacity(0.15), in: Capsule())
                                    .foregroundStyle(.red)
                            }
                        }
                    }

                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            HStack(spacing: 8) {
                Button(action: onDecrement) {
                    Image(systemName: "minus")
                        .font(.system(size: 18, weight: .semibold))
                        .frame(width: 44, height: 42)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 11))
                        .overlay(
                            RoundedRectangle(cornerRadius: 11)
                                .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
                .foregroundStyle(.blue)
                .accessibilityLabel("Decrease \(summary.code) tally")

                Button(action: onIncrement) {
                    Image(systemName: "plus")
                        .font(.system(size: 18, weight: .semibold))
                        .frame(width: 44, height: 42)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 11))
                        .overlay(
                            RoundedRectangle(cornerRadius: 11)
                                .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
                .foregroundStyle(.blue)
                .accessibilityLabel("Increase \(summary.code) tally")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
        )
    }

    @ViewBuilder
    private var statusBadge: some View {
        if summary.serialCount > 0 && summary.mismatch, let manual = summary.manualTally {
            let diff = manual - summary.serialCount
            Text(
                diff > 0
                    ? "\(summary.serialCount)/\(manual) · \(diff) left"
                    : "\(summary.serialCount) serials vs \(manual)"
            )
            .font(.caption2.weight(.semibold).monospaced())
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Color.orange.opacity(0.16), in: Capsule())
            .foregroundStyle(.orange)
        } else if summary.serialCount > 0 {
            Text("\(summary.serialCount) AKE · SCM ready")
                .font(.caption2.weight(.semibold).monospaced())
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Color.green.opacity(0.16), in: Capsule())
                .foregroundStyle(.green)
        } else if summary.effectiveCount > 0 {
            Text("Count only · tap for SCM")
                .font(.caption2)
                .foregroundStyle(.secondary)
        } else {
            Text("Tap for keypad / SCM")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}
