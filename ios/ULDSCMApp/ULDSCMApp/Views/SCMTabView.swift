import SwiftUI
import UIKit

struct SCMTabView: View {
    @Bindable var store: StockStore
    let airlineCode: String
    let onComposeEmail: (EmailDraft) -> Void
    let onToast: (String) -> Void

    @State private var stationInput = ""
    @State private var timeInput = ""

    private var ulds: [ULDRecord] {
        store.ulds(for: airlineCode)
    }

    private var isCorrection: Bool {
        store.isCorrection(for: airlineCode)
    }

    private var subjectText: String {
        SCMFormatter.formatSCMSubject(
            airlineCode: airlineCode,
            date: store.settings.date,
            isCorrection: isCorrection
        )
    }

    private var formattedSCM: SCMFormatter.FormattedSCM {
        SCMFormatter.formatSCMMessage(
            station: store.settings.station,
            date: store.settings.date,
            time: store.settings.time,
            airlineCode: airlineCode,
            ulds: ulds
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            controlsGrid
            presetsRow
            subjectBox
            validationRow

            Text(formattedSCM.text)
                .font(.system(size: 13, weight: .regular, design: .monospaced))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color(.separator).opacity(0.4), lineWidth: 1)
                )

            HStack(spacing: 8) {
                Button {
                    UIPasteboard.general.string = formattedSCM.text
                    onToast("Copied IATA SCM")
                } label: {
                    Text("Copy SCM")
                        .font(.subheadline.weight(.bold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color.blue, in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(.white)
                }
                .buttonStyle(.plain)

                Button {
                    onComposeEmail(
                        EmailDraft(
                            recipient: store.settings.recipientEmail,
                            subject: subjectText,
                            body: formattedSCM.text
                        )
                    )
                } label: {
                    Text("Email Draft")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(.primary)
                }
                .buttonStyle(.plain)
            }

            HStack(spacing: 8) {
                ShareLink(
                    item: formattedSCM.text,
                    subject: Text(subjectText)
                ) {
                    Text("Share")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(.primary)
                }

                Button {
                    store.saveSnapshot(
                        airlineCode: airlineCode,
                        subject: subjectText,
                        body: formattedSCM.text,
                        totalCount: ulds.count
                    )
                    onToast("Saved \(airlineCode) SCM to history")
                } label: {
                    Text("Save to History")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(.primary)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color(.separator).opacity(0.35), lineWidth: 1)
        )
        .onAppear {
            stationInput = store.settings.station
            timeInput = store.settings.time
        }
        .onChange(of: store.settings.time) { _, newValue in
            if timeInput != newValue {
                timeInput = newValue
            }
        }
    }

    private var controlsGrid: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("STATION")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.secondary)
                    TextField("LHR", text: $stationInput)
                        .font(.subheadline.weight(.semibold).monospaced())
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .padding(.horizontal, 10)
                        .frame(height: 38)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
                        .onChange(of: stationInput) { _, val in
                            let clean = SCMFormatter.normalizeStationCode(val)
                            if val != clean { stationInput = clean }
                            if !clean.isEmpty {
                                store.updateStation(clean)
                            }
                        }
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text("TIME")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.secondary)
                    TextField("0600", text: $timeInput)
                        .font(.subheadline.weight(.semibold).monospaced())
                        .keyboardType(.numberPad)
                        .padding(.horizontal, 10)
                        .frame(height: 38)
                        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
                        .onChange(of: timeInput) { _, val in
                            let digits = String(val.filter(\.isNumber).prefix(4))
                            if val != digits { timeInput = digits }
                            if digits.count == 4 {
                                store.updateTime(digits)
                            }
                        }
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("DATE")
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(.secondary)
                HStack {
                    Spacer()
                    DatePicker(
                        "SCM Date",
                        selection: Binding(
                            get: { store.settings.date },
                            set: { store.updateDate($0) }
                        ),
                        displayedComponents: .date
                    )
                    .labelsHidden()
                    Spacer()
                }
                .frame(height: 38)
                .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
            }
        }
    }

    private var presetsRow: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                ForEach(["0600", "1200", "1800"], id: \.self) { preset in
                    let active = store.settings.time == preset
                    Button(preset) {
                        store.updateTime(preset)
                    }
                    .font(.caption.weight(.semibold).monospaced())
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(active ? Color.blue : Color(.tertiarySystemFill), in: Capsule())
                    .foregroundStyle(active ? Color.white : Color.primary)
                    .buttonStyle(.plain)
                }

                Button("Now") {
                    store.updateTime("")
                }
                .font(.caption.weight(.semibold).monospaced())
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(Color(.tertiarySystemFill), in: Capsule())
                .foregroundStyle(.primary)
                .buttonStyle(.plain)

                Spacer()
            }

            Toggle(isOn: Binding(
                get: { isCorrection },
                set: { store.setCorrection(airlineCode: airlineCode, enabled: $0) }
            )) {
                Text("***CORRECTION***")
                    .font(.caption.weight(.bold).monospaced())
            }
            .toggleStyle(.switch)
            .tint(.orange)
        }
    }

    private var subjectBox: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("EMAIL SUBJECT")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(subjectText)
                    .font(.caption.weight(.bold).monospaced())
                    .textSelection(.enabled)
            }

            Spacer()

            Button("Copy") {
                UIPasteboard.general.string = subjectText
                onToast("Copied email subject")
            }
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Color(.secondarySystemGroupedBackground), in: Capsule())
            .foregroundStyle(.primary)
            .buttonStyle(.plain)
        }
        .padding(10)
        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
    }

    private var validationRow: some View {
        HStack {
            Text(formattedSCM.isEmpty ? "No AKE serials logged" : "IATA SCM Valid · 5/line · No signature")
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(
                    (formattedSCM.isEmpty ? Color.orange : Color.green).opacity(0.16),
                    in: Capsule()
                )
                .foregroundStyle(formattedSCM.isEmpty ? Color.orange : Color.green)

            Spacer()

            Text("\(formattedSCM.lineCount) line\(formattedSCM.lineCount == 1 ? "" : "s") · \(formattedSCM.totalCount) AKE")
                .font(.caption2.monospaced())
                .foregroundStyle(.secondary)
        }
    }
}
