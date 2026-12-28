export const THEMES = ["rain", "blue", "cyan", "violet", "green", "amber"];
export const HUD_DEFAULTS = { ring: 520, orb: 96, theme: "rain", scene: "tokyo", glass: 10, onTop: true, autoShrink: true, claudeGlass: true, hologram: true, pos: null };
const LIMITS = { ring: [360, 680], orb: [64, 180], glass: [0, 64] };

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export const clampSize = (mode, n) => Math.round(clamp(Number.isFinite(Number(n)) ? Number(n) : HUD_DEFAULTS[mode], ...LIMITS[mode]));

/** Window bounds after pulling the given edges ("n", "se" and so on) by dx and dy. */
export function stretch(b, edge, dx, dy, minW = 680, minH = 480) {
  const width = Math.max(minW, b.width + (edge.includes("e") ? dx : edge.includes("w") ? -dx : 0));
  const height = Math.max(minH, b.height + (edge.includes("s") ? dy : edge.includes("n") ? -dy : 0));
  return { x: edge.includes("w") ? b.x + b.width - width : b.x, y: edge.includes("n") ? b.y + b.height - height : b.y, width, height };
}

/** Window position for the ring or orb: centered on where the person left it, but always fully on screen. */
export function place(size, center, area) {
  const c = center ?? { x: area.x + 28 + size / 2, y: area.y + area.height / 2 };
  return {
    x: Math.round(clamp(c.x - size / 2, area.x, Math.max(area.x, area.x + area.width - size))),
    y: Math.round(clamp(c.y - size / 2, area.y, Math.max(area.y, area.y + area.height - size))),
    width: size,
    height: size,
  };
}

/** Puts the panel in the larger free space beside the ring. */
export function placePanel(ring, area) {
  const gap = 20;
  const left = ring.x - area.x;
  const right = area.x + area.width - (ring.x + ring.width);
  const room = Math.max(left, right) - gap * 2;
  const width = Math.round(clamp(room, Math.min(760, area.width), 1180));
  const height = Math.round(Math.min(800, area.height - gap * 2));
  const x = right >= left ? ring.x + ring.width + gap : ring.x - gap - width;
  return {
    x: Math.round(clamp(x, area.x, area.x + area.width - width)),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
  };
}
