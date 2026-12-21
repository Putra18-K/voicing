// AudioWorkletProcessor that downsamples microphone input to 16kHz Int16 PCM
// with a 2-tap box low-pass filter and cross-block sample continuity to avoid clicks.
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetSampleRate = 16000;
    this.chunkSamples = 1600; // 100ms @ 16kHz
    this.resampleBuffer = [];
    this.ratio = sampleRate / this.targetSampleRate;
    this.sourceIndex = 0;
    this.prevSample = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const raw = input[0];
    const len = raw.length;
    // Cheap 2-tap box-average low-pass filter before downsampling to curb aliasing
    const filtered = new Float32Array(len);
    let prev = this.prevSample;
    for (let i = 0; i < len; i++) {
      const cur = raw[i];
      filtered[i] = 0.5 * (prev + cur);
      prev = cur;
    }

    // Carry last raw sample across 128-frame render quanta to prevent boundary clicks
    const lastPrev = this.prevSample;
    this.prevSample = raw[len - 1];

    while (this.sourceIndex < len) {
      const idx = Math.floor(this.sourceIndex);
      const frac = this.sourceIndex - idx;
      const s0 = idx >= 0 ? filtered[idx] : lastPrev;
      const s1 = idx + 1 < len ? filtered[idx + 1] : filtered[len - 1];
      const sample = s0 + (s1 - s0) * frac;
      this.resampleBuffer.push(sample);
      this.sourceIndex += this.ratio;
    }
    this.sourceIndex -= len;

    while (this.resampleBuffer.length >= this.chunkSamples) {
      const slice = this.resampleBuffer.splice(0, this.chunkSamples);
      const pcm = new Int16Array(slice.length);
      let sumSq = 0;
      for (let i = 0; i < slice.length; i++) {
        const clamped = Math.max(-1, Math.min(1, slice[i]));
        sumSq += clamped * clamped;
        pcm[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      }
      const rms = Math.min(1, Math.sqrt(sumSq / slice.length) * 3.2);
      this.port.postMessage({ pcm16: pcm.buffer, rms }, [pcm.buffer]);
    }

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
