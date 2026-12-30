// Two step calibration: reach up, then reach down, then stretch that band over
// the play area. Ported from airdrums/calibration.py.

export class CalibrationFlow {
  constructor(now, hold = 2.5, warmup = 1.2, minSpan = 0.15) {
    this.hold = hold;
    this.warmup = warmup;
    this.minSpan = minSpan;
    this.stage = "up";
    this.stageStarted = now + warmup;
    this.started = now;
    this.up = [];
    this.down = [];
    this.result = null;
  }

  get stageEnds() { return this.stageStarted + this.hold; }

  get progress() {
    const total = this.warmup + 2 * this.hold;
    return Math.min(1, Math.max(0, (this.now - this.started) / total));
  }

  get instruction() {
    if (this.stage === "up") return "Hold both hands HIGH in the frame";
    if (this.stage === "down") return "Now hold both hands LOW in the frame";
    return "Calibrated";
  }

  update(hands, now) {
    this.now = now;
    if (this.stage === "done") return this.stage;
    if (now < this.stageStarted) return this.stage;
    const ys = [...hands.values()].map((h) => h.strike[1]);
    if (ys.length) {
      (this.stage === "up" ? this.up : this.down).push(...ys);
    }
    if (now >= this.stageEnds) {
      if (this.stage === "up") {
        this.stage = "down";
        this.stageStarted = now;
      } else {
        this.stage = "done";
        this.finish();
      }
    }
    return this.stage;
  }

  finish() {
    if (this.up.length < 5 || this.down.length < 5) {
      this.result = { yTop: 0.05, yBottom: 0.95, ok: false, reason: "hands not seen long enough" };
      return;
    }
    const top = Math.min(...this.up) - 0.02;
    const bottom = Math.max(...this.down) + 0.02;
    if (bottom - top < this.minSpan) {
      this.result = { yTop: 0.05, yBottom: 0.95, ok: false, reason: "not enough movement to measure" };
      return;
    }
    this.result = {
      yTop: Math.round(top * 1000) / 1000,
      yBottom: Math.round(bottom * 1000) / 1000,
      ok: true,
      reason: "",
    };
  }
}
