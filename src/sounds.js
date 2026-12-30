// Synthesised drum sounds, ported from airdrums/sounds.py. Every instrument is
// built from oscillators, noise and filters at load time, so nothing sampled
// or copyrighted ever ships with the page.

export const LAYERS = ["s", "m", "h"];

function arange(duration, sr) {
  const n = Math.round(duration * sr);
  const t = new Float64Array(n);
  for (let i = 0; i < n; i += 1) t[i] = i / sr;
  return t;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function noiseArray(n, seed) {
  const rng = makeRng(seed);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    out[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  return out;
}

function sinc(x) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function firLowpass(cutoff, sr, taps = 127) {
  taps = taps | 1;
  const h = new Float64Array(taps);
  const mid = (taps - 1) / 2;
  const fc = Math.min(0.49, Math.max(0.001, cutoff / sr));
  let sum = 0;
  for (let i = 0; i < taps; i += 1) {
    const n = i - mid;
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1));
    h[i] = sinc(2 * fc * n) * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i += 1) h[i] /= sum;
  return h;
}

function firHighpass(cutoff, sr, taps = 127) {
  const h = firLowpass(cutoff, sr, taps);
  const mid = ((taps | 1) - 1) / 2;
  for (let i = 0; i < h.length; i += 1) h[i] = -h[i];
  h[mid] += 1;
  return h;
}

// same-size convolution, matching numpy's mode="same"
function apply(x, kernel) {
  const n = x.length;
  const m = kernel.length;
  const mid = (m - 1) / 2;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let acc = 0;
    const start = Math.max(0, i + mid - n + 1);
    const end = Math.min(m, i + mid + 1);
    for (let k = start; k < end; k += 1) acc += x[i - k + mid] * kernel[k];
    out[i] = acc;
  }
  return out;
}

function bandpass(x, low, high, sr) {
  return apply(apply(x, firLowpass(high, sr)), firHighpass(low, sr));
}

function attack(x, sr, ms = 1.5) {
  const n = Math.max(1, Math.round((sr * ms) / 1000));
  if (n >= x.length) return x;
  for (let i = 0; i < n; i += 1) x[i] *= i / n;
  return x;
}

function softClip(x, drive = 1) {
  if (drive <= 0) return x;
  const norm = Math.tanh(drive);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i += 1) out[i] = Math.tanh(x[i] * drive) / norm;
  return out;
}

function normalise(x, peak = 0.92) {
  let max = 0;
  for (let i = 0; i < x.length; i += 1) {
    const a = Math.abs(x[i]);
    if (a > max) max = a;
  }
  const gain = peak / (max || 1);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i += 1) out[i] = x[i] * gain;
  return out;
}

function metal(t, partials, decay) {
  const out = new Float64Array(t.length);
  for (const [freq, weight] of partials) {
    const w = 2 * Math.PI * freq;
    for (let i = 0; i < t.length; i += 1) {
      out[i] += weight * Math.sign(Math.sin(w * t[i]));
    }
  }
  for (let i = 0; i < t.length; i += 1) out[i] *= Math.exp(-t[i] * decay);
  return out;
}

// ---- instruments ---------------------------------------------------------
function kick(sr) {
  const t = arange(0.55, sr);
  const body = new Float64Array(t.length);
  let phase = 0;
  for (let i = 0; i < t.length; i += 1) {
    const f = 45 + 125 * Math.exp(-t[i] * 32);
    phase += (2 * Math.PI * f) / sr;
    body[i] = Math.sin(phase) * Math.exp(-t[i] * 6.5);
    body[i] += Math.sin(2 * Math.PI * 54 * t[i]) * Math.exp(-t[i] * 9) * 0.35;
  }
  const click = apply(noiseArray(t.length, 11), firLowpass(4500, sr));
  for (let i = 0; i < t.length; i += 1) {
    click[i] *= Math.exp(-t[i] * 320) * 0.32;
    body[i] += click[i];
  }
  return normalise(attack(softClip(body, 1.25), sr, 0.6));
}

function snare(sr) {
  const t = arange(0.34, sr);
  const tone = new Float64Array(t.length);
  for (let i = 0; i < t.length; i += 1) {
    const e = Math.exp(-t[i] * 26);
    tone[i] = (0.6 * Math.sin(2 * Math.PI * 182 * t[i]) +
               0.3 * Math.sin(2 * Math.PI * 331 * t[i]) +
               0.14 * Math.sin(2 * Math.PI * 517 * t[i])) * e;
  }
  const noise = bandpass(noiseArray(t.length, 23), 1200, 9500, sr);
  const rattle = bandpass(noiseArray(t.length, 24), 400, 2500, sr);
  const mix = new Float64Array(t.length);
  for (let i = 0; i < t.length; i += 1) {
    mix[i] = tone[i] * 0.55 + noise[i] * Math.exp(-t[i] * 17) * 0.85 +
             rattle[i] * Math.exp(-t[i] * 12) * 0.18;
  }
  return normalise(attack(softClip(mix, 1.1), sr, 0.5));
}

function hihat(sr) {
  const t = arange(0.11, sr);
  const partials = [[205.3, 0.5], [304.4, 0.42], [369.6, 0.34], [522.7, 0.3],
                    [540.0, 0.28], [800.0, 0.22], [2410.0, 0.16]];
  let met = metal(t, partials, 78);
  met = apply(met, firHighpass(7000, sr, 95));
  const noise = apply(noiseArray(t.length, 37), firHighpass(8000, sr, 95));
  const mix = new Float64Array(t.length);
  for (let i = 0; i < t.length; i += 1) {
    mix[i] = met[i] * 0.9 + noise[i] * Math.exp(-t[i] * 90) * 0.55;
  }
  return normalise(attack(mix, sr, 0.3));
}

function crash(sr) {
  const t = arange(1.9, sr);
  const partials = [[313.0, 0.3], [457.0, 0.26], [612.0, 0.22], [841.0, 0.2],
                    [1194.0, 0.16], [1687.0, 0.12], [2530.0, 0.1]];
  let met = metal(t, partials, 2.6);
  met = apply(met, firHighpass(3200, sr, 95));
  const noise = apply(noiseArray(t.length, 53), firHighpass(4200, sr, 95));
  const mix = new Float64Array(t.length);
  for (let i = 0; i < t.length; i += 1) {
    mix[i] = met[i] * 0.55 + noise[i] * Math.exp(-t[i] * 2.1) * 0.75 +
             Math.exp(-t[i] * 2.4) * 0.1 * Math.sin(2 * Math.PI * 420 * t[i]);
  }
  return normalise(attack(mix, sr, 0.4));
}

function ride(sr) {
  const t = arange(1.35, sr);
  const out = new Float64Array(t.length);
  for (const [freq, weight, decay] of [[3160, 0.5, 3.6], [4210, 0.35, 4.2],
                                       [5380, 0.28, 4.8], [6740, 0.2, 5.4]]) {
    for (let i = 0; i < t.length; i += 1) {
      out[i] += weight * Math.sin(2 * Math.PI * freq * t[i]) * Math.exp(-t[i] * decay);
    }
  }
  const wash = apply(noiseArray(t.length, 71), firHighpass(5200, sr, 95));
  for (let i = 0; i < t.length; i += 1) {
    out[i] += wash[i] * Math.exp(-t[i] * 5.5) * 0.3;
    out[i] += Math.exp(-t[i] * 22) * 0.25 * Math.sin(2 * Math.PI * 1580 * t[i]);
  }
  return normalise(attack(out, sr, 0.3));
}

function highTom(sr) {
  const t = arange(0.42, sr);
  const out = new Float64Array(t.length);
  let phase = 0;
  for (let i = 0; i < t.length; i += 1) {
    const f = 196 + 150 * Math.exp(-t[i] * 22);
    phase += (2 * Math.PI * f) / sr;
    out[i] = Math.sin(phase) * Math.exp(-t[i] * 11);
    out[i] += 0.22 * Math.sin(2 * Math.PI * 2.02 * 196 * t[i]) * Math.exp(-t[i] * 16);
  }
  const stick = apply(noiseArray(t.length, 89), firLowpass(5000, sr));
  for (let i = 0; i < t.length; i += 1) out[i] += stick[i] * Math.exp(-t[i] * 260) * 0.35;
  return normalise(attack(softClip(out, 1.1), sr, 0.5));
}

function floorTom(sr) {
  const t = arange(0.62, sr);
  const out = new Float64Array(t.length);
  let phase = 0;
  for (let i = 0; i < t.length; i += 1) {
    const f = 96 + 96 * Math.exp(-t[i] * 16);
    phase += (2 * Math.PI * f) / sr;
    out[i] = Math.sin(phase) * Math.exp(-t[i] * 7.5);
    out[i] += 0.18 * Math.sin(2 * Math.PI * 1.98 * 96 * t[i]) * Math.exp(-t[i] * 11);
  }
  const stick = apply(noiseArray(t.length, 101), firLowpass(3500, sr));
  for (let i = 0; i < t.length; i += 1) out[i] += stick[i] * Math.exp(-t[i] * 220) * 0.3;
  return normalise(attack(softClip(out, 1.15), sr, 0.7));
}

export const INSTRUMENTS = {
  kick, snare, hihat, crash, ride, hightom: highTom, floortom: floorTom,
};

export function makeLayers(base, sr) {
  const soft = apply(base, firLowpass(12000, sr, 95));
  const med = apply(base, firLowpass(16000, sr, 95));
  const out = {};
  out.s = new Float32Array(soft.length);
  out.m = new Float32Array(med.length);
  out.h = new Float32Array(base.length);
  for (let i = 0; i < base.length; i += 1) {
    out.s[i] = soft[i] * 0.4;
    out.m[i] = med[i] * 0.72;
    out.h[i] = base[i];
  }
  return out;
}

export function layerFor(intensity) {
  if (intensity < 0.42) return "s";
  if (intensity < 0.76) return "m";
  return "h";
}

// Render the whole kit. onProgress(name, index, total) lets the page show
// what it is doing while the oscillators run.
export function buildKit(sr, onProgress) {
  const kit = {};
  const names = Object.keys(INSTRUMENTS);
  names.forEach((name, index) => {
    if (onProgress) onProgress(name, index, names.length);
    const base = INSTRUMENTS[name](sr);
    kit[name] = makeLayers(base, sr);
  });
  return kit;
}
