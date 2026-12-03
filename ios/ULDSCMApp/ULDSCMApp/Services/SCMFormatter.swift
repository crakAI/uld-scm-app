import Foundation

/// Pure IATA SCM (Stock Control Message), Damaged AKE export, and Daily Summary formatting utilities.
enum SCMFormatter {
    static let defaultULDType = "AKE"
    static let maxULDsPerLine = 5

    private static let monthsShort = [
        "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
        "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
    ]

    struct DateParts: Equatable {
        let scmDate: String     // e.g. "30NOV"
        let subjectDate: String // e.g. "30 NOV 26"
        let isoDate: String     // e.g. "2026-11-30"
    }

    struct FormattedSCM: Equatable {
        let text: String
        let lineCount: Int
        let totalCount: Int
        let isEmpty: Bool
    }

    struct FormattedDamagedList: Equatable {
        let text: String
        let totalCount: Int
        let isEmpty: Bool
    }

    static func formatDateParts(_ date: Date, calendar: Calendar = .current) -> DateParts {
        let comps = calendar.dateComponents([.year, .month, .day], from: date)
        let year = comps.year ?? 2026
        let month = max(1, min(12, comps.month ?? 1))
        let day = max(1, min(31, comps.day ?? 1))

        let dd = String(format: "%02d", day)
        let mmm = monthsShort[month - 1]
        let yy = String(format: "%02d", year % 100)
        let mm = String(format: "%02d", month)

        return DateParts(
            scmDate: "\(dd)\(mmm)",
            subjectDate: "\(dd) \(mmm) \(yy)",
            isoDate: "\(year)-\(mm)-\(dd)"
        )
    }

    static func normalizeTime(_ raw: String, now: Date = Date(), calendar: Calendar = .current) -> String {
        let digits = String(raw.filter(\.isNumber).prefix(4))
        if digits.count == 4,
           let hhRaw = Int(digits.prefix(2)),
           let mmRaw = Int(digits.suffix(2)) {
            let hh = min(23, max(0, hhRaw))
            let mm = min(59, max(0, mmRaw))
            return String(format: "%02d%02d", hh, mm)
        }
        let comps = calendar.dateComponents([.hour, .minute], from: now)
        return String(format: "%02d%02d", comps.hour ?? 0, comps.minute ?? 0)
    }

    static func normalizeSerial(_ raw: String) -> String {
        String(raw.filter(\.isNumber).prefix(5))
    }

    static func isValidSerial(_ serial: String) -> Bool {
        (serial.count == 4 || serial.count == 5) && serial.allSatisfy(\.isNumber)
    }

    static func normalizeAirlineCode(_ raw: String) -> String {
        let filtered = raw.uppercased().filter { ch in
            (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9")
        }
        return String(filtered.prefix(2))
    }

    static func isValidAirlineCode(_ code: String) -> Bool {
        code.count == 2 && code.allSatisfy { ch in
            (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9")
        }
    }

    static func normalizeStationCode(_ raw: String) -> String {
        let filtered = raw.uppercased().filter { $0 >= "A" && $0 <= "Z" }
        return String(filtered.prefix(3))
    }

    static func formatSCMSubject(airlineCode: String, date: Date, isCorrection: Bool = false) -> String {
        let code = normalizeAirlineCode(airlineCode)
        let cleanCode = code.isEmpty ? "XX" : code
        let parts = formatDateParts(date)
        return "\(cleanCode) SCM \(parts.subjectDate)\(isCorrection ? " ***CORRECTION***" : "")"
    }

    static func formatSCMMessage(
        station: String = "LHR",
        date: Date,
        time: String = "0600",
        airlineCode: String,
        ulds: [ULDRecord],
        uldType: String = defaultULDType
    ) -> FormattedSCM {
        let cleanStationRaw = normalizeStationCode(station)
        let cleanStation = cleanStationRaw.isEmpty ? "LHR" : cleanStationRaw
        let parts = formatDateParts(date)
        let cleanTime = normalizeTime(time)
        let cleanOwner = normalizeAirlineCode(airlineCode)
        let header = "\(cleanStation).\(parts.scmDate)/\(cleanTime)"

        // Preserve insertion order of ULD types
        var typeOrder: [String] = []
        var grouped: [String: [(serial: String, owner: String)]] = [:]

        for item in ulds {
            let type = (item.uldType.isEmpty ? uldType : item.uldType).uppercased()
            let serial = normalizeSerial(item.serial)
            let ownerCandidate = normalizeAirlineCode(item.airlineCode)
            let owner = ownerCandidate.isEmpty ? cleanOwner : ownerCandidate
            guard isValidSerial(serial), isValidAirlineCode(owner) else { continue }
            if grouped[type] == nil {
                typeOrder.append(type)
                grouped[type] = []
            }
            grouped[type]?.append((serial: serial, owner: owner))
        }

        var bodyLines: [String] = []
        var totalCount = 0

        for type in typeOrder {
            guard let entries = grouped[type] else { continue }
            var index = 0
            while index < entries.count {
                let end = min(index + maxULDsPerLine, entries.count)
                let chunk = entries[index..<end]
                let joined = chunk.map { "\($0.serial)\($0.owner)" }.joined(separator: "/")
                let lineTotal = String(format: "%02d", chunk.count)
                bodyLines.append(".\(type)\(joined).T\(lineTotal)")
                totalCount += chunk.count
                index = end
            }
        }

        if bodyLines.isEmpty {
            return FormattedSCM(
                text: "\(header)\nNIL\n\nTOTAL : 0",
                lineCount: 0,
                totalCount: 0,
                isEmpty: true
            )
        }

        return FormattedSCM(
            text: "\(header)\n\(bodyLines.joined(separator: "\n"))\n\nTOTAL : \(totalCount)",
            lineCount: bodyLines.count,
            totalCount: totalCount,
            isEmpty: false
        )
    }

    static func formatDamagedSubject(station: String = "LHR", airlineCode: String = "", date: Date) -> String {
        let code = normalizeAirlineCode(airlineCode)
        let cleanStationRaw = normalizeStationCode(station)
        let cleanStation = cleanStationRaw.isEmpty ? "LHR" : cleanStationRaw
        let parts = formatDateParts(date)
        return "\(code.isEmpty ? cleanStation : code) DAMAGED AKE \(parts.subjectDate)"
    }

    static func formatDamagedList(
        station: String = "LHR",
        date: Date,
        time: String = "0600",
        airlineCode: String = "",
        ulds: [ULDRecord],
        uldType: String = defaultULDType
    ) -> FormattedDamagedList {
        let cleanStationRaw = normalizeStationCode(station)
        let cleanStation = cleanStationRaw.isEmpty ? "LHR" : cleanStationRaw
        let parts = formatDateParts(date)
        let cleanTime = normalizeTime(time)
        let cleanOwner = normalizeAirlineCode(airlineCode)

        let header = cleanOwner.isEmpty
            ? "\(cleanStation) DAMAGED AKE \(parts.scmDate)/\(cleanTime)"
            : "\(cleanStation) DAMAGED AKE - \(cleanOwner) \(parts.scmDate)/\(cleanTime)"

        var lines: [String] = []
        for item in ulds where item.damaged {
            let type = (item.uldType.isEmpty ? uldType : item.uldType).uppercased()
            let serial = normalizeSerial(item.serial)
            let ownerCandidate = normalizeAirlineCode(item.airlineCode)
            let owner = ownerCandidate.isEmpty ? cleanOwner : ownerCandidate
            guard isValidSerial(serial), isValidAirlineCode(owner) else { continue }
            lines.append("\(type)\(serial)\(owner)")
        }

        if lines.isEmpty {
            return FormattedDamagedList(
                text: "\(header)\nNIL\n\nTOTAL DAMAGED : 0",
                totalCount: 0,
                isEmpty: true
            )
        }

        return FormattedDamagedList(
            text: "\(header)\n\n\(lines.joined(separator: "\n"))\n\nTOTAL DAMAGED : \(lines.count)",
            totalCount: lines.count,
            isEmpty: false
        )
    }

    static func formatDailySummary(
        station: String = "LHR",
        date: Date,
        time: String = "0600",
        airlines: [AirlineSummary]
    ) -> String {
        let cleanStationRaw = normalizeStationCode(station)
        let cleanStation = cleanStationRaw.isEmpty ? "LHR" : cleanStationRaw
        let parts = formatDateParts(date)
        let cleanTime = normalizeTime(time)

        var lines = ["\(cleanStation) ULD COUNT \(parts.scmDate)/\(cleanTime)", ""]
        var grandTotal = 0
        var grandDamaged = 0

        for item in airlines {
            let count = item.effectiveCount
            let damaged = item.damagedCount
            grandTotal += count
            grandDamaged += damaged

            var notes: [String] = []
            if let manual = item.manualTally, manual != item.serialCount {
                notes.append("\(item.serialCount) serials")
            }
            if damaged > 0 {
                notes.append("\(damaged) damaged")
            }
            let detail = notes.isEmpty ? "" : " (\(notes.joined(separator: ", ")))"
            lines.append("\(item.code) : \(count)\(detail)")
        }

        lines.append("")
        lines.append("TOTAL : \(grandTotal)")
        if grandDamaged > 0 {
            lines.append("TOTAL DAMAGED : \(grandDamaged)")
        }
        return lines.joined(separator: "\n")
    }
}
