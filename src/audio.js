// Web Audio playback of the synthesised kit, the browser stand-in for
// airdrums/audio.py (pygame mixer -> AudioBufferSourceNode).

import { buildKit, layerFor } from "./sounds.js";

export class DrumAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.buffers = {};
    this.volume = 0.8;
    this.ready = false;
    this.reason = "";
  }

  async init(onProgress) {
    if (this.ready) return true;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error("Web Audio is not available in this browser");
      this.ctx = new Ctx({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.18;
      this.master.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      const sr = this.ctx.sampleRate;
      const kit = buildKit(sr, onProgress);
      for (const padId of Object.keys(kit)) {
        this.buffers[padId] = {};
        for (const layer of Object.keys(kit[padId])) {
          const data = kit[padId][layer];
          const buffer = this.ctx.createBuffer(1, data.length, sr);
          buffer.copyToChannel(data, 0);
          this.buffers[padId][layer] = buffer;
        }
      }
      this.ready = true;
      return true;
    } catch (err) {
      this.reason = String((err && err.message) || err);
      this.ready = false;
      return false;
    }
  }

  async resume() {
    if (this.ctx && this.ctx.state === "suspended") {
      try { await this.ctx.resume(); } catch (err) { /* ignore */ }
    }
  }

  play(padId, intensity = 1) {
    if (!this.ready || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    const layer = layerFor(intensity);
    const buffer = (this.buffers[padId] && (this.buffers[padId][layer] || this.buffers[padId].h));
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.45 + 0.55 * Math.max(0, Math.min(1, intensity));
    src.connect(gain);
    gain.connect(this.master);
    src.start();
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, Number(volume)));
    if (this.master) this.master.gain.value = this.volume;
  }
}
