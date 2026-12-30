// AirDrums AI in the browser: camera, hand tracking, hit detection, sound,
// practice scoring and the canvas UI. The logic mirrors the Python app in
// airdrums/app.py, module for module.

import * as C from "./config.js?v=4";
import { defaultPads, CoordMapper } from "./geometry.js?v=4";
import { HandFilter } from "./hands.js?v=4";
import { HitDetector } from "./hits.js?v=4";
import { PracticeSession, PATTERNS } from "./practice.js?v=4";
import { EffectSystem } from "./effects.js?v=4";
import { DrumAudio } from "./audio.js?v=4";
import { Renderer } from "./render.js?v=4";
import { CalibrationFlow } from "./calibration.js?v=4";
import { SimulatedHands } from "./simulate.js?v=4";
import { Recorder, recordingSupported } from "./recorder.js?v=4";

const $ = (id) => document.getElementById(id);

const ui = {
  canvas: $("stage"),
  overlay: $("overlay"),
  overlayCard: $("overlayCard"),
  overlayTitle: $("overlayTitle"),
  overlayText: $("overlayText"),
  overlayActions: $("overlayActions"),
  toast: $("toast"),
  status: $("status"),
  video: $("cam"),
  modeSeg: $("modeSeg"),
  patternSel: $("patternSel"),
  startBtn: $("startBtn"),
  calBtn: $("calBtn"),
  lmBtn: $("lmBtn"),
  mirrorBtn: $("mirrorBtn"),
  fsBtn: $("fsBtn"),
  helpBtn: $("helpBtn"),
  vol: $("vol"),
  sens: $("sens"),
  soundBtn: $("soundBtn"),
  recBtn: $("recBtn"),
};

const state = {
  settings: C.loadSettings(),
  pads: defaultPads(),
  mapper: null,
  detector: null,
  handFilter: null,
  effects: new EffectSystem(),
  audio: new DrumAudio(),
  renderer: null,
  practice: null,
  calibration: null,
  mode: "free",
  hands: new Map(),
  hitCount: 0,
  fps: 0,
  backend: "camera off",
  started: false,
  running: false,
  sim: null,
  landmarker: null,
  lastVideoTime: -1,
  lastFrame: 0,
  t0: 0,
  detectErrors: 0,
  lastJudgment: "",
  judgmentUntil: 0,
  finishedAnnounced: false,
  cameraError: null,
  toastTimer: null,
  saveTimer: null,
  handsSeen: 0,
  recorder: null,
  recording: 0,
};

const params = new URLSearchParams(location.search);
const FORCE_SIM = params.get("sim") === "1";
const FORCE_DEMO = params.get("demo") === "1";

// ---------------------------------------------------------------- helpers
function nowSeconds() {
  return (performance.now() - state.t0) / 1000;
}

function setStatus(text) {
  ui.status.textContent = text;
}

function toast(text, ms = 2400) {
  ui.toast.textContent = text;
  ui.toast.classList.add("show");
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => ui.toast.classList.remove("show"), ms);
}

function saveSoon() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => C.saveSettings(state.settings), 300);
}

function showOverlay(title, lines, actions) {
  ui.overlayTitle.textContent = title;
  ui.overlayText.innerHTML = "";
  for (const line of lines || []) {
    const p = document.createElement("p");
    p.textContent = line;
    ui.overlayText.appendChild(p);
  }
  ui.overlayActions.innerHTML = "";
  for (const action of actions || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = action.label;
    if (action.primary) btn.className = "primary";
    btn.addEventListener("click", action.onClick);
    ui.overlayActions.appendChild(btn);
  }
  ui.overlay.classList.remove("hidden");
}

function hideOverlay() {
  ui.overlay.classList.add("hidden");
}

function helpOverlay() {
  showOverlay("Controls", [
    "Hands: move over a pad and strike downward.",
    "1 - 7: play a pad from the keyboard. Click or tap a pad to play it too.",
    "Tab: free play / practice.  Space: start or restart the exercise.",
    "L: landmarks.  M: mirror.  C: calibrate reach.  F: fullscreen.",
    "Sensitivity raises how easily a downward move counts as a hit.",
    "Stand about one metre from the camera so both hands fit in the frame.",
  ], [{ label: "Back", primary: true, onClick: hideOverlay }]);
}

// ---------------------------------------------------------------- sound status
// The button in the bar always says what the audio is doing, and clicking it
// measures the real output, so a silent page can never be silent about why.
function renderSoundChip(snap) {
  if (!ui.soundBtn) return;
  let label = "sound: " + snap.state;
  let cls = "bad";
  if (snap.reason) {
    label = "sound: blocked";
  } else if (snap.ready && snap.state === "running") {
    label = "sound: on";
    cls = "ok";
  } else if (!snap.ready && snap.building) {
    label = "sound: starting…";
    cls = "warn";
  } else if (!snap.ready) {
    label = "sound: off — tap";
    cls = "warn";
  } else {
    label = "sound: " + snap.state + " — tap";
    cls = "warn";
  }
  ui.soundBtn.textContent = label;
  ui.soundBtn.classList.remove("ok", "warn", "bad");
  ui.soundBtn.classList.add(cls);
  ui.soundBtn.title = "Sound status. Click to test the speakers and see what is blocking it.";
}

function soundOverlay() {
  const s = state.audio.snapshot();
  const peaks = Object.keys(s.bufferPeaks || {}).map((k) => s.bufferPeaks[k]);
  const loudest = peaks.length ? Math.max.apply(null, peaks) : 0;
  const lines = [
    "Audio engine: " + s.state + (s.reason ? " — " + s.reason : ""),
    "Sample rate: " + (s.sampleRate || "—") + " Hz · latency " +
      Math.round((s.baseLatency || 0) * 1000) + " ms",
    "Volume: " + Math.round(s.volume * 100) + "% · master gain " +
      (s.masterGain === null ? "—" : s.masterGain.toFixed(2)),
    "Kit: " + peaks.length + " drums × 3 layers · loudest " + loudest.toFixed(2) +
      " · built in " + s.buildMs + " ms",
  ];
  if (s.lastTest) {
    lines.push("Last test: output peak " + s.lastTest.peak.toFixed(2) +
      " · rms " + s.lastTest.rms.toFixed(3) +
      (s.lastTest.ok ? " · the page is making sound" : " · no signal reached the speakers"));
  } else {
    lines.push("Press Test sound: it plays a kick and measures what leaves the page.");
  }
  if (s.state === "suspended") {
    lines.push("The browser has the audio paused. Test sound also turns it back on.");
  }
  if (s.lastTest && s.lastTest.ok) {
    lines.push("If that peak is above zero and you still hear nothing, the muting is after the page: check the speaker icon on this browser tab (mute site), then the Mac's output device and volume in Control Center.");
    lines.push("لو الأرقام دي فوق ومفيش صوت: التاب مكتوم أو صوت الماك رايح على جهاز تاني. بص على أيقونة السماعة في التاب، وبعدين على Control Center.");
  }
  showOverlay("Sound", lines, [
    {
      label: "Test sound",
      primary: true,
      onClick: async () => {
        const result = await state.audio.test();
        toast(result.ok
          ? "Sound out: peak " + result.peak.toFixed(2)
          : "No signal from the audio graph", 4000);
        soundOverlay();
      },
    },
    { label: "Close", onClick: hideOverlay },
  ]);
}

// ---------------------------------------------------------------- setup
function init() {
  state.mapper = new CoordMapper(state.settings.yTop, state.settings.yBottom);
  state.detector = new HitDetector(state.pads, {
    minVelocity: C.minVelocity(state.settings.sensitivity),
    cooldown: state.settings.cooldown,
  });
  state.handFilter = new HandFilter(state.mapper, state.settings.mirrored);
  state.renderer = new Renderer(ui.canvas);
  state.renderer.resize();
  state.audio.setVolume(state.settings.volume);

  for (const name of Object.keys(PATTERNS)) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    ui.patternSel.appendChild(opt);
  }

  ui.vol.value = String(Math.round(state.settings.volume * 100));
  ui.sens.value = String(Math.round(state.settings.sensitivity * 100));
  ui.lmBtn.classList.toggle("on", state.settings.showLandmarks);
  ui.mirrorBtn.classList.toggle("on", state.settings.mirrored);
  syncModeUi();

  window.addEventListener("resize", () => state.renderer.resize());
  if (window.ResizeObserver) {
    new ResizeObserver(() => state.renderer.resize()).observe(ui.canvas.parentElement);
  }
  document.addEventListener("fullscreenchange", () => state.renderer.resize());
  window.addEventListener("keydown", onKeyDown);
  // A browser only lets a page start audio inside a real gesture, and it may
  // leave the context suspended at any point after that. So every gesture is
  // a chance to get it running again, for as long as the page lives.
  const unblock = () => { state.audio.unlock(); };
  for (const type of ["pointerdown", "keydown", "touchstart", "click"]) {
    window.addEventListener(type, unblock, { passive: true });
  }
  state.audio.on(renderSoundChip);
  renderSoundChip(state.audio.snapshot());
  ui.canvas.addEventListener("pointerdown", onPointerDown);

  ui.modeSeg.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-mode]");
    if (!btn) return;
    setMode(btn.dataset.mode);
  });
  ui.patternSel.addEventListener("change", () => {
    state.settings.bpm = state.settings.bpm;
    startPractice();
  });
  ui.startBtn.addEventListener("click", () => startPractice());
  ui.calBtn.addEventListener("click", () => startCalibration());
  ui.lmBtn.addEventListener("click", () => {
    state.settings.showLandmarks = !state.settings.showLandmarks;
    ui.lmBtn.classList.toggle("on", state.settings.showLandmarks);
    saveSoon();
  });
  ui.mirrorBtn.addEventListener("click", () => {
    state.settings.mirrored = !state.settings.mirrored;
    state.handFilter.mirrored = state.settings.mirrored;
    ui.mirrorBtn.classList.toggle("on", state.settings.mirrored);
    saveSoon();
  });
  ui.fsBtn.addEventListener("click", toggleFullscreen);
  ui.helpBtn.addEventListener("click", helpOverlay);
  if (ui.soundBtn) ui.soundBtn.addEventListener("click", soundOverlay);
  if (ui.recBtn) ui.recBtn.addEventListener("click", toggleRecording);
  ui.vol.addEventListener("input", () => {
    state.settings.volume = Number(ui.vol.value) / 100;
    state.audio.setVolume(state.settings.volume);
    saveSoon();
  });
  ui.sens.addEventListener("input", () => {
    state.settings.sensitivity = Number(ui.sens.value) / 100;
    state.detector.configure({ minVelocity: C.minVelocity(state.settings.sensitivity) });
    saveSoon();
  });

  state.t0 = performance.now();
  state.lastFrame = 0;

  if (FORCE_SIM) {
    state.sim = new SimulatedHands(state.pads);
    state.backend = "simulated hands";
    begin();
    return;
  }
  if (FORCE_DEMO) {
    state.backend = "demo mode";
    begin();
    return;
  }

  showOverlay("AirDrums AI", [
    "Play drums in the air with your webcam. The page needs camera access to track your hands.",
    "Nothing is uploaded: the camera stays on this device and the model runs in the page.",
    "ستحتاج السماح بالكاميرا أول مرة.",
  ], [
    { label: "Start camera", primary: true, onClick: () => begin() },
    { label: "How it works", onClick: helpOverlay },
  ]);
  setStatus("camera: idle");
  requestAnimationFrame(loop);
}

function syncModeUi() {
  for (const btn of ui.modeSeg.querySelectorAll("button[data-mode]")) {
    btn.classList.toggle("on", btn.dataset.mode === state.mode);
  }
  const practice = state.mode === "practice";
  ui.patternSel.classList.toggle("hidden", !practice);
  ui.startBtn.classList.toggle("hidden", !practice);
}

function setMode(mode) {
  state.mode = mode;
  syncModeUi();
  if (mode === "practice") startPractice();
  else state.practice = null;
  toast(mode === "practice" ? "Practice mode" : "Free play");
}

function toggleFullscreen() {
  const root = document.documentElement;
  if (!document.fullscreenElement) {
    if (root.requestFullscreen) root.requestFullscreen().catch(() => toast("Fullscreen is blocked here"));
    else toast("This browser has no fullscreen for the page");
  } else if (document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}

function onKeyDown(event) {
  const now = nowSeconds();
  const key = event.key;
  if (key >= "1" && key <= "7") {
    const pad = state.pads.find((p) => String(p.key) === key);
    if (pad) playHit(pad, 0.85, "key", pad.rect.cx, pad.rect.cy, now);
    return;
  }
  if (key === "Tab") {
    event.preventDefault();
    setMode(state.mode === "practice" ? "free" : "practice");
  } else if (key === " ") {
    event.preventDefault();
    if (state.mode === "practice") startPractice();
  } else if (key === "l" || key === "L") {
    ui.lmBtn.click();
  } else if (key === "m" || key === "M") {
    ui.mirrorBtn.click();
  } else if (key === "f" || key === "F") {
    toggleFullscreen();
  } else if (key === "c" || key === "C") {
    startCalibration();
  } else if (key === "?" || key === "/") {
    helpOverlay();
  } else if (key === "s" || key === "S") {
    soundOverlay();
  } else if (key === "r" || key === "R") {
    toggleRecording();
  } else if (key === "Escape") {
    if (!ui.overlay.classList.contains("hidden")) hideOverlay();
  }
}

function onPointerDown(event) {
  if (!ui.overlay.classList.contains("hidden")) return;
  const rect = ui.canvas.getBoundingClientRect();
  const px = event.clientX - rect.left;
  const py = event.clientY - rect.top;
  const vr = currentVideoRect();
  const nx = (px - vr.x) / vr.w;
  const ny = (py - vr.y) / vr.h;
  for (const pad of state.pads) {
    if (pad.contains(nx, ny)) {
      playHit(pad, 0.8, "pointer", pad.rect.cx, pad.rect.cy, nowSeconds());
      break;
    }
  }
}

// ---------------------------------------------------------------- start up
async function begin() {
  if (state.started) return;
  state.started = true;
  hideOverlay();
  setStatus("preparing sound…");

  const audioOk = await state.audio.ensure();
  const running = await state.audio.unlock();
  renderSoundChip(state.audio.snapshot());
  setStatus(audioOk
    ? (running ? "sound ready" : "sound is paused — tap the sound button")
    : "no sound: " + state.audio.reason);
  if (!running) toast("Sound is off. Tap the sound button to turn it on.", 6000);

  if (!FORCE_SIM && !FORCE_DEMO) {
    setStatus("waiting for camera…");
    try {
      await openCamera();
    } catch (err) {
      state.cameraError = err;
      showCameraError(err);
      startLoop();
      return;
    }
  }

  startLoop();
  if (!FORCE_SIM && !FORCE_DEMO) await loadModel();
}

async function openCamera() {
  const media = navigator.mediaDevices;
  if (!media || !media.getUserMedia) {
    const err = new Error("This browser cannot open a camera here");
    err.kind = isSecurePage() ? "unsupported" : "insecure";
    throw err;
  }
  let stream;
  try {
    stream = await media.getUserMedia({
      video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch (err) {
    if (err && (err.name === "OverconstrainedError" || err.name === "ConstraintNotSatisfiedError")) {
      stream = await media.getUserMedia({ video: true, audio: false });
    } else {
      throw err;
    }
  }
  ui.video.srcObject = stream;
  ui.video.muted = true;
  ui.video.playsInline = true;
  await ui.video.play().catch(() => {});
  await waitForVideo();
  const w = ui.video.videoWidth;
  const h = ui.video.videoHeight;
  setStatus("camera: " + w + "x" + h + " · loading hand model…");
}

function waitForVideo(timeout = 6000) {
  return new Promise((resolve) => {
    const started = performance.now();
    const tick = () => {
      if (ui.video.readyState >= 2 && ui.video.videoWidth) return resolve(true);
      if (performance.now() - started > timeout) return resolve(false);
      setTimeout(tick, 60);
    };
    tick();
  });
}

function isSecurePage() {
  return location.protocol === "https:" ||
    location.hostname === "localhost" || location.hostname === "127.0.0.1";
}

function showCameraError(err) {
  const name = (err && err.name) || "";
  const kind = (err && err.kind) || "";
  let title = "Camera unavailable";
  let lines = [];
  if (kind === "insecure") {
    title = "Open this page over https";
    lines = [
      "Browsers only give a page the camera on a secure address. This one is not.",
      "افتح اللينك من https أو من localhost.",
    ];
  } else if (name === "NotAllowedError" || name === "SecurityError") {
    title = "Camera permission is blocked";
    lines = [
      "Allow the camera for this site, then press Retry.",
      "Tap the camera or lock icon in the address bar, set Camera to Allow, and reload.",
      "اسمح بالكاميرا من أيقونة القفل في المتصفح، وبعدين اضغط Retry.",
    ];
  } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    title = "No camera found";
    lines = [
      "This device has no camera the browser can see. Plug one in, or open the page on your Mac or phone.",
      "مفيش كاميرا متاحة على الجهاز ده.",
    ];
  } else if (name === "NotReadableError" || name === "TrackStartError") {
    title = "The camera is busy";
    lines = [
      "Another app or tab is using the camera. Close it, then press Retry.",
      "الكاميرا مشغولة في تطبيق أو تاب تاني. اقفله واضغط Retry.",
    ];
  } else {
    lines = [
      (err && err.message) || "The camera could not be opened.",
      "You can still play with the keyboard (1-7) or by clicking the pads.",
    ];
  }
  lines.push("You can still play with the keyboard (1-7) or by tapping the pads.");
  showOverlay(title, lines, [
    { label: "Retry", primary: true, onClick: () => { hideOverlay(); retryCamera(); } },
    { label: "Play without camera", onClick: () => { hideOverlay(); setStatus("camera off · pads clickable"); } },
  ]);
  const friendly = {
    NotAllowedError: "permission blocked",
    SecurityError: "permission blocked",
    NotFoundError: "no camera",
    DevicesNotFoundError: "no camera",
    NotReadableError: "camera busy",
    TrackStartError: "camera busy",
  }[name];
  setStatus("camera: " + (friendly || kind || name || "unavailable"));
}

async function retryCamera() {
  state.cameraError = null;
  try {
    await openCamera();
    await loadModel();
  } catch (err) {
    state.cameraError = err;
    showCameraError(err);
  }
}

async function loadModel() {
  if (state.landmarker) return;
  setStatus("loading hand model…");
  state.backend = "loading model";
  try {
    const vision = await import("../vendor/tasks-vision/vision_bundle.mjs");
    const fileset = await vision.FilesetResolver.forVisionTasks("./vendor/tasks-vision/wasm");
    const options = {
      baseOptions: {
        modelAssetPath: "./models/hand_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };
    try {
      state.landmarker = await vision.HandLandmarker.createFromOptions(fileset, options);
      state.backend = "mediapipe tasks · gpu";
    } catch (gpuErr) {
      options.baseOptions.delegate = "CPU";
      state.landmarker = await vision.HandLandmarker.createFromOptions(fileset, options);
      state.backend = "mediapipe tasks · cpu";
    }
    setStatus("camera: " + ui.video.videoWidth + "x" + ui.video.videoHeight + " · " + state.backend);
  } catch (err) {
    state.backend = "tracking unavailable";
    setStatus("tracking unavailable · pads still work");
    toast("Hand tracking did not load. You can still tap the pads or press 1-7.", 5000);
    console.error("AirDrums model error", err);
  }
}

// ---------------------------------------------------------------- loop
function startLoop() {
  if (state.running) return;
  state.running = true;
  state.t0 = performance.now();
  state.lastFrame = 0;
  requestAnimationFrame(loop);
}

function currentVideoRect() {
  const vw = ui.video && ui.video.videoWidth ? ui.video.videoWidth : 0;
  const vh = ui.video && ui.video.videoHeight ? ui.video.videoHeight : 0;
  return state.renderer.videoRect(vw, vh);
}

function loop() {
  requestAnimationFrame(loop);
  const now = nowSeconds();
  const dt = now - state.lastFrame;
  state.lastFrame = now;
  if (dt > 0.0005) {
    const instant = 1 / dt;
    state.fps = state.fps <= 0 ? instant : 0.9 * state.fps + 0.1 * instant;
  }

  let hands = null;
  if (state.sim) {
    hands = state.sim.update(now);
  } else if (state.landmarker && ui.video.readyState >= 2 && ui.video.videoWidth) {
    if (ui.video.currentTime !== state.lastVideoTime) {
      state.lastVideoTime = ui.video.currentTime;
      try {
        hands = detect(now);
        state.detectErrors = 0;
      } catch (err) {
        state.detectErrors += 1;
        if (state.detectErrors === 3) {
          state.backend = "tracking error";
          setStatus("tracking error · pads still work");
          console.error("AirDrums detection error", err);
        }
      }
    }
  }

  if (hands) {
    state.hands = hands;
    if (hands.size) state.handsSeen += 1;
    processHands(hands, now);
  }

  updatePractice(now);
  state.effects.update(now);
  render(now);
}

function detect(now) {
  const results = state.landmarker.detectForVideo(ui.video, performance.now());
  const raw = [];
  if (results && results.landmarks) {
    for (let i = 0; i < results.landmarks.length; i += 1) {
      const pts = results.landmarks[i];
      const label = results.handednesses && results.handednesses[i] &&
        results.handednesses[i][0] ? results.handednesses[i][0].categoryName : "";
      const score = results.handednesses && results.handednesses[i] &&
        results.handednesses[i][0] ? results.handednesses[i][0].score : 0;
      raw.push({ label, points: pts.map((p) => [p.x, p.y, p.z]), score });
    }
  }
  return state.handFilter.update(raw, now);
}

function processHands(hands, now) {
  if (state.calibration) {
    const stage = state.calibration.update(hands, now);
    if (stage === "done") {
      const result = state.calibration.result;
      if (result && result.ok) {
        state.settings.yTop = result.yTop;
        state.settings.yBottom = result.yBottom;
        state.mapper.yTop = result.yTop;
        state.mapper.yBottom = result.yBottom;
        saveSoon();
        toast("Calibrated: " + Math.round(result.yTop * 100) + "% to " + Math.round(result.yBottom * 100) + "%");
      } else {
        toast("Calibration skipped: " + ((result && result.reason) || "no hands seen"), 3500);
      }
      state.calibration = null;
    }
  }

  const events = state.detector.update(hands, now);
  for (const ev of events) {
    const pad = state.pads.find((p) => p.id === ev.padId);
    if (!pad) continue;
    playHit(pad, ev.intensity, ev.handId, ev.x, ev.y, now);
  }
}

function playHit(pad, intensity, handId, x, y, now) {
  pad.lastHit = now;
  pad.hitCount += 1;
  state.hitCount += 1;
  state.audio.play(pad.id, intensity);
  state.effects.addHit(pad.id, x, y, intensity, now, pad.color);
  if (state.mode === "practice" && state.practice && !state.practice.finished) {
    const judgment = state.practice.registerHit(pad.id, now);
    if (judgment) {
      state.lastJudgment = judgment;
      state.judgmentUntil = now + 0.6;
    }
  }
}

function updatePractice(now) {
  if (state.mode === "practice" && state.practice) {
    state.practice.update(now);
    if (state.practice.finished && !state.finishedAnnounced) {
      state.finishedAnnounced = true;
      const stats = state.practice.stats();
      toast(stats.grade + "  " + (stats.accuracy * 100).toFixed(0) + "%  ·  press Start to retry", 6000);
    }
  }
  if (state.lastJudgment && now > state.judgmentUntil) state.lastJudgment = "";
}

function startPractice() {
  const name = ui.patternSel.value || Object.keys(PATTERNS)[0];
  state.mode = "practice";
  syncModeUi();
  state.practice = new PracticeSession(name, state.settings.bpm, nowSeconds(), 2.0);
  state.lastJudgment = "";
  state.finishedAnnounced = false;
}

function startCalibration() {
  state.calibration = new CalibrationFlow(nowSeconds());
  toast("Calibration: hold both hands HIGH in the frame", 4000);
}

// ---------------------------------------------------------------- recording
// The picture comes from the canvas and the sound from the drum engine's own
// output, so the file carries exactly what he hears. No system audio capture,
// which macOS Big Sur does not offer anyway.
function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + (s < 10 ? "0" + s : String(s));
}

function renderRecordButton(seconds) {
  if (!ui.recBtn) return;
  if (seconds === null) {
    ui.recBtn.textContent = "Record";
    ui.recBtn.classList.remove("rec");
    ui.recBtn.title = "Record the page with the drum sound";
  } else {
    ui.recBtn.textContent = "Stop ● " + formatClock(seconds);
    ui.recBtn.classList.add("rec");
    ui.recBtn.title = "Stop and save the recording";
  }
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function recordingName(mimeType) {
  const now = new Date();
  const pad = (n) => (n < 10 ? "0" + n : String(n));
  const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
    "-" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
  const ext = mimeType.indexOf("mp4") >= 0 ? "mp4" : "webm";
  return "airdrums-" + stamp + "." + ext;
}

async function startRecording() {
  if (state.recorder && state.recorder.active) return false;
  if (!recordingSupported()) {
    toast("This browser cannot record the page. Chrome or Edge can.", 6000);
    return false;
  }
  await state.audio.unlock();
  const audioStream = state.audio.recordStream();
  if (!state.audio.ready || !audioStream) {
    toast("Sound is off, so the recording would be silent. Tap the sound button first.", 7000);
  }
  const recorder = new Recorder(ui.canvas, audioStream, {
    fps: 30,
    onTick: (seconds) => {
      state.recording = seconds;
      renderRecordButton(seconds);
    },
    onError: (message) => {
      state.recorder = null;
      state.recording = 0;
      renderRecordButton(null);
      toast("Recording stopped: " + message, 6000);
    },
    onStop: ({ blob, mimeType, seconds, bytes }) => {
      state.recorder = null;
      state.recording = 0;
      renderRecordButton(null);
      if (!blob || !bytes) {
        toast("Nothing was recorded", 5000);
        return;
      }
      const name = recordingName(mimeType);
      downloadBlob(blob, name);
      const mb = (bytes / (1024 * 1024)).toFixed(1);
      toast("Saved " + name + " · " + formatClock(seconds) + " · " + mb + " MB", 7000);
    },
  });
  if (!recorder.start()) {
    state.recorder = null;
    renderRecordButton(null);
    return false;
  }
  state.recorder = recorder;
  toast("Recording. Press R or Stop when you are done.", 4000);
  return true;
}

function stopRecording() {
  if (!state.recorder || !state.recorder.active) return false;
  state.recorder.stop();
  return true;
}

function toggleRecording() {
  if (state.recorder && state.recorder.active) stopRecording();
  else startRecording();
}

// ---------------------------------------------------------------- render
function render(now) {
  const vr = currentVideoRect();
  state.renderer.draw({
    now,
    fps: state.fps,
    backend: state.backend,
    video: ui.video,
    videoRect: vr,
    pads: state.pads,
    hands: state.hands,
    effects: state.effects,
    settings: state.settings,
    mode: state.mode,
    practice: state.mode === "practice" ? state.practice : null,
    countIn: state.practice ? state.practice.countIn(now) : 0,
    lastJudgment: state.lastJudgment,
    recording: state.recorder && state.recorder.active ? state.recorder.seconds() : 0,
    hits: state.hitCount,
    calibration: state.calibration
      ? { instruction: state.calibration.instruction, progress: state.calibration.progress }
      : null,
  });
}

// expose a small surface for automated checks
window.__airdrums = { state, ui, startPractice, setMode, playHit, soundOverlay, startRecording, stopRecording };

init();
