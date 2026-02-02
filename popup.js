const selectBtn = document.getElementById("selectElement");
const pickBtn = document.getElementById("pickColor");
const result = document.getElementById("result");

selectBtn.addEventListener("click", () => {
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    chrome.tabs.sendMessage(tab.id, { type: "START_SELECTION" });
  });
});

pickBtn.addEventListener("click", () => {
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    chrome.tabs.sendMessage(tab.id, { type: "REQUEST_COLOR" });
  });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "COLOR_RESULT") {
    result.textContent = msg.color;
    result.style.color = msg.color;
  }
});