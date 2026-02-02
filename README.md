# Website Color Picker

**Pick any color from any webpage—exactly as you see it.** A Chrome Extension (Manifest V3) that uses pixel-based sampling so you get the real on-screen color in HEX, RGB, and HSL.

---

## Problem

Designers and developers often need to match colors from live sites: brand colors, gradients, overlays, or composite visuals. Browser DevTools and generic pickers have limits:

- **Computed styles** report an element’s CSS color, not the final pixel. Overlapping layers, opacity, shadows, and subpixel rendering change what’s actually on screen.
- **Manual hex guessing** is slow and error-prone.
- **External tools** require leaving the tab or pasting screenshots.

You need a picker that reads **the exact pixel** the user clicks and works on **any page**, with minimal permissions and no always-on scripts.

---

## Solution

**Website Color Picker** gives you:

1. **Pixel-accurate sampling** — Color is read from a screenshot via canvas `getImageData`, so you get the real rendered color, not computed CSS.
2. **Two workflows** — **Select Element** (click an element, get its computed color and store the point) or **Pick Color** (use the stored point to sample from a screenshot and get pixel color).
3. **HEX, RGB, and HSL** — All formats in one place, ready to copy.
4. **Minimal footprint** — Scripts inject only when you use the extension; no broad host access and no persistent listeners.

Built for **Chrome Manifest V3**, with clear separation between popup, content script, and background service worker so it’s hackathon- and product-demo ready.

---

## How It Works

1. **Open the popup** (click the extension icon on any tab).
2. **Select a point** — Click **Select Element**. A full-page overlay appears; click the element or pixel you care about. The extension stores that location (in device pixels) and, in element mode, shows the element’s computed color.
3. **Get pixel color** — Click **Pick Color**. The extension captures the visible tab, samples the stored coordinates from the screenshot, and shows the **exact pixel color** in HEX, RGB, and HSL.
4. **Use the color** — Copy values from the popup; the page returns to normal as soon as you’re done.

Selection is **off by default** and only active when you start it. Overlay and listeners are removed after pick or cancel so the host page is never left in a broken state.

---

## Technical Architecture

| Layer | Role |
|-------|------|
| **Popup** (`popup/`) | UI: “Select Element” and “Pick Color” buttons, color swatch, HEX/RGB/HSL display. Sends `START_SELECTION` / `REQUEST_COLOR` to the content script; receives `COLOR_RESULT` and renders. |
| **Content script** (`content/content.js`) | Injected **on demand** (no `content_scripts` in manifest). Runs in the page: shows overlay on `START_SELECTION`, captures click coordinates (with `devicePixelRatio`), stores selection. On `REQUEST_COLOR`, if a point is stored, sends `PICK_COLOR` (coords only) to background. Receives `IMAGE_DATA` (screenshot + coords), draws to canvas, samples pixel, converts to HEX/RGB/HSL, sends `COLOR_RESULT` to popup. Handles cleanup (remove overlay, listeners) so the page is untouched when idle. |
| **Background** (`background/background.js`) | Service worker. On `PICK_COLOR`: calls `chrome.tabs.captureVisibleTab`, sends `IMAGE_DATA` to the **originating tab only** via `chrome.tabs.sendMessage` (not broadcast). On `SAMPLE_PIXEL` (legacy pixel-mode click): captures tab, samples at viewport coords, returns color. |

**Messaging:** Popup ↔ Content via `chrome.tabs.sendMessage` (after optional on-demand inject). Content ↔ Background via `chrome.runtime.sendMessage`. Background → Content uses `chrome.tabs.sendMessage(tabId, IMAGE_DATA)` so only the tab that requested the capture gets the screenshot.

**Color pipeline:** RGB from canvas `getImageData` → shared helpers → HEX, RGB string, HSL string. No CSS computed styles for the pixel-based path.

---

## Security Considerations

- **Permissions** — Only `activeTab` and `scripting`. No `<all_urls>` or host_permissions; the extension acts only on the current tab when the user invokes it.
- **On-demand injection** — Content script is injected when the user clicks an action (e.g. “Select Element” or “Pick Color”), not on every page load.
- **No always-on listeners** — Click handling is attached only to a temporary overlay; when the overlay is removed, the page is unmodified.
- **Screenshot scoping** — `IMAGE_DATA` is sent only to the tab that requested it (`chrome.tabs.sendMessage(tabId, ...)`), not broadcast to other tabs or the popup.
- **Cleanup** — Overlay, injected styles, and event listeners are removed after use so the host page is not left in an altered state.

Designed to be **Chrome Web Store–friendly**: minimal scope, user-initiated actions, and no persistent page modification.

---

## Screenshots

<!-- Add screenshots here for hackathon / demo -->
<!-- Example: ![Popup](docs/screenshot-popup.png) -->
<!-- Example: ![Selection overlay](docs/screenshot-selection.png) -->

*Screenshots: popup UI, selection overlay, and color result — to be added.*

---

## Project Structure

```
color-picker-extension/
├── manifest.json          # Manifest V3: action, background service_worker, no content_scripts
├── README.md
├── popup/
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
├── content/
│   └── content.js
├── background/
│   └── background.js
└── shared/
    └── color-utils.js     # HEX / RGB / HSL helpers
```

---

## Install & Run

1. Clone or download this repo.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the `color-picker-extension` folder.
5. Pin the extension, open any site, click the icon, and use **Select Element** then **Pick Color** to get pixel-perfect colors in HEX, RGB, and HSL.

---

## License

MIT (or your chosen license).
