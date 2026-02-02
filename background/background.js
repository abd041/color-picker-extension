/**
 * Background service worker for Website Color Picker (Manifest V3).
 *
 * PICK_COLOR: Captures the visible tab and sends IMAGE_DATA to the originating
 * tab only via chrome.tabs.sendMessage (not chrome.runtime.sendMessage), so only
 * that tab receives the screenshot and coordinates.
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'SAMPLE_PIXEL') {
    const { x, y } = message;
    samplePixelAt(sender.tab?.id, x, y)
      .then((color) => sendResponse({ color }))
      .catch((err) => {
        console.warn('Sample pixel error:', err);
        sendResponse({ color: null });
      });
    return true;
  }
  if (message.type === 'PICK_COLOR') {
    const tabId = sender.tab?.id;
    const { devicePixelX, devicePixelY } = message;
    handlePickColor(tabId, devicePixelX, devicePixelY)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => {
        console.warn('PICK_COLOR error:', err);
        sendResponse({ ok: false });
      });
    return true;
  }
});

/**
 * Capture visible tab and send IMAGE_DATA to the originating tab only.
 *
 * Why chrome.tabs.sendMessage is required instead of chrome.runtime.sendMessage:
 * - chrome.runtime.sendMessage delivers to the extension runtime; any listener
 *   (popup, any content script in any tab) could receive it. We cannot target
 *   a specific tab, so the screenshot would be broadcast and other tabs could
 *   see data that isn't theirs.
 * - chrome.tabs.sendMessage(tabId, message) delivers only to the content
 *   script in that tab. The tab that sent PICK_COLOR is the one that gets
 *   IMAGE_DATA, so the screenshot and coordinates stay with the originating
 *   tab and we don't leak data to other tabs or the popup.
 */
async function handlePickColor(tabId, devicePixelX, devicePixelY) {
  if (tabId == null) return;

  const screenshot = await chrome.tabs.captureVisibleTab(null, {
    format: 'png',
  });
  if (!screenshot) return;

  await chrome.tabs.sendMessage(tabId, {
    type: 'IMAGE_DATA',
    screenshot,
    devicePixelX,
    devicePixelY,
  });
}

/**
 * Capture the active tab and sample the pixel at viewport (x, y) in CSS pixels.
 * Uses canvas + getImageData for pixel-based sampling (not CSS).
 */
async function samplePixelAt(tabId, viewportX, viewportY) {
  if (tabId == null) return null;
  const dpr = await getDevicePixelRatio(tabId);
  const x = Math.floor(viewportX * dpr);
  const y = Math.floor(viewportY * dpr);
  return sampleAtDevicePixels(tabId, x, y);
}

/**
 * Capture the active tab and sample the pixel at (devicePixelX, devicePixelY).
 * Used when content script already has device-pixel coordinates (e.g. from selection).
 */
async function pickColorAtDevicePixels(tabId, devicePixelX, devicePixelY) {
  if (tabId == null) return null;
  return sampleAtDevicePixels(tabId, devicePixelX, devicePixelY);
}

async function sampleAtDevicePixels(tabId, x, y) {
  const dataUrl = await chrome.tabs.captureVisibleTab(null, {
    format: 'png',
  });
  if (!dataUrl) return null;

  const img = await loadImage(dataUrl);
  const canvas = new OffscreenCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);

  const imageData = ctx.getImageData(x, y, 1, 1);
  const [r, g, b] = imageData.data;

  const hex =
    '#' +
    [r, g, b]
      .map((v) => {
        const h = Math.max(0, Math.min(255, v)).toString(16);
        return h.length === 1 ? '0' + h : h;
      })
      .join('');

  return { hex, r, g, b };
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function getDevicePixelRatio(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(
      tabId,
      { type: 'GET_DPR' },
      (response) => {
        if (chrome.runtime.lastError || response?.dpr == null) {
          resolve(1);
        } else {
          resolve(response.dpr);
        }
      }
    );
  });
}
