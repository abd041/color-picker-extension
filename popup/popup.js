/**
 * Popup logic for Website Color Picker.
 * Sends START_SELECTION / REQUEST_COLOR to content script;
 * receives COLOR_RESULT and displays the color.
 */

const selectElementBtn = document.getElementById('select-element');
const pickColorBtn = document.getElementById('pick-color');
const colorSwatch = document.getElementById('color-swatch');
const colorHex = document.getElementById('color-hex');
const colorRgb = document.getElementById('color-rgb');
const colorHsl = document.getElementById('color-hsl');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function ensureContentScriptInjected(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/content.js'],
  });
}

/**
 * Send a message to the content script in the active tab.
 * Injects the content script first if the receiving end does not exist.
 */
async function sendToContent(message) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    throw new Error('No active tab');
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (e) {
    if (e.message && e.message.includes('Receiving end does not exist')) {
      await ensureContentScriptInjected(tab.id);
      return await chrome.tabs.sendMessage(tab.id, message);
    }
    throw e;
  }
}

function displayColor(payload) {
  const hex = payload.hex ?? '—';
  colorSwatch.style.backgroundColor = hex !== '—' ? hex : 'transparent';
  colorHex.textContent = payload.hex ?? '—';
  colorRgb.textContent = payload.rgbString ?? '—';
  colorHsl.textContent = payload.hslString ?? '—';
}

selectElementBtn.addEventListener('click', async () => {
  try {
    await sendToContent({ type: 'START_SELECTION' });
  } catch (e) {
    console.warn('START_SELECTION failed:', e);
  }
});

pickColorBtn.addEventListener('click', async () => {
  try {
    await sendToContent({ type: 'REQUEST_COLOR' });
  } catch (e) {
    console.warn('REQUEST_COLOR failed:', e);
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'COLOR_RESULT') {
    displayColor(message);
  }
});
