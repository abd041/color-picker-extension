/**
 * Color format utilities: HEX, RGB, HSL.
 * Used by content script and popup to normalize and display picked colors.
 */

(function (global) {
  /**
   * Clamp and round a value for channel output.
   */
  function clampRound(x, min, max) {
    return Math.round(Math.max(min, Math.min(max, x)));
  }

  /**
   * Convert R, G, B (0–255) to HEX (#rrggbb).
   */
  function rgbToHex(r, g, b) {
    const toHex = (x) => {
      const n = clampRound(x, 0, 255);
      const h = n.toString(16);
      return h.length === 1 ? '0' + h : h;
    };
    return '#' + toHex(r) + toHex(g) + toHex(b);
  }

  /**
   * Convert R, G, B (0–255) to HSL.
   * Returns { h, s, l } with h in [0, 360), s and l in [0, 100].
   */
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
      if (max === rn) {
        h = 60 * (((gn - bn) / delta) % 6);
      } else if (max === gn) {
        h = 60 * ((bn - rn) / delta + 2);
      } else {
        h = 60 * ((rn - gn) / delta + 4);
      }
    }

    h = h < 0 ? h + 360 : h;
    return {
      h: clampRound(h, 0, 359),
      s: clampRound(s * 100, 0, 100),
      l: clampRound(l * 100, 0, 100),
    };
  }

  /**
   * Format RGB as "rgb(r, g, b)".
   */
  function formatRgb(r, g, b) {
    const R = clampRound(r, 0, 255);
    const G = clampRound(g, 0, 255);
    const B = clampRound(b, 0, 255);
    return `rgb(${R}, ${G}, ${B})`;
  }

  /**
   * Format HSL as "hsl(h, s%, l%)".
   */
  function formatHsl(h, s, l) {
    return `hsl(${h}, ${s}%, ${l}%)`;
  }

  /**
   * From R, G, B (0–255), return all formats.
   * @returns {{ hex: string, rgb: { r, g, b }, rgbString: string, hsl: { h, s, l }, hslString: string }}
   */
  function rgbToAllFormats(r, g, b) {
    const rn = clampRound(r, 0, 255);
    const gn = clampRound(g, 0, 255);
    const bn = clampRound(b, 0, 255);
    const hsl = rgbToHsl(rn, gn, bn);
    return {
      hex: rgbToHex(rn, gn, bn),
      rgb: { r: rn, g: gn, b: bn },
      rgbString: formatRgb(rn, gn, bn),
      hsl: { h: hsl.h, s: hsl.s, l: hsl.l },
      hslString: formatHsl(hsl.h, hsl.s, hsl.l),
    };
  }

  global.ColorUtils = {
    rgbToHex,
    rgbToHsl,
    formatRgb,
    formatHsl,
    rgbToAllFormats,
  };
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this);
