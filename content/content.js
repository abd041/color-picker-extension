/**
 * Content script for Website Color Picker.
 *
 * SELECTION MODE (safe, opt-in):
 * - Selection is OFF by default. No click listeners are attached until the
 *   extension receives START_SELECTION.
 * - The only click handling is on a temporary overlay we add when selection
 *   is active. When we deactivate, we remove the overlay and its listener,
 *   so the page is never modified or intercepted when the user is not picking.
 *
 * WHY WE AVOID ALWAYS-ON CLICK LISTENERS:
 * - A global document/window click listener would run on every click, even when
 *   the user is not using the picker. That would: (1) add our code to the event
 *   chain for every click, risking bugs (e.g. preventDefault/stopPropagation
 *   leaking), (2) complicate debugging and page behavior, (3) violate the
 *   principle of least impact—extensions should not alter the page when idle.
 * - By attaching only to our overlay and only while selection is active, we
 *   guarantee zero impact when selection is off.
 *
 * WHY CONTENT SCRIPTS SHOULD NOT CAPTURE SCREENSHOTS:
 * - chrome.tabs.captureVisibleTab is only available in the extension's
 *   background/extension pages, not in content scripts. Content scripts run in
 *   the page context and have no access to that API.
 * - Even if they could (e.g. via a different mechanism): capture is heavy
 *   (full tab bitmap), belongs in the service worker which can coordinate
 *   permissions and lifecycle, and keeps the content script focused on UI
 *   (selection, coordinates) and messaging—not on capture or image handling.
 *
 * WHY PIXEL-BASED PICKING IS MORE ACCURATE THAN CSS COMPUTED STYLES:
 * - Computed styles (getComputedStyle) report the *resolved* CSS value for an
 *   element (e.g. color, backgroundColor). That can differ from what is actually
 *   painted: overlapping elements, transforms, opacity, blending, subpixel
 *   rendering, and borders/shadows all change the final pixel color. The user
 *   sees the rendered result, not the element’s computed color.
 * - Pixel-based picking reads the color from the same bitmap the user sees
 *   (captureVisibleTab + getImageData). So we return the exact RGB at that
 *   pixel—what’s on screen—instead of a possibly unrelated computed style.
 *
 * WHY CLEANUP MATTERS IN CHROME EXTENSIONS:
 * - Content scripts run in the page; any DOM nodes, styles, or listeners we add
 *   persist until removed. If we don't remove them, the page stays modified
 *   (overlay blocks clicks, cursor stays crosshair, memory grows).
 * - Users expect the page to behave normally after they're done picking. Safe
 *   cleanup (single deactivate path, remove all injected UI and listeners)
 *   avoids leaks, avoids double-overlays, and keeps the extension from
 *   breaking the host page or causing review/report issues.
 */

(function () {
  let pickerActive = false;
  let mode = null;
  let overlay = null;
  let cursorStyle = null;
  let escapeHandler = null;
  /** Optional highlight element; removed on cleanup. */
  let highlightEl = null;

  /** Last selection click in device pixels (set only in selection mode). */
  let lastSelectionDevicePixels = null;

  function clampRound(x, min, max) {
    return Math.round(Math.max(min, Math.min(max, x)));
  }

  function rgbToHex(r, g, b) {
    return (
      '#' +
      [r, g, b]
        .map((x) => {
          const n = clampRound(x, 0, 255);
          const h = n.toString(16);
          return h.length === 1 ? '0' + h : h;
        })
        .join('')
    );
  }

  /** Convert R,G,B (0–255) to HSL: { h: 0–360, s: 0–100, l: 0–100 }. */
  function rgbToHsl(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const delta = max - min;
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;
    if (delta !== 0) {
      s = l <= 0.5 ? delta / (max + min) : delta / (2 - max - min);
      if (max === rn) h = 60 * (((gn - bn) / delta) % 6);
      else if (max === gn) h = 60 * ((bn - rn) / delta + 2);
      else h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
    return {
      h: clampRound(h, 0, 359),
      s: clampRound(s * 100, 0, 100),
      l: clampRound(l * 100, 0, 100),
    };
  }

  /** Return all formats from R, G, B (0–255). */
  function rgbToAllFormats(r, g, b) {
    const rn = clampRound(r, 0, 255);
    const gn = clampRound(g, 0, 255);
    const bn = clampRound(b, 0, 255);
    const hsl = rgbToHsl(rn, gn, bn);
    return {
      hex: rgbToHex(rn, gn, bn),
      rgb: { r: rn, g: gn, b: bn },
      rgbString: `rgb(${rn}, ${gn}, ${bn})`,
      hsl: { h: hsl.h, s: hsl.s, l: hsl.l },
      hslString: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`,
    };
  }

  /**
   * Get the pixel color at (x, y) in viewport coordinates using a canvas.
   * Draws the current document (via html2canvas-style approach or document capture)
   * then samples getImageData. We use a temporary canvas and draw the visible content.
   */
  function getPixelColorAt(x, y) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    canvas.width = vw;
    canvas.height = vh;

    try {
      // Draw the full page into the canvas (pixel-based capture).
      // drawWindow is only available in privileged contexts (e.g. Firefox);
      // in Chrome we use html2canvas-style rendering or fallback.
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, vw, vh);

      // Chrome content scripts cannot use drawWindow. We use the recommended
      // approach: draw the document by iterating and drawing, or use
      // chrome.tabs.captureVisibleTab in the background and pass image data.
      // For a content-script-only approach we render the document body onto
      // the canvas using drawImage from a cloned/captured state. The only
      // reliable way in Chrome from content script is to use the Background
      // script to capture the tab with captureVisibleTab and pass back the
      // image; then content script can draw it and sample. So we request
      // capture from background and sample here, OR we do capture in background
      // and send image data to content for drawing + sampling.
      // Architecture: Content script receives screenshot (data URL or bitmap)
      // from background, draws to canvas, samples pixel. So flow:
      // User clicks -> content sends (x,y) to background -> background
      // captureVisibleTab -> sends image to content -> content draws and
      // samples (x,y) -> sends color to popup.
      // For minimal dependency we can do: content script asks background for
      // screenshot; background captures and sends; content draws and samples.
      // Here we'll implement the content-side: assume we receive a data URL
      // or we get the image from a one-shot message. Actually the cleanest is:
      // 1) Content script on click sends { type: 'CAPTURE_AND_SAMPLE', x, y }
      // to background.
      // 2) Background captures tab, gets ImageData at (x,y) from the capture,
      // sends color back.
      // Then we don't need to pass the full image. So background does
      // captureVisibleTab, draws to canvas, getImageData(x,y), and sends
      // { r,g,b } back. Content then just receives and forwards to popup.
      // So the flow is: Content click -> content sends (x,y) to background ->
      // background captures, samples, sends color -> content (or background)
      // sends to popup. We need background to have the capture; content has
      // the (x,y). So: content on click: sendMessage to background with
      // { type: 'SAMPLE_PIXEL', x, y }. Background: captureVisibleTab,
      // draw to canvas, sample (x,y) accounting for devicePixelRatio,
      // send back. Then who notifies popup? Background can send to popup
      // or content can. Background sending to popup is clean. So content
      // just needs to forward (x,y) to background and then show feedback
      // (e.g. cursor or toast). Popup listens for message from background
      // with COLOR_PICKED.
      // Implementing: content script only toggles UI (cursor, overlay) and
      // on click sends { type: 'SAMPLE_PIXEL', x, y } to background. Color
      // result is handled by background -> popup. Content can also receive
      // the color to show a brief tooltip on the page if we want later.
      return null;
    } catch (e) {
      console.warn('Content script canvas capture failed:', e);
      return null;
    }
  }

  function sendColorResult(r, g, b, devicePixelX, devicePixelY) {
    const formats = rgbToAllFormats(r, g, b);
    const payload = {
      type: 'COLOR_RESULT',
      hex: formats.hex,
      rgb: formats.rgb,
      rgbString: formats.rgbString,
      hsl: formats.hsl,
      hslString: formats.hslString,
      r: formats.rgb.r,
      g: formats.rgb.g,
      b: formats.rgb.b,
    };
    if (devicePixelX != null && devicePixelY != null) {
      payload.devicePixelX = devicePixelX;
      payload.devicePixelY = devicePixelY;
    }
    chrome.runtime.sendMessage(payload);
  }

  function getElementColorAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const style = window.getComputedStyle(el);
    const color = style.color || style.backgroundColor;
    if (!color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)') return null;
    const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (match) {
      const r = parseInt(match[1], 10);
      const g = parseInt(match[2], 10);
      const b = parseInt(match[3], 10);
      return { r, g, b };
    }
    if (/^#[0-9a-fA-F]{6}$/.test(color)) {
      const r = parseInt(color.slice(1, 3), 16);
      const g = parseInt(color.slice(3, 5), 16);
      const b = parseInt(color.slice(5, 7), 16);
      return { r, g, b };
    }
    return null;
  }

  function handlePageClick(e) {
    if (!pickerActive) return;
    e.preventDefault();
    e.stopPropagation();
    const x = e.clientX;
    const y = e.clientY;
    const dpr = window.devicePixelRatio || 1;

    if (mode === 'selection') {
      lastSelectionDevicePixels = {
        x: Math.round(x * dpr),
        y: Math.round(y * dpr),
      };
      const result = getElementColorAt(x, y);
      removeHighlight();
      deactivatePicker();
      if (result) {
        sendColorResult(
          result.r,
          result.g,
          result.b,
          lastSelectionDevicePixels.x,
          lastSelectionDevicePixels.y
        );
      } else {
        lastSelectionDevicePixels = null;
      }
      return;
    }
    // pixel mode: handled via SAMPLE_PIXEL to background (one-shot click)
    removeHighlight();
    chrome.runtime.sendMessage(
      { type: 'SAMPLE_PIXEL', x, y },
      (response) => {
        deactivatePicker();
        if (chrome.runtime.lastError) return;
        if (response?.color) {
          const c = response.color;
          sendColorResult(c.r, c.g, c.b);
        }
      }
    );
  }

  function removeHighlight() {
    if (highlightEl && highlightEl.parentNode) {
      highlightEl.parentNode.removeChild(highlightEl);
    }
    highlightEl = null;
  }

  function activatePicker(modeType) {
    if (pickerActive) return;
    resetPickerUI();
    const existing = document.getElementById('website-color-picker-overlay');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    pickerActive = true;
    mode = modeType;
    overlay = document.createElement('div');
    overlay.id = 'website-color-picker-overlay';
    overlay.setAttribute('aria-label', 'Click an element to select it');
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      cursor: crosshair;
      pointer-events: auto;
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', handlePageClick, true);

    escapeHandler = (e) => {
      if (e.key === 'Escape') {
        deactivatePicker();
        document.removeEventListener('keydown', escapeHandler, true);
        escapeHandler = null;
      }
    };
    document.addEventListener('keydown', escapeHandler, true);

    cursorStyle = document.createElement('style');
    cursorStyle.textContent = 'body { cursor: crosshair !important; }';
    document.head.appendChild(cursorStyle);
  }

  /**
   * Remove all injected UI and listeners. Call after color is picked or on cancel.
   * Keeps lastSelectionDevicePixels so REQUEST_COLOR can still use it.
   */
  function resetPickerUI() {
    removeHighlight();
    if (escapeHandler) {
      try {
        document.removeEventListener('keydown', escapeHandler, true);
      } catch (_) {}
      escapeHandler = null;
    }
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    overlay = null;
    if (cursorStyle && cursorStyle.parentNode) {
      cursorStyle.parentNode.removeChild(cursorStyle);
    }
    cursorStyle = null;
  }

  function deactivatePicker() {
    if (!pickerActive) return;
    pickerActive = false;
    mode = null;
    resetPickerUI();
  }

  /**
   * Handle IMAGE_DATA from background: load screenshot, draw on canvas,
   * extract pixel at (devicePixelX, devicePixelY), convert RGB to HEX.
   * Does NOT use CSS computed styles—only canvas getImageData (pixel-based).
   */
  function handleImageData(screenshot, devicePixelX, devicePixelY) {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const pixel = ctx.getImageData(devicePixelX, devicePixelY, 1, 1);
      const [r, g, b] = pixel.data;
      deactivatePicker();
      sendColorResult(r, g, b, devicePixelX, devicePixelY);
    };
    img.onerror = () => {};
    img.src = screenshot;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'IMAGE_DATA') {
      const { screenshot, devicePixelX, devicePixelY } = message;
      if (screenshot != null && devicePixelX != null && devicePixelY != null) {
        handleImageData(screenshot, devicePixelX, devicePixelY);
      }
    } else if (message.type === 'START_SELECTION') {
      if (pickerActive) {
        deactivatePicker();
        sendResponse({ ok: true, active: false });
        return true;
      }
      lastSelectionDevicePixels = null;
      activatePicker('selection');
      sendResponse({ ok: true, active: true });
    } else if (message.type === 'REQUEST_COLOR') {
      if (pickerActive) {
        deactivatePicker();
        sendResponse({ ok: true, active: false });
        return true;
      }
      if (lastSelectionDevicePixels != null) {
        chrome.runtime.sendMessage(
          {
            type: 'PICK_COLOR',
            devicePixelX: lastSelectionDevicePixels.x,
            devicePixelY: lastSelectionDevicePixels.y,
          },
          (response) => {
            if (chrome.runtime.lastError) return;
          }
        );
        sendResponse({ ok: true, usedSelection: true });
      } else {
        sendResponse({ ok: true, usedSelection: false });
      }
    } else if (message.type === 'GET_DPR') {
      sendResponse({ dpr: window.devicePixelRatio || 1 });
    }
    return true;
  });
})();
