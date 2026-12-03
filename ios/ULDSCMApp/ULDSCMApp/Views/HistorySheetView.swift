import SwiftUI
import UIKit

struct HistorySheetView: View {
    @Bindable var store: StockStore
    let onToast: (String) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if store.history.isEmpty {
                    ContentUnavailableView(
                        "No Saved SCMs",
                        systemImage: "clock.arrow.circlepath",
                        description: Text("Open an airline's SCM tab and tap Save to History.")
                    )
                } else {
                    ScrollView {
                        VStack(spacing: 10) {
                            ForEach(store.history) { item in
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack {
                                        Text(item.subject)
                                            .font(.subheadline.weight(.bold).monospaced())
                                        Spacer()
                                        Text("\(item.totalCount) AKE")
                                            .font(.caption2.weight(.semibold).monospaced())
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 3)
                                            .background(Color.green.opacity(0.16), in: Capsule())
                                            .foregroundStyle(.green)
                                    }

                                    Text("Saved \(item.savedAt.formatted(date: .abbreviated, time: .shortened))")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)

                                    ScrollView(.vertical) {
                                        Text(item.body)
                                            .font(.system(size: 12, design: .monospaced))
                                            .textSelection(.enabled)
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                    }
                                    .frame(maxHeight: 130)
                                    .padding(10)
                                    .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))

                                    HStack(spacing: 8) {
                                        Button("Copy SCM") {
                                            UIPasteboard.general.string = item.body
                                            onToast("Copied saved SCM")
                                        }
                                        .font(.caption.weight(.semibold))
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(Color.blue, in: Capsule())
                                        .foregroundStyle(.white)
                                        .buttonStyle(.plain)

                                        Button("Delete") {
                                            store.deleteHistoryItem(id: item.id)
                                        }
                                        .font(.caption.weight(.semibold))
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(Color(.tertiarySystemFill), in: Capsule())
                                        .foregroundStyle(.red)
                                        .buttonStyle(.plain)

                                        Spacer()
                                    }
                                }
                                .padding(12)
                                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 14)
                                        .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
                                )
                            }
                        }
                        .padding(14)
                    }
                    .background(Color(.systemGroupedBackground))
                }
            }
            .navigationTitle("Saved SCM History")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close") { dismiss() }
                }
            }
        }
    }
}
