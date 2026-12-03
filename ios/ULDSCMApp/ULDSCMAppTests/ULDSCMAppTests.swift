import XCTest
@testable import ULDSCMApp

@MainActor
final class ULDSCMAppTests: XCTestCase {
    private func fixedDate(year: Int, month: Int, day: Int) -> Date {
        var comps = DateComponents()
        comps.year = year
        comps.month = month
        comps.day = day
        comps.hour = 12
        return Calendar.current.date(from: comps)!
    }

    func testDefaultAirlinesIncludeWBAndWY() {
        let store = StockStore(storageURL: nil)
        XCTAssertEqual(store.airlines, ["AH", "AT", "BI", "HY", "J2", "KU", "LY", "MH", "R7", "VN", "WB", "WY"])
        XCTAssertTrue(store.settings.soundFeedback)
        XCTAssertTrue(store.settings.hapticFeedback)
        XCTAssertTrue(store.settings.autoAddFiveDigits)
    }

    func testIATASCMChunkingFivePerLine() {
        let date = fixedDate(year: 2026, month: 11, day: 30)
        let serials = ["51937", "50251", "55313", "51496", "50366", "51631"]
        let records = serials.map { ULDRecord(serial: $0, airlineCode: "VN") }

        let result = SCMFormatter.formatSCMMessage(
            station: "LHR",
            date: date,
            time: "0600",
            airlineCode: "VN",
            ulds: records
        )

        XCTAssertEqual(result.lineCount, 2)
        XCTAssertEqual(result.totalCount, 6)
        XCTAssertFalse(result.isEmpty)
        XCTAssertEqual(
            result.text,
            """
            LHR.30NOV/0600
            .AKE51937VN/50251VN/55313VN/51496VN/50366VN.T05
            .AKE51631VN.T01

            TOTAL : 6
            """
        )
    }

    func testSCMSubjectWithAndWithoutCorrection() {
        let date = fixedDate(year: 2026, month: 11, day: 30)
        XCTAssertEqual(
            SCMFormatter.formatSCMSubject(airlineCode: "VN", date: date, isCorrection: false),
            "VN SCM 30 NOV 26"
        )
        XCTAssertEqual(
            SCMFormatter.formatSCMSubject(airlineCode: "VN", date: date, isCorrection: true),
            "VN SCM 30 NOV 26 ***CORRECTION***"
        )
    }

    func testDamagedTrackingIncludedInMainSCMAndGlobalDamagedExport() {
        let store = StockStore(storageURL: nil)
        let date = fixedDate(year: 2026, month: 11, day: 30)

        let r1 = store.addULD(airlineCode: "VN", rawSerial: "51937", damaged: true)
        let r2 = store.addULD(airlineCode: "VN", rawSerial: "50251", damaged: false)
        _ = store.addULD(airlineCode: "MH", rawSerial: "12345", damaged: true)

        guard case .added(let vnDamaged) = r1, case .added(let vnNormal) = r2 else {
            XCTFail("Expected ULD additions to succeed")
            return
        }

        // Duplicate rejected
        let dup = store.addULD(airlineCode: "VN", rawSerial: "51937")
        guard case .duplicate = dup else {
            XCTFail("Expected duplicate detection")
            return
        }

        // Main SCM still includes damaged AKEs
        let vnScm = SCMFormatter.formatSCMMessage(
            station: "LHR",
            date: date,
            time: "0600",
            airlineCode: "VN",
            ulds: store.ulds(for: "VN")
        )
        XCTAssertEqual(vnScm.totalCount, 2)

        // Global damaged export contains only damaged AKEs across airlines
        let globalDamaged = SCMFormatter.formatDamagedList(
            station: "LHR",
            date: date,
            time: "0600",
            ulds: store.allDamagedULDs()
        )
        XCTAssertEqual(globalDamaged.totalCount, 2)
        XCTAssertTrue(globalDamaged.text.contains("AKE12345MH"))
        XCTAssertTrue(globalDamaged.text.contains("AKE51937VN"))
        XCTAssertFalse(globalDamaged.text.contains("50251"))

        // Toggling damaged flips state
        let toggled = store.toggleULDDamaged(airlineCode: "VN", id: vnNormal.id)
        XCTAssertEqual(toggled?.damaged, true)
        XCTAssertEqual(store.grandDamagedTotal, 3)

        // Reset all clears counts and serials
        store.clearAllStock()
        XCTAssertEqual(store.grandTotal, 0)
        XCTAssertEqual(store.totalSerialCount, 0)
        XCTAssertEqual(store.grandDamagedTotal, 0)
        _ = vnDamaged
    }
}
