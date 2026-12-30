// Web Audio playback of the synthesised kit, the browser stand-in for
// airdrums/audio.py (pygame mixer -> AudioBufferSourceNode).
//
// A page that makes no sound is the worst failure this app can have, and a
// browser will happily keep an AudioContext suspended without telling anyone.
// So this module keeps its own state, reports it, and can prove it is making
// sound: the analyser sits on the exact signal that leaves for the speakers,
// and test() measures that signal instead of assuming.

import { buildKit, layerFor } from "./sounds.js";

const SILENCE = 1e-4;

export class DrumAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.analyser = null;
    this.recordDest = null;
    this.buffers = {};
    this.volume = 0.8;
    this.ready = false;
    this.buffersBuilt = false;
    this.reason = "";
    this.bufferPeaks = {};
    this.buildMs = 0;
    this.listeners = new Set();
    this.build = null;
    this.queued = null;
    this.lastPeak = 0;
    this.lastRms = 0;
    this.lastTest = null;
    this.metering = false;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    const snap = this.snapshot();
    for (const fn of this.listeners) {
      try { fn(snap); } catch (err) { /* a bad listener must not break audio */ }
    }
  }

  stateName() {
    if (!this.ctx) return "off";
    return this.ctx.state || "unknown";
  }

  snapshot() {
    return {
      ready: this.ready,
      building: !!this.build,
      reason: this.reason,
      state: this.stateName(),
      sampleRate: this.ctx ? this.ctx.sampleRate : 0,
      baseLatency: this.ctx && this.ctx.baseLatency ? this.ctx.baseLatency : 0,
      outputLatency: this.ctx && this.ctx.outputLatency ? this.ctx.outputLatency : 0,
      volume: this.volume,
      masterGain: this.master ? this.master.gain.value : null,
      bufferPeaks: this.bufferPeaks,
      buildMs: this.buildMs,
      lastPeak: this.lastPeak,
      lastRms: this.lastRms,
      lastTest: this.lastTest,
      destinationChannels: this.ctx && this.ctx.destination ? this.ctx.destination.maxChannelCount : 0,
    };
  }

  // Build the context and the kit once. Safe to call from every gesture.
  ensure() {
    if (this.ready) return Promise.resolve(true);
    if (this.build) return this.build;
    this.build = this.buildNow().then(
      () => { this.build = null; return this.ready; },
      () => { this.build = null; return false; },
    );
    return this.build;
  }

  async buildNow() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error("this browser has no Web Audio");
      if (!this.ctx) {
        this.ctx = new Ctx({ latencyHint: "interactive" });
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.18;
        // master -> compressor -> analyser -> destination. The analyser passes
        // the signal through untouched, so what it reads is what the speakers
        // are handed.
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 2048;
        this.analyser.smoothingTimeConstant = 0;
        this.master.connect(this.compressor);
        this.compressor.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
        const announce = () => this.emit();
        if (this.ctx.addEventListener) this.ctx.addEventListener("statechange", announce);
        else this.ctx.onstatechange = announce;
      }

      if (!this.buffersBuilt) {
        const startedAt = performance.now();
        const sr = this.ctx.sampleRate;
        const kit = buildKit(sr);
        for (const padId of Object.keys(kit)) {
          this.buffers[padId] = {};
          let loudest = 0;
          for (const layer of Object.keys(kit[padId])) {
            const data = kit[padId][layer];
            let peak = 0;
            for (let i = 0; i < data.length; i += 1) {
              const a = data[i] < 0 ? -data[i] : data[i];
              if (a > peak) peak = a;
            }
            if (peak > loudest) loudest = peak;
            if (!(peak > SILENCE)) throw new Error("the " + padId + " sound came out silent");
            const buffer = this.ctx.createBuffer(1, data.length, sr);
            buffer.copyToChannel(data, 0);
            this.buffers[padId][layer] = buffer;
          }
          this.bufferPeaks[padId] = loudest;
        }
        this.buffersBuilt = true;
        this.buildMs = Math.round(performance.now() - startedAt);
      }

      this.ready = true;
      this.reason = "";
      this.emit();
      return true;
    } catch (err) {
      this.reason = String((err && err.message) || err);
      this.ready = false;
      this.emit();
      return false;
    }
  }

  // The drum output as a MediaStream, for the in page recorder. The analyser
  // already carries exactly what the speakers get, so recording taps it too.
  recordStream() {
    if (!this.ctx || !this.analyser) return null;
    try {
      if (!this.recordDest) {
        this.recordDest = this.ctx.createMediaStreamDestination();
        this.analyser.connect(this.recordDest);
      }
      return this.recordDest.stream;
    } catch (err) {
      return null;
    }
  }

  // A silent one frame buffer, the usual trick for getting a context going.
  poke() {
    if (!this.ctx || !this.master) return;
    try {
      const buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.master);
      src.start(0);
    } catch (err) { /* not fatal */ }
  }

  // Call from inside any real user gesture. Creates the context if it does not
  // exist yet and resumes it if the browser left it suspended.
  async unlock() {
    if (!this.ctx) await this.ensure();
    if (!this.ctx) return false;
    if (this.ctx.state !== "running") {
      try { await this.ctx.resume(); } catch (err) { /* stays suspended; UI reports it */ }
    }
    if (this.ctx.state === "running") this.poke();
    this.emit();
    return this.ctx.state === "running";
  }

  play(padId, intensity = 1) {
    if (!this.ready || !this.ctx) {
      // first hit before the kit is ready: build it, then play this one hit
      if (!this.queued) {
        this.queued = { padId, intensity };
        this.ensure().then(() => {
          const hit = this.queued;
          this.queued = null;
          if (hit && this.ready) this.play(hit.padId, hit.intensity);
        });
      }
      return false;
    }
    if (this.ctx.state !== "running") {
      this.ctx.resume().catch(() => {});
      this.emit();
    }
    const layer = layerFor(intensity);
    const buffer = this.buffers[padId] && (this.buffers[padId][layer] || this.buffers[padId].h);
    if (!buffer) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.45 + 0.55 * Math.max(0, Math.min(1, intensity));
    src.connect(gain);
    gain.connect(this.master);
    src.start();
    // keep the reported level honest: measure this hit as it leaves the page
    if (!this.metering) {
      this.metering = true;
      this.measure(260).then(() => { this.metering = false; }, () => { this.metering = false; });
    }
    return true;
  }

  // Peak and RMS of what actually reaches the destination over the next ms.
  measure(ms = 420) {
    return new Promise((resolve) => {
      if (!this.analyser) { resolve({ peak: 0, rms: 0 }); return; }
      const buf = new Float32Array(this.analyser.fftSize);
      let peak = 0;
      let sumSq = 0;
      let count = 0;
      const startedAt = performance.now();
      const tick = () => {
        this.analyser.getFloatTimeDomainData(buf);
        for (let i = 0; i < buf.length; i += 1) {
          const v = buf[i];
          const a = v < 0 ? -v : v;
          if (a > peak) peak = a;
          sumSq += v * v;
        }
        count += buf.length;
        if (performance.now() - startedAt < ms) {
          setTimeout(tick, 16);
        } else {
          const rms = Math.sqrt(sumSq / Math.max(1, count));
          this.lastPeak = peak;
          this.lastRms = rms;
          this.emit();
          resolve({ peak, rms });
        }
      };
      tick();
    });
  }

  // Play one drum and report whether signal really came out of the graph.
  async test(padId = "kick") {
    await this.unlock();
    if (!this.ready) {
      const failed = { ok: false, state: this.stateName(), reason: this.reason, peak: 0, rms: 0, at: Date.now() };
      this.lastTest = failed;
      this.emit();
      return failed;
    }
    this.play(padId, 1);
    const m = await this.measure(520);
    const result = {
      ok: m.peak > SILENCE,
      state: this.stateName(),
      reason: this.reason,
      peak: m.peak,
      rms: m.rms,
      at: Date.now(),
    };
    this.lastTest = result;
    this.emit();
    return result;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, Number(volume)));
    if (this.master) this.master.gain.value = this.volume;
    this.emit();
  }
}
