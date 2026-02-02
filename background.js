chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type === "PICK_COLOR") {
    chrome.tabs.captureVisibleTab(
      sender.tab.windowId,
      { format: "png" },
      (dataUrl) => {
        chrome.tabs.sendMessage(sender.tab.id, {
          type: "IMAGE_DATA",
          image: dataUrl,
          x: message.x,
          y: message.y
        });
      }
    );
  }
});