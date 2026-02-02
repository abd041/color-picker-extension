let isSelecting = false;
let selectedPoint = null;
let highlightBox = null;

/* START SELECTION */
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "START_SELECTION") {
    isSelecting = true;
  }

  if (msg.type === "REQUEST_COLOR" && selectedPoint) {
    chrome.runtime.sendMessage({
      type: "PICK_COLOR",
      x: selectedPoint.x,
      y: selectedPoint.y
    });
  }

  if (msg.type === "IMAGE_DATA") {
    handleImage(msg);
  }
});

/* CLICK HANDLER */
document.addEventListener("click", (e) => {
  if (!isSelecting) return;

  e.preventDefault();
  e.stopPropagation();

  const ratio = window.devicePixelRatio;

  selectedPoint = {
    x: Math.floor(e.clientX * ratio),
    y: Math.floor(e.clientY * ratio)
  };

  highlightElement(e.target);
  isSelecting = false;
}, true);

/* HIGHLIGHT */
function highlightElement(el) {
  if (highlightBox) highlightBox.remove();

  const rect = el.getBoundingClientRect();

  highlightBox = document.createElement("div");
  highlightBox.style.position = "fixed";
  highlightBox.style.top = rect.top + "px";
  highlightBox.style.left = rect.left + "px";
  highlightBox.style.width = rect.width + "px";
  highlightBox.style.height = rect.height + "px";
  highlightBox.style.border = "2px solid #4CAF50";
  highlightBox.style.zIndex = "999999";
  highlightBox.style.pointerEvents = "none";

  document.body.appendChild(highlightBox);
}

/* IMAGE → COLOR */
function handleImage(msg) {
  const img = new Image();
  img.src = msg.image;

  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);

    const pixel = ctx.getImageData(msg.x, msg.y, 1, 1).data;
    const hex = rgbToHex(pixel[0], pixel[1], pixel[2]);

    chrome.runtime.sendMessage({
      type: "COLOR_RESULT",
      color: hex
    });

    if (highlightBox) {
      highlightBox.remove();
      highlightBox = null;
    }
  };
}

function rgbToHex(r, g, b) {
  return "#" + [r, g, b]
    .map(v => v.toString(16).padStart(2, "0"))
    .join("");
}