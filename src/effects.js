// Hit feedback: expanding rings and sparks, ported from airdrums/effects.py.

export class EffectSystem {
  constructor(lifetime = 0.55, maxRipples = 24) {
    this.lifetime = lifetime;
    this.maxRipples = maxRipples;
    this.ripples = [];
    this.seed = 7;
  }

  random() {
    // small deterministic PRNG so the sparks look the same every run
    this.seed = (this.seed * 1664525 + 1013904223) % 4294967296;
    return this.seed / 4294967296;
  }

  addHit(padId, x, y, intensity, now, color) {
    const sparks = [];
    const count = 6 + Math.round(8 * intensity);
    for (let i = 0; i < count; i += 1) {
      const angle = this.random() * Math.PI * 2;
      const speed = (0.5 + this.random() * 1.1) * (0.6 + intensity);
      const size = 1.5 + this.random() * 1.9;
      sparks.push([angle, speed, size]);
    }
    this.ripples.push({ padId, x, y, t0: now, intensity: Math.max(0.15, intensity), color, sparks });
    if (this.ripples.length > this.maxRipples) {
      this.ripples.splice(0, this.ripples.length - this.maxRipples);
    }
  }

  update(now) {
    this.ripples = this.ripples.filter((r) => now - r.t0 <= this.lifetime);
  }
}
