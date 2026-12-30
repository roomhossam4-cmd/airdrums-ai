// Hit detection: pure logic, no camera, no audio, no canvas.
// Ported from airdrums/hits.py. A pad fires when the strike point is inside it
// (or swept through its top edge), the hand moves down faster than the
// sensitivity threshold, the pad is not cooling down, and the pad is armed.

import * as config from "./config.js";

class PadState {
  constructor() { this.inside = false; this.armed = true; this.lastHit = -1e9; }
}

export class HitDetector {
  constructor(pads, opts = {}) {
    this.pads = pads.slice();
    this.minVelocity = opts.minVelocity ?? 1.4;
    this.cooldown = opts.cooldown ?? config.DEFAULT_COOLDOWN;
    this.rearmSpeed = opts.rearmSpeed ?? config.REARM_SPEED;
    this.vMax = opts.vMax ?? config.V_MAX;
    this.minIntensity = opts.minIntensity ?? config.MIN_INTENSITY;
    this.activationMargin = opts.activationMargin ?? config.ACTIVATION_MARGIN;
    this.state = new Map();
    this.prev = new Map();
  }

  configure(opts = {}) {
    if (opts.minVelocity !== undefined) this.minVelocity = Number(opts.minVelocity);
    if (opts.cooldown !== undefined) this.cooldown = Number(opts.cooldown);
  }

  reset() { this.state.clear(); this.prev.clear(); }

  intensityFor(velocity) {
    const span = Math.max(1e-3, this.vMax - this.minVelocity);
    const value = (velocity - this.minVelocity) / span;
    return Math.min(1, Math.max(this.minIntensity, value));
  }

  stateFor(handId, padId) {
    const key = handId + "|" + padId;
    let st = this.state.get(key);
    if (!st) { st = new PadState(); this.state.set(key, st); }
    return st;
  }

  update(hands, now) {
    const events = [];
    const handIds = [...hands.keys()].sort();
    for (const handId of handIds) {
      const hand = hands.get(handId);
      const [hx, hy] = hand.strike;
      const prev = this.prev.get(handId);

      for (const pad of this.pads) {
        const st = this.stateFor(handId, pad.id);
        const inside = pad.contains(hx, hy, this.activationMargin);

        let crossed = false;
        if (prev && !inside) {
          const [px, py] = prev;
          if (py < pad.rect.top && pad.rect.top <= hy &&
              pad.rect.left <= hx && hx <= pad.rect.right &&
              hand.velocityY > 0) {
            crossed = true;
          }
        }

        st.inside = inside;
        if (!inside && !crossed) { st.armed = true; continue; }
        if (!st.armed) continue;
        if (now - st.lastHit < this.cooldown) continue;
        if (hand.velocityY < this.minVelocity) continue;

        events.push({
          padId: pad.id,
          handId,
          velocity: hand.velocityY,
          intensity: this.intensityFor(hand.velocityY),
          x: hx,
          y: hy,
          time: now,
        });
        st.armed = false;
        st.lastHit = now;
      }

      // lifting the hand re-arms every pad it is inside, so a player can drum
      // repeatedly on one pad without leaving it
      if (hand.velocityY < -this.rearmSpeed) {
        for (const pad of this.pads) this.stateFor(handId, pad.id).armed = true;
      }
      this.prev.set(handId, [hx, hy]);
    }
    return events;
  }
}
