import Foundation
import SwiftUI

enum AppTheme: String, Codable, CaseIterable, Identifiable {
    case auto
    case light
    case dark

    var id: String { rawValue }

    var label: String {
        switch self {
        case .auto: return "Auto"
        case .light: return "Light"
        case .dark: return "Dark"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .auto: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

struct ULDRecord: Identifiable, Codable, Equatable, Hashable {
    let id: UUID
    let serial: String
    let uldType: String
    let airlineCode: String
    var damaged: Bool
    let addedAt: Date
    let method: String

    init(
        id: UUID = UUID(),
        serial: String,
        uldType: String = SCMFormatter.defaultULDType,
        airlineCode: String,
        damaged: Bool = false,
        addedAt: Date = Date(),
        method: String = "keypad"
    ) {
        self.id = id
        self.serial = serial
        self.uldType = uldType
        self.airlineCode = airlineCode
        self.damaged = damaged
        self.addedAt = addedAt
        self.method = method
    }

    var fullCode: String {
        "\(uldType)\(serial)\(airlineCode)"
    }
}

struct AppSettings: Codable, Equatable {
    var station: String
    var date: Date
    var time: String
    var recipientEmail: String
    var autoAddFiveDigits: Bool
    var soundFeedback: Bool
    var hapticFeedback: Bool
    var theme: AppTheme

    static func defaultSettings(now: Date = Date()) -> AppSettings {
        AppSettings(
            station: "LHR",
            date: now,
            time: "0600",
            recipientEmail: "",
            autoAddFiveDigits: true,
            soundFeedback: true,
            hapticFeedback: true,
            theme: .auto
        )
    }
}

struct SCMSnapshot: Identifiable, Codable, Equatable {
    let id: UUID
    let savedAt: Date
    let airlineCode: String
    let subject: String
    let body: String
    let totalCount: Int

    init(
        id: UUID = UUID(),
        savedAt: Date = Date(),
        airlineCode: String,
        subject: String,
        body: String,
        totalCount: Int
    ) {
        self.id = id
        self.savedAt = savedAt
        self.airlineCode = airlineCode
        self.subject = subject
        self.body = body
        self.totalCount = totalCount
    }
}

struct AirlineSummary: Identifiable, Equatable {
    let code: String
    let serialCount: Int
    let damagedCount: Int
    let manualTally: Int?
    let effectiveCount: Int
    let mismatch: Bool

    var id: String { code }
}

struct PersistedStockState: Codable, Equatable {
    var airlines: [String]
    var uldsByAirline: [String: [ULDRecord]]
    var manualTallyByAirline: [String: Int]
    var settings: AppSettings
    var correctionByAirline: [String: Bool]
    var history: [SCMSnapshot]

    static func defaultState(now: Date = Date()) -> PersistedStockState {
        PersistedStockState(
            airlines: StockStore.defaultAirlines,
            uldsByAirline: [:],
            manualTallyByAirline: [:],
            settings: AppSettings.defaultSettings(now: now),
            correctionByAirline: [:],
            history: []
        )
    }
}

enum AddULDResult: Equatable {
    case added(ULDRecord)
    case invalidAirline(String)
    case invalidSerial(String)
    case duplicate(index: Int, message: String)
}

enum AddAirlineResult: Equatable {
    case added(String)
    case invalid(String)
    case duplicate(String)
}
