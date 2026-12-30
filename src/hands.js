// Raw landmarks -> smoothed hand samples with real velocities.
// Ported from airdrums/hands.py: mirror, calibration mapping, one strike point
// per hand, EMA position and velocity, stable hand ids across frames.

export const WRIST = 0;
export const INDEX_TIP = 8;
export const MIDDLE_TIP = 12;
export const PALM_LANDMARKS = [0, 5, 9, 13, 17];

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

function mean(points) {
  let sx = 0, sy = 0;
  for (const p of points) { sx += p[0]; sy += p[1]; }
  return [sx / points.length, sy / points.length];
}

class Track {
  constructor(handId, x, y, lastT) {
    this.handId = handId;
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.lastT = lastT;
    this.seenAt = lastT;
    this.initialised = false;
  }
}

export class HandFilter {
  constructor(mapper, mirrored = true, posAlpha = 0.5, velAlpha = 0.45,
              trackTimeout = 0.35, matchRadius = 0.30) {
    this.mapper = mapper;
    this.mirrored = mirrored;
    this.posAlpha = posAlpha;
    this.velAlpha = velAlpha;
    this.trackTimeout = trackTimeout;
    this.matchRadius = matchRadius;
    this.tracks = new Map();
    this.nextId = 1;
  }

  displayPoint(x, y) {
    if (this.mirrored) x = 1 - x;
    return this.mapper.mapPoint(x, y);
  }

  reset() { this.tracks.clear(); }

  update(rawHands, now) {
    const samples = new Map();
    const used = new Set();
    const prepared = [];

    for (const raw of rawHands) {
      if (!raw.points || raw.points.length < 21) continue;
      const landmarks = raw.points.map((p) => this.displayPoint(p[0], p[1]));
      const palm = mean(PALM_LANDMARKS.map((i) => landmarks[i]));
      const tips = mean([landmarks[INDEX_TIP], landmarks[MIDDLE_TIP]]);
      const strike = [0.45 * palm[0] + 0.55 * tips[0], 0.45 * palm[1] + 0.55 * tips[1]];
      prepared.push({ raw, landmarks, strike, palm });
    }

    for (const item of prepared) {
      const { raw, landmarks, strike } = item;
      let track = null;
      if (raw.label && this.tracks.has(raw.label) && !used.has(raw.label)) {
        track = this.tracks.get(raw.label);
      }
      if (!track) track = this.match(strike, used);
      if (!track) track = this.newTrack(raw.label, strike, now, used);
      used.add(track.handId);

      let dt = track.lastT ? now - track.lastT : 1 / 30;
      dt = Math.max(1e-3, Math.min(0.25, dt));

      const jumped = track.initialised &&
        Math.hypot(strike[0] - track.x, strike[1] - track.y) > 0.5;
      if (!track.initialised || jumped) {
        track.x = strike[0];
        track.y = strike[1];
        track.vy = 0;
        track.vx = 0;
        track.initialised = true;
      } else {
        const sx = track.x + this.posAlpha * (strike[0] - track.x);
        const sy = track.y + this.posAlpha * (strike[1] - track.y);
        const rawVy = (sy - track.y) / dt;
        const rawVx = (sx - track.x) / dt;
        track.vy += this.velAlpha * (rawVy - track.vy);
        track.vx += this.velAlpha * (rawVx - track.vx);
        track.x = sx;
        track.y = sy;
      }

      track.lastT = now;
      track.seenAt = now;
      samples.set(track.handId, {
        handId: track.handId,
        strike: [track.x, track.y],
        wrist: landmarks[WRIST],
        indexTip: landmarks[INDEX_TIP],
        middleTip: landmarks[MIDDLE_TIP],
        velocityY: track.vy,
        speed: Math.hypot(track.vx, track.vy),
        landmarks,
        confidence: raw.score || 1,
        seenAt: now,
      });
    }

    for (const [handId, track] of [...this.tracks.entries()]) {
      if (now - track.seenAt > this.trackTimeout) this.tracks.delete(handId);
    }
    return samples;
  }

  match(strike, used) {
    let best = null;
    let bestD = this.matchRadius;
    for (const track of this.tracks.values()) {
      if (used.has(track.handId)) continue;
      const d = Math.hypot(track.x - strike[0], track.y - strike[1]);
      if (d < bestD) { best = track; bestD = d; }
    }
    return best;
  }

  newTrack(label, strike, now, used) {
    let handId = label && !this.tracks.has(label) && !used.has(label) ? label : "";
    if (!handId) {
      while (this.tracks.has("H" + this.nextId)) this.nextId += 1;
      handId = "H" + this.nextId;
      this.nextId += 1;
    }
    const track = new Track(handId, strike[0], strike[1], now);
    this.tracks.set(handId, track);
    return track;
  }
}
