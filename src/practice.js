// Practice mode: fixed exercises plus timing scoring. Ported from
// airdrums/practice.py. Patterns are (beat, padId) counted in quarter notes.

export const PATTERNS = {
  "Beginner Quarters": [
    [0, "kick"], [1, "snare"], [2, "kick"], [3, "snare"],
    [4, "kick"], [5, "snare"], [6, "kick"], [7, "snare"],
  ],
  "Basic Rock": [
    [0, "hihat"], [0.5, "hihat"], [1, "hihat"], [1.5, "hihat"],
    [2, "hihat"], [2.5, "hihat"], [3, "hihat"], [3.5, "hihat"],
    [4, "hihat"], [4.5, "hihat"], [5, "hihat"], [5.5, "hihat"],
    [6, "hihat"], [6.5, "hihat"], [7, "hihat"], [7.5, "hihat"],
    [0, "kick"], [2.5, "kick"], [4, "kick"], [6.5, "kick"],
    [1, "snare"], [3, "snare"], [5, "snare"], [7, "snare"],
  ],
  "Four on the Floor": [
    [0, "kick"], [1, "kick"], [2, "kick"], [3, "kick"],
    [4, "kick"], [5, "kick"], [6, "kick"], [7, "kick"],
    [0.5, "hihat"], [1.5, "hihat"], [2.5, "hihat"], [3.5, "hihat"],
    [4.5, "hihat"], [5.5, "hihat"], [6.5, "hihat"], [7.5, "hihat"],
    [2, "snare"], [6, "snare"],
  ],
  "Half-Time Groove": [
    [0, "kick"], [3, "kick"], [4, "kick"], [7, "kick"],
    [2, "snare"], [6, "snare"],
    [0.5, "hihat"], [1.5, "hihat"], [2.5, "hihat"], [3.5, "hihat"],
    [4.5, "hihat"], [5.5, "hihat"], [6.5, "hihat"], [7.5, "hihat"],
  ],
  "Tom Fill": [
    [0, "hightom"], [1, "hightom"], [2, "floortom"], [3, "floortom"],
    [4, "snare"], [5, "snare"], [6, "kick"], [7, "crash"],
  ],
};

export const PERFECT = "perfect";
export const GOOD = "good";
export const MISS = "miss";
export const EXTRA = "extra";

class Note {
  constructor(time, padId) {
    this.time = time;
    this.padId = padId;
    this.judgment = "";
    this.error = 0;
  }
  get judged() { return !!this.judgment; }
}

export class PracticeSession {
  constructor(pattern = "Basic Rock", bpm = 90, startTime = 0, leadIn = 2.0,
              perfectWindow = 0.06, goodWindow = 0.14, missWindow = 0.22) {
    this.patternName = PATTERNS[pattern] ? pattern : Object.keys(PATTERNS)[0];
    this.bpm = bpm;
    this.startTime = startTime;
    this.leadIn = leadIn;
    this.perfectWindow = perfectWindow;
    this.goodWindow = goodWindow;
    this.missWindow = missWindow;
    const beat = 60 / Math.max(1, this.bpm);
    const rows = PATTERNS[this.patternName].slice().sort((a, b) => (a[0] - b[0]) || (a[1] < b[1] ? -1 : 1));
    this.notes = rows.map(([b, pad]) => new Note(startTime + leadIn + b * beat, pad));
    this.perfect = 0;
    this.good = 0;
    this.missed = 0;
    this.extra = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.finished = false;
  }

  get endTime() {
    return this.notes.length ? this.notes[this.notes.length - 1].time + this.missWindow : this.startTime;
  }

  progress(now) {
    const first = this.notes.length ? this.notes[0].time : this.startTime;
    const span = Math.max(1e-3, this.endTime - first);
    return Math.min(1, Math.max(0, (now - first) / span));
  }

  countIn(now) {
    const remaining = this.startTime + this.leadIn - now;
    if (remaining <= 0) return 0;
    return Math.floor(remaining / (60 / Math.max(1, this.bpm))) + 1;
  }

  update(now) {
    for (const note of this.notes) {
      if (!note.judged && now > note.time + this.missWindow) {
        note.judgment = MISS;
        this.missed += 1;
        this.combo = 0;
      }
    }
    if (now > this.endTime) this.finished = true;
  }

  registerHit(padId, now) {
    let best = null;
    let bestErr = this.missWindow;
    for (const note of this.notes) {
      if (note.judged || note.padId !== padId) continue;
      const err = Math.abs(now - note.time);
      if (err <= bestErr) { best = note; bestErr = err; }
    }
    if (!best) { this.extra += 1; this.combo = 0; return EXTRA; }
    best.error = now - best.time;
    if (Math.abs(best.error) <= this.perfectWindow) {
      best.judgment = PERFECT;
      this.perfect += 1;
    } else {
      best.judgment = GOOD;
      this.good += 1;
    }
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    return best.judgment;
  }

  get totalNotes() { return this.notes.length; }

  accuracy() {
    const total = Math.max(1, this.totalNotes);
    const score = this.perfect + 0.6 * this.good - 0.15 * this.extra;
    return Math.min(1, Math.max(0, score / total));
  }

  meanErrorMs() {
    const errs = this.notes.filter((n) => n.judgment === PERFECT || n.judgment === GOOD)
      .map((n) => Math.abs(n.error));
    return errs.length ? 1000 * errs.reduce((a, b) => a + b, 0) / errs.length : 0;
  }

  grade() {
    const acc = this.accuracy();
    if (acc >= 0.95) return "S";
    if (acc >= 0.85) return "A";
    if (acc >= 0.7) return "B";
    if (acc >= 0.55) return "C";
    return "D";
  }

  stats() {
    return {
      pattern: this.patternName,
      bpm: this.bpm,
      notes: this.totalNotes,
      perfect: this.perfect,
      good: this.good,
      miss: this.missed,
      extra: this.extra,
      combo: this.combo,
      maxCombo: this.maxCombo,
      accuracy: this.accuracy(),
      errorMs: this.meanErrorMs(),
      grade: this.grade(),
    };
  }

  upcoming(now, count = 6) {
    return this.notes.filter((n) => !n.judged && n.time >= now - this.missWindow).slice(0, count);
  }
}
