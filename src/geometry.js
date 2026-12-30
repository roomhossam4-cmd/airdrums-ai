// Pad geometry and the coordinate mapping, ported from airdrums/geometry.py.
// All coordinates are normalised 0..1 in the mirrored frame space: x grows to
// the right the way the player sees it, y grows downward.

import * as config from "./config.js";

export class Rect {
  constructor(x, y, w, h) {
    this.x = x; this.y = y; this.w = w; this.h = h;
  }
  get left() { return this.x; }
  get right() { return this.x + this.w; }
  get top() { return this.y; }
  get bottom() { return this.y + this.h; }
  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  contains(px, py, margin = 0) {
    return (this.left - margin) <= px && px <= (this.right + margin) &&
           (this.top - margin) <= py && py <= (this.bottom + margin);
  }
}

export class Pad {
  constructor(id, label, rect, color, key) {
    this.id = id;
    this.label = label;
    this.rect = rect;
    this.color = color;
    this.key = key;
    this.lastHit = -1e9;
    this.hitCount = 0;
  }
  contains(x, y, margin = 0) { return this.rect.contains(x, y, margin); }
  flash(now, duration = 0.26) {
    const age = now - this.lastHit;
    if (age < 0 || age > duration) return 0;
    return 1 - age / duration;
  }
}

export function defaultPads() {
  return [
    new Pad("crash", "CRASH", new Rect(0.035, 0.100, 0.205, 0.170), config.NEON_YELLOW, 4),
    new Pad("hihat", "HI-HAT", new Rect(0.035, 0.420, 0.195, 0.170), config.NEON_CYAN, 3),
    new Pad("hightom", "HIGH TOM", new Rect(0.275, 0.130, 0.190, 0.170), config.NEON_ORANGE, 6),
    new Pad("ride", "RIDE", new Rect(0.745, 0.110, 0.220, 0.180), config.NEON_GREEN, 5),
    new Pad("snare", "SNARE", new Rect(0.265, 0.420, 0.205, 0.180), config.NEON_PINK, 2),
    new Pad("floortom", "FLOOR TOM", new Rect(0.720, 0.440, 0.235, 0.190), config.NEON_PURPLE, 7),
    new Pad("kick", "KICK", new Rect(0.375, 0.680, 0.245, 0.220), config.NEON_BLUE, 1),
  ];
}

export const PAD_IDS = ["kick", "snare", "hihat", "crash", "ride", "hightom", "floortom"];

// Maps raw frame y into the play area, so calibration can stretch the band of
// the camera image that the pads cover.
export class CoordMapper {
  constructor(yTop = 0.05, yBottom = 0.95) {
    this.yTop = yTop;
    this.yBottom = yBottom;
  }
  mapY(y) {
    const span = Math.max(1e-3, this.yBottom - this.yTop);
    return Math.min(1, Math.max(0, (y - this.yTop) / span));
  }
  mapPoint(x, y) { return [x, this.mapY(y)]; }
}
