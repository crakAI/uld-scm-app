# ULD SCM — Native iOS App (SwiftUI)

Native iOS 17+ SwiftUI port of the ULD Stock & IATA SCM app, ready to open in Xcode and run directly on your iPhone or distribute via TestFlight.

## Run on Your iPhone (Xcode on Mac)

1. Pull or clone the repo on your Mac and open:
   ```
   ios/ULDSCMApp/ULDSCMApp.xcodeproj
   ```
2. In Xcode, click the **ULDSCMApp** project at the top of the left sidebar → select the **ULDSCMApp** target → open **Signing & Capabilities**.
3. Under **Team**, choose your Apple ID (free Personal Team works for installing on your own iPhone; a paid Apple Developer account enables TestFlight for your team).
   - If Xcode says the bundle identifier is taken, change **Bundle Identifier** from `com.crakai.uldscm` to something unique (e.g. `com.yourname.uldscm`).
4. Connect your iPhone via USB (or Wi-Fi), select it in the device dropdown at the top of Xcode, and press **Run (`⌘R`)**.
   - On first install with a free Apple ID, trust your developer certificate on iPhone under **Settings → General → VPN & Device Management**.

## Distribute to Your Team via TestFlight

1. Select **Any iOS Device (arm64)** as the destination in Xcode.
2. Choose **Product → Archive** from the menu bar.
3. In the Organizer window, click **Distribute App → TestFlight & App Store** and follow the prompts to upload to App Store Connect.
4. Invite your team in App Store Connect → **TestFlight**.

## Included Features (100% Parity + Native iOS Upgrades)

- **12 Default Airlines**: `AH`, `AT`, `BI`, `HY`, `J2`, `KU`, `LY`, `MH`, `R7`, `VN`, `WB`, `WY` (editable in Settings).
- **Large Separated `+` / `−` Buttons**: 44×42pt touch targets with an 8pt gap, **audible mechanical clicks** (default ON), and **native iOS haptics** (default ON).
- **Home Screen Reset All**: One-tap reset of all counts and serials with native confirmation dialog.
- **Fast Ramp Keypad**: 5-digit auto-add, instant duplicate detection, **Mark as Damaged** checkbox, undo last, and recent chips with 1-tap `DMG` toggle.
- **Serials Tab**: Search + **All / Damaged** filter pills + per-row `Mark DMG` / `Remove`.
- **IATA SCM Tab**: Exact 5-per-line `.AKE<serial><owner>/...T05` output, `***CORRECTION***` toggle, Copy, native **Mail Composer** (`MFMailComposeViewController` with `mailto:` fallback), native **Share Sheet**, and History.
- **Global Damaged AKE Export**: Combined all-airlines damaged export inside the **Summary** sheet (also 1 tap from the red **Damaged** badge on the home screen) with Copy, Email Draft, Share, and `.txt` file export.
- **Offline Storage**: Atomic local JSON persistence inside the app's Application Support directory—zero network required on the ramp.
