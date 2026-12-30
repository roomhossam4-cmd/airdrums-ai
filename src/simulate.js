// Scripted hands for the demo path and for testing without a camera.
// Ported from airdrums/simulate.py: a fast strike into the pad, a beat of
// contact, then a lift that re-arms the pad.

function syntheticLandmarks(x, y, spread = 0.05) {
  const pts = [[x, y + 0.06]];
  for (let finger = 0; finger < 5; finger += 1) {
    const fx = x + (finger - 2) * spread * 0.55;
    for (let joint = 1; joint < 5; joint += 1) {
      pts.push([fx + (finger - 2) * 0.004 * joint, y + 0.04 - joint * spread * 0.45]);
    }
  }
  while (pts.length < 21) pts.push([x, y]);
  return pts.slice(0, 21);
}

export class SimulatedHands {
  constructor(pads, approach = 0.18, lift = 0.13, startDelay = 0.6) {
    this.pads = new Map(pads.map((p) => [p.id, p]));
    this.approach = approach;
    this.lift = lift;
    this.startDelay = startDelay;
    this.events = [
      ["L", "kick", 0.0], ["R", "hihat", 0.45],
      ["L", "snare", 0.9], ["R", "floortom", 1.35],
      ["L", "hightom", 1.8], ["R", "ride", 2.25],
      ["L", "crash", 2.7], ["R", "crash", 2.7],
      ["L", "kick", 3.15], ["R", "snare", 3.6],
      ["L", "floortom", 4.05], ["R", "hihat", 4.5],
    ];
    this.speed = new Map(this.events.map((_, i) => [i, i % 3 === 0 ? 1.7 : 1.0]));
    this.cycle = 5.2;
    this.prev = new Map();
  }

  update(now) {
    const t = now - this.startDelay;
    const samples = new Map();
    if (t < 0) return samples;
    const tInCycle = t % this.cycle;

    this.events.forEach(([handId, padId, offset], index) => {
      const pad = this.pads.get(padId);
      if (!pad) return;
      const local = tInCycle - offset;
      const speed = this.speed.get(index) || 1;
      const approach = this.approach / speed;
      const total = approach + this.lift;
      if (local < 0 || local > total) return;
      const top = pad.rect.top - 0.16;
      const mid = pad.rect.cy;
      let y;
      if (local <= approach) {
        const p = local / approach;
        y = top + (mid - top) * (p * p);
      } else {
        const p = (local - approach) / this.lift;
        y = mid + (top - 0.04 - mid) * (p * (2 - p));
      }
      const x = pad.rect.cx + 0.02 * (handId === "L" ? 1 : -1);

      const prev = this.prev.get(handId);
      let vy = 0;
      let vx = 0;
      if (prev && now - prev[2] > 1e-4) {
        const dt = now - prev[2];
        vy = (y - prev[1]) / dt;
        vx = (x - prev[0]) / dt;
      }
      this.prev.set(handId, [x, y, now]);
      const landmarks = syntheticLandmarks(x, y);
      samples.set(handId, {
        handId,
        strike: [x, y],
        wrist: landmarks[0],
        indexTip: landmarks[8],
        middleTip: landmarks[12],
        velocityY: vy,
        speed: Math.hypot(vx, vy),
        landmarks,
        confidence: 1,
        seenAt: now,
      });
    });
    return samples;
  }
}
