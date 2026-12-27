/**
 * Lets the Tokyo rain show through claude.ai on the Claude tab. It only changes how the page looks and never reads
 * its text. claude.ai can change its design at any time, so large backgrounds are found by size, not by name.
 */
export const GLASS_CSS = `
html[data-homebase-glass] {
  --bg-000: 205 40% 17% !important; --bg-100: 205 48% 12% !important; --bg-200: 205 50% 10% !important;
  --bg-300: 205 52% 8% !important; --bg-400: 205 54% 6% !important; --bg-500: 205 56% 5% !important;
}
html[data-homebase-glass], html[data-homebase-glass] body, html[data-homebase-glass] [data-homebase-clear] {
  background: transparent !important;
}
html[data-homebase-glass] ::selection { background: #5aa6c9; }
`;

/** Runs inside the page, on its own: nothing outside this function is available to it. */
export function glass() {
  const root = document.documentElement;
  const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  /** Any CSS color as [red, green, blue, alpha], each 0 to 255. */
  const rgba = (color) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data;
  };
  const clear = (el) => {
    const { width, height } = el.getBoundingClientRect();
    if (height < innerHeight * 0.6 || width < 120 || el.matches("[role=dialog], dialog, [role=menu]")) return;
    const style = getComputedStyle(el);
    // A side menu that slides over the chat keeps its background, or the two would be read on top of each other.
    if (["fixed", "absolute"].includes(style.position) && width < innerWidth * 0.95) return;
    if (rgba(style.backgroundColor)[3] > 230) el.setAttribute("data-homebase-clear", "");
    for (const child of el.children) clear(child);
  };
  const dress = () => {
    // Dark writing would be lost on dark glass, so a light page keeps its own background.
    const [r, g, b] = rgba(getComputedStyle(document.body).color);
    const on = r * 0.3 + g * 0.6 + b * 0.1 > 140;
    root.toggleAttribute("data-homebase-glass", on);
    if (on) for (const child of document.body.children) clear(child);
  };
  let timer = null;
  const soon = () => (timer ??= setTimeout(() => { timer = null; dress(); }, 250));
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(soon).observe(root, { attributes: true, attributeFilter: ["class", "style", "data-mode", "data-theme"] });
  addEventListener("resize", soon);
  dress();
}
