import SwiftUI
import UIKit

enum SummarySheetTab: String, CaseIterable, Identifiable {
    case stock
    case damaged

    var id: String { rawValue }
}

struct SummarySheetView: View {
    @Bindable var store: StockStore
    let onComposeEmail: (EmailDraft) -> Void
    let onToast: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var activeTab: SummarySheetTab
    @State private var showResetConfirm = false
    @State private var showFileExporter = false

    init(
        store: StockStore,
        initialTab: SummarySheetTab,
        onComposeEmail: @escaping (EmailDraft) -> Void,
        onToast: @escaping (String) -> Void
    ) {
        self.store = store
        self._activeTab = State(initialValue: initialTab)
        self.onComposeEmail = onComposeEmail
        self.onToast = onToast
    }

    private var summaryText: String {
        SCMFormatter.formatDailySummary(
            station: store.settings.station,
            date: store.settings.date,
            time: store.settings.time,
            airlines: store.airlineSummaries()
        )
    }

    private var damagedReport: SCMFormatter.FormattedDamagedList {
        SCMFormatter.formatDamagedList(
            station: store.settings.station,
            date: store.settings.date,
            time: store.settings.time,
            ulds: store.allDamagedULDs()
        )
    }

    private var damagedSubject: String {
        SCMFormatter.formatDamagedSubject(
            station: store.settings.station,
            date: store.settings.date
        )
    }

    private var damagedFilename: String {
        let iso = SCMFormatter.formatDateParts(store.settings.date).isoDate
        return "\(store.settings.station)-damaged-ake-\(iso).txt"
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    Picker("Summary View", selection: $activeTab) {
                        Text("Stock Summary").tag(SummarySheetTab.stock)
                        Text("Damaged (\(damagedReport.totalCount))").tag(SummarySheetTab.damaged)
                    }
                    .pickerStyle(.segmented)

                    if activeTab == .stock {
                        stockSummaryContent
                    } else {
                        damagedExportContent
                    }
                }
                .padding(14)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Daily Stock Summary")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close") { dismiss() }
                }
            }
            .alert("Reset Shift", isPresented: $showResetConfirm) {
                Button("Cancel", role: .cancel) {}
                Button("Reset Shift", role: .destructive) {
                    store.clearAllStock()
                    onToast("Shift reset")
                    dismiss()
                }
            } message: {
                Text("Reset ALL airline counts and AKE serials for a new shift?")
            }
            .fileExporter(
                isPresented: $showFileExporter,
                document: PlainTextDocument(text: damagedReport.text),
                contentType: .plainText,
                defaultFilename: damagedFilename
            ) { result in
                if case .success = result {
                    onToast("Exported \(damagedFilename)")
                }
            }
        }
    }

    private var stockSummaryContent: some View {
        VStack(spacing: 12) {
            Text(summaryText)
                .font(.system(size: 13, weight: .regular, design: .monospaced))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                )

            HStack(spacing: 8) {
                Button {
                    UIPasteboard.general.string = summaryText
                    onToast("Copied daily summary")
                } label: {
                    Text("Copy Summary")
                        .font(.subheadline.weight(.bold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color.blue, in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(.white)
                }
                .buttonStyle(.plain)

                Button {
                    showResetConfirm = true
                } label: {
                    Text("Reset Shift")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                        .foregroundStyle(.red)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var damagedExportContent: some View {
        VStack(spacing: 12) {
            Text(damagedReport.text)
                .font(.system(size: 13, weight: .regular, design: .monospaced))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                )

            HStack(spacing: 8) {
                Button {
                    UIPasteboard.general.string = damagedReport.text
                    onToast("Copied all damaged AKEs")
                } label: {
                    Text("Copy Damaged")
                        .font(.subheadline.weight(.bold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color.blue, in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(.white)
                }
                .buttonStyle(.plain)

                Button {
                    dismiss()
                    onComposeEmail(
                        EmailDraft(
                            recipient: store.settings.recipientEmail,
                            subject: damagedSubject,
                            body: damagedReport.text
                        )
                    )
                } label: {
                    Text("Email Draft")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                        .foregroundStyle(.primary)
                }
                .buttonStyle(.plain)
            }

            HStack(spacing: 8) {
                ShareLink(
                    item: damagedReport.text,
                    subject: Text(damagedSubject)
                ) {
                    Text("Share")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                        .foregroundStyle(.primary)
                }

                Button {
                    showFileExporter = true
                } label: {
                    Text("Save (.txt)")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                        )
                        .foregroundStyle(.primary)
                }
                .buttonStyle(.plain)
            }
        }
    }
}
