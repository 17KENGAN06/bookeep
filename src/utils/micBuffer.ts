/**
 * Keeps the last minute of microphone sound in memory, so a voice-call turn can be cut out
 * afterwards (from just before the learner started talking until now) and sent as a small WAV.
 * The browser's own speech recognition tends to "fix" grammar; the clip lets the server hear the
 * learner word for word, mistakes included.
 */
const KEEP_MS = 60_000;
const OUT_RATE = 16_000;
/** Longest clip sent for one turn. */
const MAX_CLIP_MS = 30_000;

type Chunk = { start: number; data: Float32Array };

export class MicBuffer {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Chunk[] = [];
  private rate = 48_000;
  /** Bumped by stop(), so a start() still waiting for the mic gives it back instead of running on. */
  private generation = 0;

  /** Starts listening. Resolves false when the browser refuses (the call still works without it). */
  async start(): Promise<boolean> {
    if (this.context) return true;
    const generation = ++this.generation;
    try {
      const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) return false;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      if (generation !== this.generation || this.context) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      this.stream = stream;
      const context = new AudioCtx();
      if (context.state === 'suspended') await context.resume().catch(() => undefined);
      this.context = context;
      this.rate = context.sampleRate;
      const source = context.createMediaStreamSource(this.stream);
      // ScriptProcessor is old but works in every browser, including Safari, without a worklet file.
      const processor = context.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const now = performance.now();
        this.chunks.push({ start: now - (input.length / this.rate) * 1000, data: new Float32Array(input) });
        const cutoff = now - KEEP_MS;
        while (this.chunks.length && this.chunks[0].start < cutoff) this.chunks.shift();
      };
      const mute = context.createGain();
      mute.gain.value = 0;
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      this.processor = processor;
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  get running() {
    return this.context !== null && this.context.state === 'running';
  }

  stop() {
    this.generation += 1;
    this.processor?.disconnect();
    this.processor = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.chunks = [];
  }

  /** The sound between two performance.now() times as base64 WAV (16 kHz mono), or null. */
  clip(from: number, to = performance.now()): string | null {
    if (!this.running) return null;
    const start = Math.max(from, to - MAX_CLIP_MS);
    const parts = this.chunks.filter((chunk) => chunk.start + (chunk.data.length / this.rate) * 1000 > start && chunk.start < to);
    if (!parts.length) return null;

    // Join, trimming the first chunk to the start time.
    const skip = Math.max(0, Math.floor(((start - parts[0].start) / 1000) * this.rate));
    const total = parts.reduce((sum, chunk) => sum + chunk.data.length, 0) - skip;
    if (total < this.rate * 0.4) return null;
    const joined = new Float32Array(total);
    let offset = 0;
    parts.forEach((chunk, index) => {
      const data = index === 0 ? chunk.data.subarray(skip) : chunk.data;
      joined.set(data, offset);
      offset += data.length;
    });

    // Down to 16 kHz by averaging: plenty for speech, and a 10 s turn is about 320 kB.
    const ratio = this.rate / OUT_RATE;
    const length = Math.floor(joined.length / ratio);
    const pcm = new Int16Array(length);
    for (let index = 0; index < length; index += 1) {
      const from = Math.floor(index * ratio);
      const until = Math.min(joined.length, Math.floor((index + 1) * ratio));
      let sum = 0;
      for (let k = from; k < until; k += 1) sum += joined[k];
      const value = sum / Math.max(1, until - from);
      pcm[index] = Math.max(-1, Math.min(1, value)) * 0x7fff;
    }
    return toBase64(wav(pcm, OUT_RATE));
  }
}

function wav(pcm: Int16Array, rate: number) {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const text = (at: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(at + index, value.charCodeAt(index));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  new Int16Array(buffer, 44).set(pcm);
  return new Uint8Array(buffer);
}

function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}
