/**
 * Tells when a shortcut key is held and let go. Electron only reports presses, but Windows repeats a key while it is down,
 * so the key counts as let go when the repeats stop. No other key is ever looked at.
 */
export class HeldKey {
  /** @param {{down: () => void, up: (held: boolean) => void, first?: number, gap?: number}} deps `up` gets false for a quick tap */
  constructor({ down, up, first = 1100, gap = 300 }) {
    Object.assign(this, { down, up, first, gap });
    this.timer = null;
    this.presses = 0;
  }
  press() {
    clearTimeout(this.timer);
    if (++this.presses === 1) this.down();
    // Windows can be set to wait up to a second before the first repeat.
    this.timer = setTimeout(() => {
      const held = this.presses > 1;
      this.presses = 0;
      this.up(held);
    }, this.presses === 1 ? this.first : this.gap);
  }
}
