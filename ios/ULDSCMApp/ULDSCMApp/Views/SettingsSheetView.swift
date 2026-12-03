import SwiftUI

struct SettingsSheetView: View {
    @Bindable var store: StockStore
    let onToast: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var recipientInput = ""
    @State private var newAirlineInput = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Email") {
                    TextField("Default recipient (optional)", text: $recipientInput)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onChange(of: recipientInput) { _, val in
                            store.updateRecipientEmail(val)
                        }
                }

                Section("Ramp Entry & Feedback") {
                    Toggle(isOn: Binding(
                        get: { store.settings.autoAddFiveDigits },
                        set: { store.setAutoAddFiveDigits($0) }
                    )) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Auto-add on 5th digit")
                            Text("Logs AKE serial immediately without tapping Add")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }

                    Toggle(isOn: Binding(
                        get: { store.settings.soundFeedback },
                        set: { enabled in
                            store.setSoundFeedback(enabled)
                            if enabled {
                                SoundFeedback.shared.play(
                                    .plus,
                                    soundEnabled: true,
                                    hapticEnabled: store.settings.hapticFeedback
                                )
                            }
                        }
                    )) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Audible click")
                            Text("Click sound on + / − counter, keypad & duplicate alerts")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }

                    Toggle(isOn: Binding(
                        get: { store.settings.hapticFeedback },
                        set: { store.setHapticFeedback($0) }
                    )) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Haptic feedback")
                            Text("Tactile vibration on counter taps and alerts")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Section("Appearance") {
                    Picker("Theme", selection: Binding(
                        get: { store.settings.theme },
                        set: { store.setTheme($0) }
                    )) {
                        ForEach(AppTheme.allCases) { theme in
                            Text(theme.label).tag(theme)
                        }
                    }
                    .pickerStyle(.segmented)
                }

                Section("Airline Presets (AKE)") {
                    HStack(spacing: 8) {
                        TextField("Add code (e.g. QR)", text: $newAirlineInput)
                            .font(.body.monospaced())
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .onChange(of: newAirlineInput) { _, val in
                                let clean = SCMFormatter.normalizeAirlineCode(val)
                                if val != clean { newAirlineInput = clean }
                            }

                        Button("Add") {
                            let res = store.addAirline(newAirlineInput)
                            switch res {
                            case .added(let code):
                                newAirlineInput = ""
                                onToast("Added airline \(code)")
                            case .invalid(let msg), .duplicate(let msg):
                                onToast(msg)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(newAirlineInput.count < 2)
                    }

                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 8)], spacing: 8) {
                        ForEach(store.airlines, id: \.self) { code in
                            HStack(spacing: 4) {
                                Text(code)
                                    .font(.subheadline.weight(.bold).monospaced())
                                if store.airlines.count > 1 {
                                    Button {
                                        store.removeAirline(code)
                                        onToast("Removed \(code)")
                                    } label: {
                                        Image(systemName: "xmark.circle.fill")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel("Remove airline \(code)")
                                }
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Color(.tertiarySystemFill), in: Capsule())
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .navigationTitle("Settings & Airlines")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close") { dismiss() }
                }
            }
            .onAppear {
                recipientInput = store.settings.recipientEmail
            }
        }
    }
}
