// Canvas drawing: mirrored camera, neon pads, hit effects, landmarks and HUD.
// The look follows airdrums/ui.py and airdrums/hud.py.

import * as C from "./config.js";
import { HAND_CONNECTIONS } from "./hands.js";

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export function rgba(color, alpha) {
  return "rgba(" + color[0] + "," + color[1] + "," + color[2] + "," + alpha + ")";
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.min(w, h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.w = 1;
    this.h = 1;
    this.dpr = 1;
    this.gradient = null;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.w = Math.max(1, Math.round(rect.width));
    this.h = Math.max(1, Math.round(rect.height));
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.gradient = null;
  }

  // the camera image, letterboxed so every pad stays on screen
  videoRect(vw, vh) {
    if (!vw || !vh) return { x: 0, y: 0, w: this.w, h: this.h };
    const scale = Math.min(this.w / vw, this.h / vh);
    const w = vw * scale;
    const h = vh * scale;
    return { x: (this.w - w) / 2, y: (this.h - h) / 2, w, h };
  }

  text(str, x, y, size, color, opts = {}) {
    const ctx = this.ctx;
    const weight = opts.bold ? "700" : "500";
    ctx.font = weight + " " + size + "px " + FONT;
    ctx.textAlign = opts.align || "left";
    ctx.textBaseline = opts.baseline || "alphabetic";
    ctx.fillStyle = rgba(color, opts.alpha === undefined ? 1 : opts.alpha);
    if (opts.glow) {
      ctx.shadowColor = rgba(color, 0.8);
      ctx.shadowBlur = opts.glow;
    }
    ctx.fillText(str, x, y);
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
  }

  panel(x, y, w, h, color, radius = 12, fill = 0.72) {
    const ctx = this.ctx;
    ctx.save();
    roundRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = "rgba(8,12,22," + fill + ")";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(color, 0.45);
    ctx.stroke();
    ctx.restore();
  }

  bar(x, y, w, h, frac, color, label) {
    const ctx = this.ctx;
    const value = Math.min(1, Math.max(0, frac));
    ctx.save();
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = "rgba(10,14,24,0.72)";
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.35);
    ctx.lineWidth = 1;
    ctx.stroke();
    if (value > 0.01) {
      roundRect(ctx, x + 1, y + 1, Math.max(3, (w - 2) * value), h - 2, (h - 2) / 2);
      ctx.fillStyle = rgba(color, 0.85);
      ctx.fill();
    }
    ctx.restore();
    this.text(label, x + 8, y + h / 2, Math.round(h * 0.62), C.TEXT, {
      baseline: "middle", bold: true, alpha: 0.92,
    });
  }

  draw(state) {
    const ctx = this.ctx;
    const now = state.now;
    const vr = state.videoRect;

    // background
    if (!this.gradient) {
      const g = ctx.createLinearGradient(0, 0, 0, this.h);
      g.addColorStop(0, rgba(C.BG_TOP, 1));
      g.addColorStop(1, rgba(C.BG_BOTTOM, 1));
      this.gradient = g;
    }
    ctx.fillStyle = this.gradient;
    ctx.fillRect(0, 0, this.w, this.h);

    // camera image, mirrored
    if (state.video && state.video.readyState >= 2 && vr.w > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(vr.x, vr.y, vr.w, vr.h);
      ctx.clip();
      if (state.settings.mirrored) {
        ctx.translate(vr.x * 2 + vr.w, 0);
        ctx.scale(-1, 1);
      }
      try {
        ctx.drawImage(state.video, vr.x, vr.y, vr.w, vr.h);
      } catch (err) {
        /* the frame can vanish mid-draw on some browsers */
      }
      ctx.restore();
      ctx.fillStyle = "rgba(3,5,12,0.42)";
      ctx.fillRect(vr.x, vr.y, vr.w, vr.h);
    }

    const toPx = (x, y) => [vr.x + x * vr.w, vr.y + y * vr.h];

    // pads
    for (const pad of state.pads) {
      const flash = pad.flash(now);
      const px = toPx(pad.rect.x, pad.rect.y);
      const r = { x: px[0], y: px[1], w: pad.rect.w * vr.w, h: pad.rect.h * vr.h };
      if (r.w < 8 || r.h < 8) continue;
      const radius = Math.max(10, Math.min(r.w, r.h) * 0.18);
      ctx.save();
      ctx.shadowColor = rgba(pad.color, 0.55 + 0.45 * flash);
      ctx.shadowBlur = 14 + 34 * flash;
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.fillStyle = rgba(pad.color, 0.10 + 0.44 * flash);
      ctx.fill();
      ctx.lineWidth = 1.6 + 2.6 * flash;
      ctx.strokeStyle = rgba(pad.color, 0.62 + 0.38 * flash);
      ctx.stroke();
      ctx.restore();

      const label = pad.label;
      const size = Math.max(9, Math.min(20, r.w * 0.115));
      this.text(label, r.x + r.w / 2, r.y + r.h / 2 + size * 0.35, size,
        flash > 0.3 ? C.WHITE : C.TEXT, { align: "center", bold: true, alpha: 0.95 });
      this.text(String(pad.key), r.x + 8, r.y + size * 0.85, Math.max(8, size * 0.8),
        C.TEXT_DIM, { bold: true, alpha: 0.9 });
    }

    // hit rings and sparks
    for (const rip of state.effects.ripples) {
      const p = Math.min(1, Math.max(0, (now - rip.t0) / state.effects.lifetime));
      const c = toPx(rip.x, rip.y);
      const fade = 1 - p;
      const radius = 8 + (34 + 70 * rip.intensity) * p;
      const alpha = 230 * fade * (0.35 + 0.65 * rip.intensity) / 255;
      ctx.save();
      ctx.shadowColor = rgba(rip.color, 0.7 * fade);
      ctx.shadowBlur = 18;
      if (radius > 2 && alpha > 0) {
        ctx.beginPath();
        ctx.arc(c[0], c[1], radius, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(rip.color, alpha);
        ctx.lineWidth = Math.max(2, 4 * fade + 1);
        ctx.stroke();
      }
      for (const [angle, speed, size] of rip.sparks) {
        const dist = speed * p * (60 + 60 * rip.intensity);
        const sx = c[0] + Math.cos(angle) * dist;
        const sy = c[1] + Math.sin(angle) * dist;
        const sa = 0.86 * fade;
        if (sa <= 0) continue;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.8, size * fade * 2), 0, Math.PI * 2);
        ctx.fillStyle = rgba(rip.color, sa);
        ctx.fill();
      }
      ctx.restore();
    }

    // landmarks
    if (state.settings.showLandmarks) {
      for (const hand of state.hands.values()) {
        const pts = hand.landmarks.map((p) => toPx(p[0], p[1]));
        if (pts.length < 21) continue;
        ctx.save();
        ctx.lineWidth = 2;
        ctx.strokeStyle = rgba(C.NEON_CYAN, 0.72);
        ctx.shadowColor = rgba(C.NEON_CYAN, 0.55);
        ctx.shadowBlur = 8;
        ctx.beginPath();
        for (const [a, b] of HAND_CONNECTIONS) {
          ctx.moveTo(pts[a][0], pts[a][1]);
          ctx.lineTo(pts[b][0], pts[b][1]);
        }
        ctx.stroke();
        ctx.fillStyle = rgba(C.WHITE, 0.82);
        for (let i = 0; i < pts.length; i += 1) {
          const big = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
          ctx.beginPath();
          ctx.arc(pts[i][0], pts[i][1], big ? 4 : 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        const s = toPx(hand.strike[0], hand.strike[1]);
        ctx.strokeStyle = rgba(C.NEON_PINK, 0.95);
        ctx.beginPath();
        ctx.arc(s[0], s[1], 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (state.video && state.video.readyState >= 2 && this.h > this.w * 1.05) {
      this.text("Rotate your phone for a bigger kit", this.w / 2, vr.y + vr.h * 0.06, 12,
        C.TEXT_DIM, { align: "center", bold: true, alpha: 0.9 });
    }

    this.hud(state, vr);
    if (state.calibration) this.calibrationPanel(state);
  }

  hud(state, vr) {
    const m = Math.max(10, Math.round(this.w * 0.014));
    this.text("AIRDRUMS AI", m, m + 20, 22, C.NEON_CYAN, { bold: true, glow: 12 });
    this.text("v" + C.APP_VERSION, m + 1, m + 38, 11, C.TEXT_DIM, { alpha: 0.9 });

    const fpsColor = state.fps >= 30 ? C.NEON_GREEN : C.NEON_ORANGE;
    this.text(Math.round(state.fps) + " FPS", this.w - m, m + 18, 17, fpsColor,
      { align: "right", bold: true, glow: 8 });
    this.text(state.backend, this.w - m, m + 36, 11, C.TEXT_DIM, { align: "right", alpha: 0.9 });

    if (state.recording) {
      const t = Math.max(0, Math.floor(state.recording));
      const ss = t % 60;
      this.text("● REC " + Math.floor(t / 60) + ":" + (ss < 10 ? "0" + ss : ss),
        this.w - m, m + 56, 13, C.NEON_PINK, { align: "right", bold: true, glow: 10 });
    }

    // mode and counters along the bottom of the play area
    const y = this.h - m - 6;
    const modeColor = state.mode === "practice" ? C.NEON_GREEN : C.NEON_PURPLE;
    this.text(state.mode === "practice" ? "PRACTICE" : "FREE PLAY", this.w - m, y, 15,
      modeColor, { align: "right", bold: true });
    this.text("hits " + state.hits, this.w - m, y - 20, 12, C.TEXT_DIM, { align: "right" });

    const barW = Math.min(150, Math.max(90, this.w * 0.16));
    this.bar(m, y - 16, barW, 16, state.settings.volume, C.NEON_CYAN,
      "VOL " + Math.round(state.settings.volume * 100) + "%");
    this.bar(m + barW + 8, y - 16, barW, 16, state.settings.sensitivity, C.NEON_PINK,
      "SENS " + Math.round(state.settings.sensitivity * 100) + "%");

    if (state.practice) this.practiceHud(state, vr);
  }

  practiceHud(state, vr) {
    const s = state.practice;
    const stats = s.stats();
    const m = Math.max(10, Math.round(this.w * 0.014));

    if (state.countIn > 0) {
      this.text(String(state.countIn), this.w / 2, this.h * 0.42, Math.min(84, this.h * 0.16),
        C.NEON_YELLOW, { align: "center", baseline: "middle", bold: true, glow: 24 });
    }

    // upcoming notes lane
    const laneW = Math.min(this.w * 0.5, 460);
    const laneX = (this.w - laneW) / 2;
    const laneY = vr.y + vr.h * 0.30;
    this.panel(laneX, laneY, laneW, 34, C.NEON_GREEN, 10, 0.55);
    const upcoming = s.upcoming(state.now, 6);
    if (upcoming.length) {
      const first = upcoming[0].time;
      const span = Math.max(0.001, upcoming[upcoming.length - 1].time - first);
      for (const note of upcoming) {
        const frac = (note.time - first) / span;
        const nx = laneX + 14 + frac * (laneW - 28);
        const pad = state.pads.find((p) => p.id === note.padId);
        const color = pad ? pad.color : C.TEXT;
        this.ctx.beginPath();
        this.ctx.arc(nx, laneY + 17, 6, 0, Math.PI * 2);
        this.ctx.fillStyle = rgba(color, 0.95);
        this.ctx.fill();
      }
    }

    // progress
    const progW = Math.min(this.w * 0.4, 360);
    const progX = (this.w - progW) / 2;
    const progY = this.h - m - 34;
    this.ctx.fillStyle = "rgba(30,36,52,0.85)";
    roundRect(this.ctx, progX, progY, progW, 5, 3);
    this.ctx.fill();
    this.ctx.fillStyle = rgba(C.NEON_GREEN, 0.95);
    roundRect(this.ctx, progX, progY, Math.max(1, progW * s.progress(state.now)), 5, 3);
    this.ctx.fill();

    // score card
    const cardW = Math.min(230, this.w * 0.34);
    const cardH = 116;
    const cx = m;
    const cy = Math.min(this.h - cardH - 60, vr.y + vr.h * 0.60);
    this.panel(cx, cy, cardW, cardH, C.NEON_GREEN, 12, 0.68);
    const pad = 12;
    this.text(stats.pattern, cx + pad, cy + 20, 12, C.TEXT, { bold: true, alpha: 0.95 });
    this.text("ACC " + (stats.accuracy * 100).toFixed(1) + "%", cx + pad, cy + 44, 19,
      C.NEON_GREEN, { bold: true, glow: 8 });
    this.text("grade " + stats.grade + "   combo " + stats.maxCombo, cx + pad, cy + 66, 12,
      C.TEXT, { alpha: 0.95 });
    this.text("perfect " + stats.perfect + "  good " + stats.good + "  miss " + stats.miss,
      cx + pad, cy + 86, 11, C.TEXT_DIM);
    this.text("extra " + stats.extra + "   timing +/-" + Math.round(stats.errorMs) + " ms",
      cx + pad, cy + 104, 11, C.TEXT_DIM);

    if (state.lastJudgment) {
      const colors = {
        perfect: C.NEON_GREEN, good: C.NEON_YELLOW, miss: C.NEON_PINK, extra: C.NEON_ORANGE,
      };
      this.text(state.lastJudgment.toUpperCase(), this.w / 2, this.h * 0.63,
        Math.min(30, this.h * 0.05), colors[state.lastJudgment] || C.TEXT,
        { align: "center", bold: true, glow: 16 });
    }
  }

  calibrationPanel(state) {
    const cal = state.calibration;
    const w = Math.min(this.w * 0.62, 480);
    const h = 84;
    const x = (this.w - w) / 2;
    const y = this.h * 0.40;
    this.panel(x, y, w, h, C.NEON_ORANGE, 12, 0.78);
    this.text("CALIBRATION", x + w / 2, y + 26, 15, C.NEON_ORANGE,
      { align: "center", bold: true });
    this.text(cal.instruction, x + w / 2, y + 50, 14, C.TEXT, { align: "center" });
    const barW = w - 40;
    this.ctx.fillStyle = "rgba(40,44,60,0.9)";
    roundRect(this.ctx, x + 20, y + 62, barW, 5, 3);
    this.ctx.fill();
    this.ctx.fillStyle = rgba(C.NEON_ORANGE, 0.95);
    roundRect(this.ctx, x + 20, y + 62, Math.max(1, barW * cal.progress), 5, 3);
    this.ctx.fill();
  }
}
