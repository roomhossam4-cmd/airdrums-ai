// In page recording: the canvas picture and the drum sound that is actually
// playing, muxed into one file by the browser's own MediaRecorder. Nothing to
// install and nothing to configure on the machine.

// VP8 first on purpose: it is the cheapest webm codec to encode in software,
// which matters on an old laptop. VP9 and mp4 are only fallbacks.
const MIME_CANDIDATES = [
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9,opus",
  "video/webm",
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4",
];

export function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const type of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch (err) { /* keep looking */ }
  }
  return "";
}

export function recordingSupported() {
  return typeof MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function";
}

export class Recorder {
  constructor(canvas, audioStream, opts = {}) {
    this.canvas = canvas;
    this.audioStream = audioStream || null;
    this.fps = opts.fps || 30;
    this.videoBitsPerSecond = opts.videoBitsPerSecond || 2000000;
    this.audioBitsPerSecond = opts.audioBitsPerSecond || 128000;
    this.onTick = opts.onTick || (() => {});
    this.onStop = opts.onStop || (() => {});
    this.onError = opts.onError || (() => {});
    this.recorder = null;
    this.stream = null;
    this.chunks = [];
    this.startedAt = 0;
    this.timer = null;
    this.mimeType = "";
    this.bytes = 0;
  }

  get active() {
    return !!this.recorder && this.recorder.state !== "inactive";
  }

  seconds() {
    return this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  start() {
    if (this.active) return false;
    if (!recordingSupported()) {
      this.onError("This browser cannot record the page");
      return false;
    }
    const mimeType = pickMimeType();
    if (!mimeType) {
      this.onError("This browser has no video recorder");
      return false;
    }
    try {
      this.stream = this.canvas.captureStream(this.fps);
      if (this.audioStream) {
        for (const track of this.audioStream.getAudioTracks()) this.stream.addTrack(track);
      }
      this.recorder = new MediaRecorder(this.stream, {
        mimeType,
        videoBitsPerSecond: this.videoBitsPerSecond,
        audioBitsPerSecond: this.audioBitsPerSecond,
      });
    } catch (err) {
      this.onError(String((err && err.message) || err));
      this.cleanupStream();
      return false;
    }
    this.mimeType = this.recorder.mimeType || mimeType;
    this.chunks = [];
    this.bytes = 0;
    this.recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) {
        this.chunks.push(event.data);
        this.bytes += event.data.size;
      }
    };
    this.recorder.onerror = (event) => {
      this.onError(String((event && event.error && event.error.name) || "recording failed"));
    };
    this.recorder.onstop = () => {
      const seconds = this.seconds();
      const type = (this.mimeType || mimeType).split(";")[0];
      const blob = new Blob(this.chunks, { type });
      const hadAudio = !!(this.audioStream && this.audioStream.getAudioTracks().length);
      this.chunks = [];
      this.recorder = null;
      this.cleanupStream();
      this.onStop({ blob, mimeType: type, seconds, bytes: blob.size, hadAudio });
    };
    try {
      this.recorder.start(1000);
    } catch (err) {
      this.onError(String((err && err.message) || err));
      this.recorder = null;
      this.cleanupStream();
      return false;
    }
    this.startedAt = performance.now();
    this.timer = setInterval(() => this.onTick(this.seconds()), 250);
    this.onTick(0);
    return true;
  }

  stop() {
    if (!this.recorder) return false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.recorder.state !== "inactive") {
      try { this.recorder.stop(); } catch (err) { /* already stopping */ }
    }
    return true;
  }

  // Stop only the canvas capture. The audio track belongs to the drum engine
  // and must survive, so it can be recorded again.
  cleanupStream() {
    if (!this.stream) return;
    for (const track of this.stream.getVideoTracks()) {
      try { track.stop(); } catch (err) { /* ignore */ }
    }
    this.stream = null;
  }
}
