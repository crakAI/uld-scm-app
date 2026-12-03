import Foundation
import Observation

@MainActor
@Observable
final class StockStore {
    nonisolated static let defaultAirlines: [String] = [
        "AH", "AT", "BI", "HY", "J2", "KU", "LY", "MH", "R7", "VN", "WB", "WY",
    ]

    private let storageURL: URL?

    var state: PersistedStockState

    init(storageURL: URL? = StockStore.defaultStorageURL()) {
        self.storageURL = storageURL
        self.state = StockStore.load(from: storageURL)
    }

    nonisolated static func defaultStorageURL() -> URL? {
        guard let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            return nil
        }
        let appDir = dir.appendingPathComponent("ULDSCMApp", isDirectory: true)
        try? FileManager.default.createDirectory(at: appDir, withIntermediateDirectories: true)
        return appDir.appendingPathComponent("uld_scm_stock_state_v1.json")
    }

    private static func load(from url: URL?) -> PersistedStockState {
        let fallback = PersistedStockState.defaultState()
        guard let url, let data = try? Data(contentsOf: url) else {
            return fallback
        }
        do {
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            var decoded = try decoder.decode(PersistedStockState.self, from: data)
            if decoded.airlines.isEmpty {
                decoded.airlines = defaultAirlines
            }
            return decoded
        } catch {
            return fallback
        }
    }

    func save() {
        guard let storageURL else { return }
        do {
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(state)
            try data.write(to: storageURL, options: [.atomic])
        } catch {
            // Ignore write errors in restricted storage environments
        }
    }

    // MARK: - Queries

    var airlines: [String] { state.airlines }
    var settings: AppSettings { state.settings }
    var history: [SCMSnapshot] { state.history }

    func ulds(for airlineCode: String) -> [ULDRecord] {
        state.uldsByAirline[airlineCode] ?? []
    }

    func damagedULDs(for airlineCode: String) -> [ULDRecord] {
        ulds(for: airlineCode).filter(\.damaged)
    }

    func allDamagedULDs() -> [ULDRecord] {
        var result: [ULDRecord] = []
        for code in state.airlines {
            result.append(contentsOf: damagedULDs(for: code))
        }
        return result
    }

    func manualTally(for airlineCode: String) -> Int? {
        state.manualTallyByAirline[airlineCode]
    }

    func effectiveCount(for airlineCode: String) -> Int {
        manualTally(for: airlineCode) ?? ulds(for: airlineCode).count
    }

    func isCorrection(for airlineCode: String) -> Bool {
        state.correctionByAirline[airlineCode] ?? false
    }

    func airlineSummaries() -> [AirlineSummary] {
        state.airlines.map { code in
            let list = ulds(for: code)
            let manual = manualTally(for: code)
            let serialCount = list.count
            let damagedCount = list.filter(\.damaged).count
            let effective = manual ?? serialCount
            return AirlineSummary(
                code: code,
                serialCount: serialCount,
                damagedCount: damagedCount,
                manualTally: manual,
                effectiveCount: effective,
                mismatch: manual != nil && manual != serialCount
            )
        }
    }

    var grandTotal: Int {
        airlineSummaries().reduce(0) { $0 + $1.effectiveCount }
    }

    var totalSerialCount: Int {
        airlineSummaries().reduce(0) { $0 + $1.serialCount }
    }

    var grandDamagedTotal: Int {
        airlineSummaries().reduce(0) { $0 + $1.damagedCount }
    }

    var activeAirlinesCount: Int {
        airlineSummaries().filter { $0.effectiveCount > 0 }.count
    }

    var hasAnyStock: Bool {
        grandTotal > 0 || totalSerialCount > 0
    }

    // MARK: - Mutations

    @discardableResult
    func addULD(
        airlineCode: String,
        rawSerial: String,
        method: String = "keypad",
        damaged: Bool = false
    ) -> AddULDResult {
        let code = SCMFormatter.normalizeAirlineCode(airlineCode)
        let serial = SCMFormatter.normalizeSerial(rawSerial)

        guard SCMFormatter.isValidAirlineCode(code) else {
            return .invalidAirline("Invalid airline code")
        }
        guard SCMFormatter.isValidSerial(serial) else {
            return .invalidSerial("Enter 4 or 5 digits")
        }

        if !state.airlines.contains(code) {
            state.airlines = (state.airlines + [code]).sorted()
        }

        let list = ulds(for: code)
        if let dupIndex = list.firstIndex(where: { $0.serial == serial }) {
            let msg = "Duplicate: \(SCMFormatter.defaultULDType)\(serial)\(code) already logged (#\(dupIndex + 1))"
            return .duplicate(index: dupIndex, message: msg)
        }

        let record = ULDRecord(
            serial: serial,
            uldType: SCMFormatter.defaultULDType,
            airlineCode: code,
            damaged: damaged,
            method: method
        )

        var nextList = list
        nextList.append(record)
        state.uldsByAirline[code] = nextList

        if let manual = manualTally(for: code), nextList.count >= manual {
            state.manualTallyByAirline.removeValue(forKey: code)
        }

        save()
        return .added(record)
    }

    @discardableResult
    func toggleULDDamaged(airlineCode: String, id: UUID) -> ULDRecord? {
        var list = ulds(for: airlineCode)
        guard let idx = list.firstIndex(where: { $0.id == id }) else { return nil }
        list[idx].damaged.toggle()
        let updated = list[idx]
        state.uldsByAirline[airlineCode] = list
        save()
        return updated
    }

    func removeULD(airlineCode: String, id: UUID) {
        let nextList = ulds(for: airlineCode).filter { $0.id != id }
        state.uldsByAirline[airlineCode] = nextList
        save()
    }

    @discardableResult
    func undoLastULD(airlineCode: String) -> ULDRecord? {
        var list = ulds(for: airlineCode)
        guard let removed = list.popLast() else { return nil }
        state.uldsByAirline[airlineCode] = list
        save()
        return removed
    }

    func adjustTally(airlineCode: String, delta: Int) {
        let current = effectiveCount(for: airlineCode)
        let next = max(0, current + delta)
        let serialCount = ulds(for: airlineCode).count
        if next == serialCount {
            state.manualTallyByAirline.removeValue(forKey: airlineCode)
        } else {
            state.manualTallyByAirline[airlineCode] = next
        }
        save()
    }

    func syncTallyToSerials(airlineCode: String) {
        state.manualTallyByAirline.removeValue(forKey: airlineCode)
        save()
    }

    func clearAirline(_ airlineCode: String) {
        state.uldsByAirline.removeValue(forKey: airlineCode)
        state.manualTallyByAirline.removeValue(forKey: airlineCode)
        state.correctionByAirline.removeValue(forKey: airlineCode)
        save()
    }

    func clearAllStock() {
        state.uldsByAirline = [:]
        state.manualTallyByAirline = [:]
        state.correctionByAirline = [:]
        save()
    }

    @discardableResult
    func addAirline(_ rawCode: String) -> AddAirlineResult {
        let code = SCMFormatter.normalizeAirlineCode(rawCode)
        guard SCMFormatter.isValidAirlineCode(code) else {
            return .invalid("Use a 2-character IATA code (e.g. QR, EY, J2)")
        }
        guard !state.airlines.contains(code) else {
            return .duplicate("\(code) is already in your list")
        }
        state.airlines = (state.airlines + [code]).sorted()
        save()
        return .added(code)
    }

    func removeAirline(_ code: String) {
        guard state.airlines.count > 1 else { return }
        state.airlines.removeAll { $0 == code }
        state.uldsByAirline.removeValue(forKey: code)
        state.manualTallyByAirline.removeValue(forKey: code)
        state.correctionByAirline.removeValue(forKey: code)
        save()
    }

    func setCorrection(airlineCode: String, enabled: Bool) {
        state.correctionByAirline[airlineCode] = enabled
        save()
    }

    func updateStation(_ raw: String) {
        let clean = SCMFormatter.normalizeStationCode(raw)
        state.settings.station = clean.isEmpty ? "LHR" : clean
        save()
    }

    func updateDate(_ date: Date) {
        state.settings.date = date
        save()
    }

    func updateTime(_ raw: String) {
        state.settings.time = SCMFormatter.normalizeTime(raw)
        save()
    }

    func updateRecipientEmail(_ email: String) {
        state.settings.recipientEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        save()
    }

    func setAutoAddFiveDigits(_ enabled: Bool) {
        state.settings.autoAddFiveDigits = enabled
        save()
    }

    func setSoundFeedback(_ enabled: Bool) {
        state.settings.soundFeedback = enabled
        save()
    }

    func setHapticFeedback(_ enabled: Bool) {
        state.settings.hapticFeedback = enabled
        save()
    }

    func setTheme(_ theme: AppTheme) {
        state.settings.theme = theme
        save()
    }

    @discardableResult
    func saveSnapshot(airlineCode: String, subject: String, body: String, totalCount: Int) -> SCMSnapshot {
        let entry = SCMSnapshot(
            airlineCode: airlineCode,
            subject: subject,
            body: body,
            totalCount: totalCount
        )
        state.history = Array(([entry] + state.history).prefix(40))
        save()
        return entry
    }

    func deleteHistoryItem(id: UUID) {
        state.history.removeAll { $0.id == id }
        save()
    }
}
