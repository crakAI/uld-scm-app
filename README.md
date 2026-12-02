# ULD Stock & SCM (Mobile-First PWA)

A mobile-first web app / PWA built for daily **AKE** ULD stock counts and error-free **IATA SCM (Stock Control Message)** generation on iPhone.

## Features

- **Per-Airline Count List**: Pre-loaded with `AH`, `AT`, `BI`, `HY`, `J2`, `KU`, `LY`, `MH`, `R7`, `VN`, `WB`, `WY` (editable in Settings) with quick `− / +` daily counts.
- **Fast Ramp Keypad**: Large touch numeric keypad with fixed `AKE` prefix and active airline suffix, auto-add on 5th digit, instant duplicate detection, and undo last.
- **IATA SCM Formatter**: Outputs exact 5-per-line `.AKE<serial><owner>/....T05` lines, `LHR.DDMMM/HHMM` header, `TOTAL : N` footer, optional `***CORRECTION***` subject toggle, **no default signature**, plus Copy, Email Draft (`mailto:`), Share, and History.
- **Offline-Ready**: LocalStorage persistence + Service Worker (`sw.js`) + crisp PNG iPhone Home Screen icons.

## Quick HTTPS Deploy for iPhone

iOS Safari requires **HTTPS** for Home Screen PWA installation. Zero build step is required.

### Option A — Netlify Drop (fastest, ~15 seconds)
1. Open [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag and drop `uld-scm-app-deploy.zip` (or this folder).
3. Open the live `https://...netlify.app` URL in **Safari** on your iPhone.

### Option B — GitHub Pages (automatic on push)
1. In your GitHub repo go to **Settings → Pages → Build and deployment → Source** and choose **Deploy from a branch**.
2. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
3. Open your `https://<username>.github.io/<repo>/` URL in **Safari** on your iPhone.

### Option C — Cloudflare Pages / Vercel
Connect the repo with **Framework preset: None** and **Output directory: `.`**.

### Install on iPhone Home Screen
1. Open your HTTPS URL in **Safari** on iPhone.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open once while online so the Service Worker caches the app for offline ramp use.

## Architecture Map for Future Native iOS SwiftUI Port

| Web Module | Future SwiftUI Equivalent |
| --- | --- |
| `src/scmFormatter.js` | `struct SCMFormatter` (pure Swift unit-testable functions for `.AKE...T05` chunking and subject formatting) |
| `src/store.js` | `@Observable class StockStore` backed by `@Model` SwiftData entities (`ULDRecord`, `AirlinePreset`, `SCMSnapshot`) |
| `src/app.js` + `index.html` | `NavigationSplitView` (Count List with stepper → Airline Workspace) + `MFMailComposeViewController` / `ShareLink` |
