import SwiftUI

struct SerialsTabView: View {
    @Bindable var store: StockStore
    let airlineCode: String
    let highlightedSerial: String?
    let onToast: (String) -> Void

    enum SerialFilter: String, CaseIterable {
        case all
        case damaged
    }

    @State private var searchQuery = ""
    @State private var filter: SerialFilter = .all

    private var ulds: [ULDRecord] {
        store.ulds(for: airlineCode)
    }

    private var damagedCount: Int {
        store.damagedULDs(for: airlineCode).count
    }

    private var filtered: [(index: Int, item: ULDRecord)] {
        let query = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return ulds.enumerated().compactMap { idx, item in
            if filter == .damaged && !item.damaged { return nil }
            if !query.isEmpty {
                let full = item.fullCode.uppercased()
                if !full.contains(query) && !item.serial.contains(query) {
                    return nil
                }
            }
            return (index: idx + 1, item: item)
        }
    }

    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                TextField("Filter serials (e.g. 51937)...", text: $searchQuery)
                    .font(.subheadline.monospaced())
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                if !searchQuery.isEmpty {
                    Button {
                        searchQuery = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 40)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))

            HStack(spacing: 8) {
                filterPill(title: "All", value: .all)
                filterPill(title: "Damaged (\(damagedCount))", value: .damaged)
                Spacer()
            }

            if ulds.isEmpty {
                Text("No AKE serials logged for \(airlineCode) yet. Use the Keypad to add units.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.vertical, 28)
                    .frame(maxWidth: .infinity)
            } else if filtered.isEmpty {
                Text(
                    filter == .damaged && searchQuery.isEmpty
                        ? "No damaged AKEs marked for \(airlineCode)."
                        : "No serials match \"\(searchQuery)\"."
                )
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity)
            } else {
                VStack(spacing: 0) {
                    ForEach(filtered, id: \.item.id) { entry in
                        serialRow(index: entry.index, item: entry.item)
                        if entry.item.id != filtered.last?.item.id {
                            Divider()
                        }
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                )
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
        )
    }

    private func filterPill(title: String, value: SerialFilter) -> some View {
        let active = filter == value
        return Button(title) {
            filter = value
        }
        .font(.caption.weight(.semibold))
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(active ? Color.blue : Color(.tertiarySystemFill), in: Capsule())
        .foregroundStyle(active ? Color.white : Color.primary)
        .buttonStyle(.plain)
    }

    private func serialRow(index: Int, item: ULDRecord) -> some View {
        let isHighlighted = highlightedSerial == item.serial
        return HStack(spacing: 8) {
            Text("\(index)")
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)
                .frame(width: 24, alignment: .trailing)

            Text(item.fullCode)
                .font(.subheadline.weight(.bold).monospaced())

            if item.damaged {
                Text("DMG")
                    .font(.caption2.weight(.bold).monospaced())
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.red.opacity(0.16), in: RoundedRectangle(cornerRadius: 5))
                    .foregroundStyle(.red)
            }

            Spacer(minLength: 4)

            Button {
                if let updated = store.toggleULDDamaged(airlineCode: airlineCode, id: item.id) {
                    onToast(
                        updated.damaged
                            ? "Marked \(updated.fullCode) as damaged"
                            : "Cleared damaged mark on \(updated.fullCode)"
                    )
                }
            } label: {
                Text(item.damaged ? "Damaged" : "Mark DMG")
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(
                        item.damaged ? Color.red : Color(.tertiarySystemFill),
                        in: Capsule()
                    )
                    .foregroundStyle(item.damaged ? Color.white : Color.primary)
            }
            .buttonStyle(.plain)

            Button {
                store.removeULD(airlineCode: airlineCode, id: item.id)
                onToast("Removed \(item.fullCode)")
            } label: {
                Text("Remove")
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(Color(.tertiarySystemFill), in: Capsule())
                    .foregroundStyle(.red)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 10)
        .background(
            isHighlighted
                ? Color.orange.opacity(0.16)
                : (item.damaged ? Color.red.opacity(0.1) : Color(.secondarySystemGroupedBackground))
        )
    }
}
