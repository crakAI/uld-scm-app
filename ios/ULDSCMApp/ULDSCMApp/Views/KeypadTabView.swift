import SwiftUI

struct KeypadTabView: View {
    @Bindable var store: StockStore
    let airlineCode: String
    @Binding var keypadBuffer: String
    @Binding var markDamaged: Bool
    @Binding var highlightedSerial: String?
    let onToast: (String) -> Void

    @State private var feedbackText = ""
    @State private var feedbackKind: FeedbackKind = .neutral
    @State private var showErrorFlash = false

    private enum FeedbackKind {
        case neutral
        case ok
        case warn
        case err

        var color: Color {
            switch self {
            case .neutral: return .secondary
            case .ok: return .green
            case .warn: return .orange
            case .err: return .red
            }
        }
    }

    private var ulds: [ULDRecord] {
        store.ulds(for: airlineCode)
    }

    private var isValidInput: Bool {
        SCMFormatter.isValidSerial(keypadBuffer)
    }

    private var defaultHint: String {
        store.settings.autoAddFiveDigits
            ? "Type 5-digit serial (auto-adds at 5)"
            : "Type 4 or 5-digit serial, then tap Add"
    }

    var body: some View {
        VStack(spacing: 10) {
            uldReadoutCard
            damagedToggleRow
            feedbackBar
            keypadGrid
            addButton
            recentChipsSection
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
        )
    }

    private var uldReadoutCard: some View {
        HStack(spacing: 8) {
            Text(SCMFormatter.defaultULDType)
                .font(.system(size: 18, weight: .bold, design: .monospaced))
                .foregroundStyle(.secondary)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(.separator).opacity(0.4), lineWidth: 1))

            Group {
                if keypadBuffer.isEmpty {
                    Text("00000")
                        .foregroundStyle(Color.secondary.opacity(0.35))
                } else {
                    let remaining = max(0, 5 - keypadBuffer.count)
                    HStack(spacing: 0) {
                        Text(keypadBuffer)
                            .foregroundStyle(Color.primary)
                        if remaining > 0 {
                            Text(String(repeating: "·", count: remaining))
                                .foregroundStyle(Color.secondary.opacity(0.35))
                        }
                    }
                }
            }
            .font(.system(size: 32, weight: .bold, design: .monospaced))
            .tracking(4)
            .frame(maxWidth: .infinity, minHeight: 42)

            Text(airlineCode)
                .font(.system(size: 18, weight: .bold, design: .monospaced))
                .foregroundStyle(markDamaged ? Color.red : Color.blue)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(.separator).opacity(0.4), lineWidth: 1))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(readoutBackground, in: RoundedRectangle(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(readoutBorderColor, lineWidth: 2)
        )
    }

    private var readoutBackground: Color {
        if showErrorFlash || markDamaged {
            return Color.red.opacity(0.12)
        }
        return Color(.tertiarySystemFill).opacity(0.6)
    }

    private var readoutBorderColor: Color {
        if showErrorFlash || markDamaged {
            return .red
        }
        return isValidInput ? .blue : Color(.separator).opacity(0.5)
    }

    private var damagedToggleRow: some View {
        Button {
            markDamaged.toggle()
            SoundFeedback.shared.play(
                markDamaged ? .minus : .plus,
                soundEnabled: store.settings.soundFeedback,
                hapticEnabled: store.settings.hapticFeedback
            )
        } label: {
            HStack(spacing: 10) {
                Image(systemName: markDamaged ? "checkmark.square.fill" : "square")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(markDamaged ? Color.red : Color.secondary)

                Text("Mark as Damaged")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(markDamaged ? Color.red : Color.primary)

                Spacer()

                Text(
                    store.settings.autoAddFiveDigits
                        ? "Tick before 5th digit"
                        : "Applies on Add AKE"
                )
                .font(.caption2)
                .foregroundStyle(.secondary)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(
                markDamaged ? Color.red.opacity(0.14) : Color(.tertiarySystemFill).opacity(0.6),
                in: RoundedRectangle(cornerRadius: 10)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .stroke(markDamaged ? Color.red : Color(.separator).opacity(0.4), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private var feedbackBar: some View {
        HStack {
            Text(feedbackText.isEmpty ? defaultHint : feedbackText)
                .font(.caption.weight(.semibold))
                .foregroundStyle(feedbackText.isEmpty ? Color.secondary : feedbackKind.color)
                .lineLimit(1)
                .minimumScaleFactor(0.85)

            Spacer()

            Button("Undo last") {
                if let removed = store.undoLastULD(airlineCode: airlineCode) {
                    feedbackText = "Removed \(removed.fullCode)"
                    feedbackKind = .warn
                    onToast("Undid \(removed.fullCode)")
                }
            }
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Color(.tertiarySystemFill), in: Capsule())
            .foregroundStyle(.primary)
            .disabled(ulds.isEmpty)
            .opacity(ulds.isEmpty ? 0.45 : 1)
        }
    }

    private var keypadGrid: some View {
        let keys: [[String]] = [
            ["1", "2", "3"],
            ["4", "5", "6"],
            ["7", "8", "9"],
            ["CLR", "0", "DEL"],
        ]

        return VStack(spacing: 8) {
            ForEach(keys, id: \.self) { row in
                HStack(spacing: 8) {
                    ForEach(row, id: \.self) { key in
                        Button {
                            handleKey(key)
                        } label: {
                            Group {
                                if key == "DEL" {
                                    Image(systemName: "delete.left")
                                        .font(.system(size: 18, weight: .semibold))
                                } else {
                                    Text(key)
                                        .font(
                                            key == "CLR"
                                                ? .system(size: 15, weight: .bold)
                                                : .system(size: 24, weight: .bold, design: .monospaced)
                                        )
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .frame(height: 54)
                            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
                            )
                            .foregroundStyle(key == "CLR" || key == "DEL" ? Color.secondary : Color.primary)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var addButton: some View {
        Button {
            commitSerial()
        } label: {
            Text(addButtonTitle)
                .font(.system(size: 16, weight: .bold, design: .monospaced))
                .frame(maxWidth: .infinity)
                .frame(height: 50)
                .background(
                    (markDamaged ? Color.red : Color.blue).opacity(isValidInput ? 1 : 0.4),
                    in: RoundedRectangle(cornerRadius: 12)
                )
                .foregroundStyle(.white)
        }
        .buttonStyle(.plain)
        .disabled(!isValidInput)
    }

    private var addButtonTitle: String {
        if isValidInput {
            return markDamaged
                ? "Add AKE\(keypadBuffer)\(airlineCode) (DMG)"
                : "Add AKE\(keypadBuffer)\(airlineCode)"
        }
        return markDamaged ? "Add Damaged AKE · \(airlineCode)" : "Add AKE · \(airlineCode)"
    }

    @ViewBuilder
    private var recentChipsSection: some View {
        let recent = Array(ulds.suffix(5).reversed())
        if !recent.isEmpty {
            Divider()
                .padding(.top, 2)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(recent) { item in
                        HStack(spacing: 6) {
                            Text(item.fullCode)
                                .font(.caption.weight(.bold).monospaced())
                                .foregroundStyle(item.damaged ? Color.red : Color.primary)

                            Button {
                                if let updated = store.toggleULDDamaged(airlineCode: airlineCode, id: item.id) {
                                    onToast(
                                        updated.damaged
                                            ? "Marked \(updated.fullCode) as damaged"
                                            : "Cleared damaged mark on \(updated.fullCode)"
                                    )
                                }
                            } label: {
                                Text("DMG")
                                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 2)
                                    .background(
                                        item.damaged ? Color.red : Color(.secondarySystemGroupedBackground),
                                        in: RoundedRectangle(cornerRadius: 5)
                                    )
                                    .foregroundStyle(item.damaged ? Color.white : Color.secondary)
                            }
                            .buttonStyle(.plain)

                            Button {
                                store.removeULD(airlineCode: airlineCode, id: item.id)
                                onToast("Removed \(item.fullCode)")
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.system(size: 10, weight: .bold))
                                    .foregroundStyle(.secondary)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 9)
                        .padding(.vertical, 6)
                        .background(
                            item.damaged ? Color.red.opacity(0.14) : Color(.tertiarySystemFill),
                            in: RoundedRectangle(cornerRadius: 9)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 9)
                                .stroke(item.damaged ? Color.red : Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                    }
                }
            }
        }
    }

    private func handleKey(_ key: String) {
        showErrorFlash = false
        switch key {
        case "CLR":
            keypadBuffer = ""
            feedbackText = defaultHint
            feedbackKind = .neutral
        case "DEL":
            if !keypadBuffer.isEmpty {
                keypadBuffer.removeLast()
            }
        default:
            if keypadBuffer.count < 5 {
                keypadBuffer.append(key)
                if keypadBuffer.count == 5 && store.settings.autoAddFiveDigits {
                    commitSerial()
                }
            }
        }
    }

    private func commitSerial() {
        let isDamaged = markDamaged
        let serial = keypadBuffer
        let result = store.addULD(
            airlineCode: airlineCode,
            rawSerial: serial,
            method: "keypad",
            damaged: isDamaged
        )

        switch result {
        case .added(let record):
            keypadBuffer = ""
            markDamaged = false
            highlightedSerial = nil
            SoundFeedback.shared.play(
                .ok,
                soundEnabled: store.settings.soundFeedback,
                hapticEnabled: store.settings.hapticFeedback
            )
            let count = store.ulds(for: airlineCode).count
            feedbackText = isDamaged
                ? "Logged \(record.fullCode) as DAMAGED (#\(count))"
                : "Logged \(record.fullCode) (#\(count))"
            feedbackKind = isDamaged ? .warn : .ok

        case .duplicate(_, let message):
            showErrorFlash = true
            feedbackText = message
            feedbackKind = .warn
            highlightedSerial = serial
            keypadBuffer = ""
            SoundFeedback.shared.play(
                .error,
                soundEnabled: store.settings.soundFeedback,
                hapticEnabled: store.settings.hapticFeedback
            )

        case .invalidAirline(let message), .invalidSerial(let message):
            showErrorFlash = true
            feedbackText = message
            feedbackKind = .err
            SoundFeedback.shared.play(
                .error,
                soundEnabled: store.settings.soundFeedback,
                hapticEnabled: store.settings.hapticFeedback
            )
        }
    }
}
