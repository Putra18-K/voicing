import { api } from './api';
import type { ConversationTurnResponse, Language } from './types';

// Minimal TypeScript surface for browser SpeechRecognition (Webkit/Standard)
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/** Remove spurious spaces Gemini / SpeechRecognition sometimes emit between CJK characters. */
export function cleanTranscriptText(text: string, language: Language): string {
  if (language !== 'ja') return text;
  return text.replace(
    /([\u3000-\u9fff\uff00-\uffef])\s+(?=[\u3000-\u9fff\uff00-\uffef])/g,
    '$1'
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function downsampleToInt16(input: Float32Array, fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }
  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] || 0;
    const s1 = idx + 1 < input.length ? input[idx + 1] : s0;
    const s = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

function computeRmsFromAnalyser(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buf);
  let sumSq = 0;
  for (let i = 0; i < buf.length; i++) {
    const norm = (buf[i] - 128) / 128;
    sumSq += norm * norm;
  }
  return Math.min(1, Math.sqrt(sumSq / buf.length) * 3.4);
}

// =====================================================================
// Reusable TTS Playback Helper (Edge-TTS with speechSynthesis fallback)
// =====================================================================
let activeTtsAudio: HTMLAudioElement | null = null;
let activeTtsUrl: string | null = null;
let ttsGeneration = 0;

export function stopTts(): void {
  ttsGeneration += 1;
  if (activeTtsAudio) {
    activeTtsAudio.pause();
    activeTtsAudio.onended = null;
    activeTtsAudio.onerror = null;
    activeTtsAudio = null;
  }
  if (activeTtsUrl) {
    URL.revokeObjectURL(activeTtsUrl);
    activeTtsUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export async function playTts(
  text: string,
  language: Language,
  voice?: string,
  rate?: string
): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  stopTts();
  const gen = ttsGeneration;

  try {
    const blob = await api.fetchTtsBlob(clean, language, voice, rate);
    if (gen !== ttsGeneration) return;
    const url = URL.createObjectURL(blob);
    activeTtsUrl = url;
    const audio = new Audio(url);
    activeTtsAudio = audio;
    await new Promise<void>((resolve) => {
      audio.onended = () => {
        if (gen === ttsGeneration) stopTts();
        resolve();
      };
      audio.onerror = () => {
        if (gen === ttsGeneration) stopTts();
        resolve();
      };
      audio.play().catch(() => {
        if (gen === ttsGeneration) stopTts();
        resolve();
      });
    });
  } catch {
    if (gen !== ttsGeneration) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      await new Promise<void>((resolve) => {
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = language === 'ja' ? 'ja-JP' : 'en-US';
        utter.rate = rate === '-15%' ? 0.85 : rate === '+15%' ? 1.15 : 1.0;
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      });
    }
  }
}

// =====================================================================
// Speech Recorder Helper (MediaRecorder + AnalyserNode + SpeechRecognition hint)
// =====================================================================
export interface RecordedSpeech {
  blob: Blob;
  audioUrl: string;
  durationSec: number;
  transcriptHint: string;
}

export interface SpeechRecorderCallbacks {
  onRms?: (rms: number) => void;
  onTranscript?: (text: string) => void;
  onError?: (message: string) => void;
}

export function createSpeechRecorder(
  language: Language,
  callbacks: SpeechRecorderCallbacks = {}
) {
  let mediaStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  let chunks: BlobPart[] = [];
  let recognition: SpeechRecognitionLike | null = null;
  let finalTranscript = '';
  let interimTranscript = '';
  let startTime = 0;
  let stopped = false;

  const stopResources = () => {
    cancelAnimationFrame(rafId);
    if (recognition) {
      try {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.stop();
      } catch {
        // ignore
      }
      recognition = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => undefined);
      audioCtx = null;
    }
  };

  return {
    async start(): Promise<void> {
      stopTts();
      stopped = false;
      chunks = [];
      finalTranscript = '';
      interimTranscript = '';
      startTime = Date.now();

      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Microphone permission denied.';
        callbacks.onError?.(msg);
        throw err;
      }

      try {
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(mediaStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const buf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        const tick = () => {
          if (stopped) return;
          callbacks.onRms?.(computeRmsFromAnalyser(analyser, buf));
          rafId = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // non-fatal
      }

      const Ctor = getSpeechRecognitionCtor();
      if (Ctor) {
        try {
          recognition = new Ctor();
          recognition.lang = language === 'ja' ? 'ja-JP' : 'en-US';
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.maxAlternatives = 1;
          recognition.onresult = (ev) => {
            let interim = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              const res = ev.results[i];
              const text = res[0]?.transcript || '';
              if (res.isFinal) {
                const sep = language === 'ja' ? '' : ' ';
                finalTranscript += (finalTranscript ? sep : '') + text.trim();
              } else {
                interim += text;
              }
            }
            interimTranscript = interim.trim();
            const sep = language === 'ja' ? '' : ' ';
            const combined = cleanTranscriptText(
              [finalTranscript, interimTranscript].filter(Boolean).join(sep).trim(),
              language
            );
            callbacks.onTranscript?.(combined);
          };
          recognition.onerror = () => {
            // SpeechRecognition can transiently fail without hurting MediaRecorder
          };
          recognition.onend = () => {
            if (!stopped && recognition) {
              try {
                recognition.start();
              } catch {
                // ignore
              }
            }
          };
          recognition.start();
        } catch {
          recognition = null;
        }
      }

      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
      );
      recorder = preferredMime
        ? new MediaRecorder(mediaStream, { mimeType: preferredMime })
        : new MediaRecorder(mediaStream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.start(200);
    },

    async stop(): Promise<RecordedSpeech> {
      stopped = true;
      const durationSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
      const mimeType = recorder?.mimeType || 'audio/webm';

      if (recorder && recorder.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          recorder!.onstop = () => resolve();
          try {
            recorder!.stop();
          } catch {
            resolve();
          }
        });
      }

      const sep = language === 'ja' ? '' : ' ';
      const transcriptHint = cleanTranscriptText(
        [finalTranscript, interimTranscript].filter(Boolean).join(sep).trim(),
        language
      );
      stopResources();
      callbacks.onRms?.(0);

      const blob = new Blob(chunks, { type: mimeType });
      const audioUrl = URL.createObjectURL(blob);
      return { blob, audioUrl, durationSec, transcriptHint };
    },

    cancel(): void {
      stopped = true;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      stopResources();
      callbacks.onRms?.(0);
    },
  };
}

// =====================================================================
// Shared Voice Call Types
// =====================================================================
export type VoiceCallStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export interface VoiceClientCallbacks {
  onStatus: (status: VoiceCallStatus) => void;
  onUserRms: (rms: number) => void;
  onAiRms: (rms: number) => void;
  onInputTranscript: (text: string, isFinal?: boolean, isCumulative?: boolean) => void;
  onOutputTranscript: (text: string, isFinal?: boolean) => void;
  onTurnComplete: () => void;
  onInterrupted: () => void;
  onError: (message: string) => void;
  onHint?: (hint: string, translation: string) => void;
  onCoachFeedback?: (turn: ConversationTurnResponse) => void;
}

export interface LiveVoiceConfig {
  language: Language;
  coach: string;
  scenario: string;
  pace: 'slow' | 'natural' | 'fast';
  coachingMode: 'natural' | 'gentle';
}

// =====================================================================
// LiveVoiceClient — Gemini Live Full-Duplex Audio Proxy (/ws/live)
// =====================================================================
export class LiveVoiceClient {
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private playCtx: AudioContext | null = null;
  private playAnalyser: AnalyserNode | null = null;
  private playAnalyserBuf: Uint8Array<ArrayBuffer> | null = null;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private nextPlayTime = 0;
  private aiRafId = 0;
  private muted = false;
  private disconnected = false;
  private assistantStreaming = false;
  private dropAudioUntilTurnComplete = false;
  private callbacks: VoiceClientCallbacks;
  private language: Language = 'en';

  constructor(callbacks: VoiceClientCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(config: LiveVoiceConfig): Promise<void> {
    this.language = config.language;
    this.disconnected = false;
    this.dropAudioUntilTurnComplete = false;
    this.callbacks.onStatus('connecting');

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Microphone access is required for live calls.';
      this.callbacks.onError(msg);
      this.callbacks.onStatus('error');
      throw err;
    }

    this.playCtx = new AudioContext({ sampleRate: 24000 });
    this.playAnalyser = this.playCtx.createAnalyser();
    this.playAnalyser.fftSize = 256;
    this.playAnalyser.connect(this.playCtx.destination);
    this.playAnalyserBuf = new Uint8Array(new ArrayBuffer(this.playAnalyser.frequencyBinCount));
    this.nextPlayTime = this.playCtx.currentTime;
    this.startAiMeterLoop();

    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProto}//${window.location.host}/ws/live`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('Live voice proxy connection timed out.'));
        }
      }, 12000);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            language: config.language,
            coach: config.coach,
            scenario: config.scenario,
            pace: config.pace,
            coaching_mode: config.coachingMode,
          })
        );
      };

      ws.onmessage = async (event) => {
        if (this.disconnected) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const type = String(msg.type || '');

        if (type === 'ready') {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            resolve();
          }
          await this.startMicCapture();
          this.callbacks.onStatus('listening');
        } else if (type === 'audio') {
          if (this.dropAudioUntilTurnComplete) return;
          const b64 = String(msg.data || msg.pcm16 || msg.audio || '');
          if (b64) {
            if (!this.assistantStreaming) {
              this.assistantStreaming = true;
              this.callbacks.onStatus('speaking');
            }
            this.enqueuePcm24k(b64);
          }
        } else if (type === 'input_transcript') {
          const text = String(msg.text || '');
          if (text.trim()) {
            // Incremental delta from Gemini Live (isCumulative = false)
            this.callbacks.onInputTranscript(text, Boolean(msg.is_final), false);
          }
        } else if (type === 'output_transcript') {
          if (this.dropAudioUntilTurnComplete) return;
          const text = String(msg.text || '');
          if (text) {
            this.callbacks.onOutputTranscript(text, Boolean(msg.is_final));
          }
        } else if (type === 'hint') {
          const hint = String(msg.hint || '').trim();
          const translation = String(msg.translation || msg.tip || '').trim();
          if (hint) {
            this.callbacks.onHint?.(hint, translation);
          }
        } else if (type === 'interrupted') {
          this.clearPlaybackQueue();
          this.assistantStreaming = false;
          // Keep dropAudioUntilTurnComplete locked until turn_complete or sendTextNudge
          // so stale pre-cut packets can never replay.
          this.callbacks.onInterrupted();
          this.callbacks.onStatus('listening');
        } else if (type === 'turn_complete') {
          this.assistantStreaming = false;
          this.dropAudioUntilTurnComplete = false;
          this.callbacks.onTurnComplete();
          if (this.activeSources.size === 0) {
            this.callbacks.onStatus('listening');
          }
        } else if (type === 'error') {
          const fallbackErr =
            this.language === 'ja' ? 'ライブ音声エラーが発生しました。' : 'Live audio error.';
          const errMsg = String(msg.message || msg.error || fallbackErr);
          this.callbacks.onError(errMsg);
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            reject(new Error(errMsg));
          } else {
            this.callbacks.onStatus('error');
          }
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(
            new Error(
              this.language === 'ja'
                ? 'ライブ音声サーバーに接続できませんでした。'
                : 'Failed to connect to live voice server.'
            )
          );
        } else if (!this.disconnected) {
          this.callbacks.onError(
            this.language === 'ja'
              ? 'ライブ音声の接続が中断されました。'
              : 'Live voice connection interrupted.'
          );
          this.callbacks.onStatus('error');
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(
            new Error(
              this.language === 'ja'
                ? '準備完了前にライブ音声サーバーが終了しました。'
                : 'Live voice server closed before becoming ready.'
            )
          );
          return;
        }
        if (!this.disconnected) {
          this.clearPlaybackQueue();
          this.callbacks.onError(
            this.language === 'ja'
              ? 'ライブ音声の接続が予期せず切断されました。'
              : 'Live voice connection closed unexpectedly.'
          );
          this.callbacks.onStatus('error');
        }
      };
    });
  }

  private async startMicCapture(): Promise<void> {
    if (!this.micStream || this.disconnected) return;
    const ctx = new AudioContext();
    this.micCtx = ctx;
    const source = ctx.createMediaStreamSource(this.micStream);

    try {
      await ctx.audioWorklet.addModule('/audio-worklet-processor.js');
      const node = new AudioWorkletNode(ctx, 'pcm-capture-processor');
      this.workletNode = node;
      node.port.onmessage = (ev: MessageEvent<{ pcm16: ArrayBuffer; rms: number }>) => {
        if (this.disconnected) return;
        const { pcm16, rms } = ev.data;
        if (this.muted) {
          this.callbacks.onUserRms(0);
          return;
        }
        this.callbacks.onUserRms(rms);
        this.sendPcmChunk(pcm16);
      };
      source.connect(node);
      const silent = ctx.createGain();
      silent.gain.value = 0;
      node.connect(silent);
      silent.connect(ctx.destination);
    } catch {
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      this.scriptNode = processor;
      processor.onaudioprocess = (ev) => {
        if (this.disconnected) return;
        if (this.muted) {
          this.callbacks.onUserRms(0);
          return;
        }
        const channel = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < channel.length; i++) sumSq += channel[i] * channel[i];
        const rms = Math.min(1, Math.sqrt(sumSq / channel.length) * 3.2);
        this.callbacks.onUserRms(rms);
        const pcm = downsampleToInt16(channel, ctx.sampleRate, 16000);
        this.sendPcmChunk(pcm.buffer as ArrayBuffer);
      };
      const silent = ctx.createGain();
      silent.gain.value = 0;
      source.connect(processor);
      processor.connect(silent);
      silent.connect(ctx.destination);
    }
  }

  private sendPcmChunk(buffer: ArrayBuffer): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'audio',
        data: arrayBufferToBase64(buffer),
      })
    );
  }

  private enqueuePcm24k(base64: string): void {
    if (!this.playCtx || !this.playAnalyser) return;
    if (this.playCtx.state === 'suspended') {
      this.playCtx.resume().catch(() => undefined);
    }
    const int16 = base64ToInt16(base64);
    if (int16.length === 0) return;

    const buffer = this.playCtx.createBuffer(1, int16.length, 24000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < int16.length; i++) {
      channel[i] = int16[i] / 0x8000;
    }

    const source = this.playCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.playAnalyser);

    const now = this.playCtx.currentTime;
    // Generous 120ms jitter lead on stream start/underrun to prevent stuttering
    if (this.nextPlayTime < now + 0.02) {
      this.nextPlayTime = now + 0.12;
    }
    source.start(this.nextPlayTime);
    this.nextPlayTime += buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && !this.assistantStreaming && !this.disconnected) {
        this.callbacks.onStatus('listening');
      }
    };
  }

  private startAiMeterLoop(): void {
    const tick = () => {
      if (this.disconnected) return;
      if (this.playAnalyser && this.playAnalyserBuf && this.activeSources.size > 0) {
        this.callbacks.onAiRms(computeRmsFromAnalyser(this.playAnalyser, this.playAnalyserBuf));
      } else {
        this.callbacks.onAiRms(0);
      }
      this.aiRafId = requestAnimationFrame(tick);
    };
    tick();
  }

  clearPlaybackQueue(): void {
    this.activeSources.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // ignore
      }
    });
    this.activeSources.clear();
    if (this.playCtx) {
      this.nextPlayTime = this.playCtx.currentTime;
    }
    this.callbacks.onAiRms(0);
  }

  interrupt(): void {
    this.clearPlaybackQueue();
    this.assistantStreaming = false;
    // Drop any in-flight stale audio packets from the interrupted turn until turn_complete or sendTextNudge
    this.dropAudioUntilTurnComplete = true;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'interrupt' }));
    }
    this.callbacks.onInterrupted();
    this.callbacks.onStatus('listening');
  }

  sendTextNudge(text: string): void {
    const clean = text.trim();
    if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.clearPlaybackQueue();
    this.dropAudioUntilTurnComplete = false;
    this.ws.send(JSON.stringify({ type: 'text', text: clean }));
    this.callbacks.onStatus('thinking');
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.callbacks.onUserRms(0);
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'audio_stream_end' }));
      }
    }
  }

  disconnect(): void {
    this.disconnected = true;
    cancelAnimationFrame(this.aiRafId);
    this.clearPlaybackQueue();

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.scriptNode) {
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micCtx) {
      this.micCtx.close().catch(() => undefined);
      this.micCtx = null;
    }
    if (this.playCtx) {
      this.playCtx.close().catch(() => undefined);
      this.playCtx = null;
    }
    this.playAnalyser = null;
    this.callbacks.onUserRms(0);
    this.callbacks.onAiRms(0);
    this.callbacks.onStatus('idle');
  }
}

// =====================================================================
// HybridVoiceClient — Local Voice Fallback (SpeechRecognition -> API -> Edge-TTS)
// =====================================================================
export class HybridVoiceClient {
  private config: LiveVoiceConfig;
  private callbacks: VoiceClientCallbacks;
  private recognition: SpeechRecognitionLike | null = null;
  private history: { role: 'coach' | 'user'; text: string }[] = [];
  private micStream: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private playCtx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private resolvePlay: (() => void) | null = null;
  private rafId = 0;
  private micAnalyser: AnalyserNode | null = null;
  private micBuf: Uint8Array<ArrayBuffer> | null = null;
  private aiAnalyser: AnalyserNode | null = null;
  private aiBuf: Uint8Array<ArrayBuffer> | null = null;
  private muted = false;
  private busy = false;
  private stopped = false;
  private turnGen = 0;

  constructor(
    config: LiveVoiceConfig,
    callbacks: VoiceClientCallbacks,
    initialHistory?: { role: 'coach' | 'user'; text: string }[]
  ) {
    this.config = config;
    this.callbacks = callbacks;
    if (initialHistory?.length) {
      this.history = initialHistory.slice(-12);
    }
  }

  private getVoiceName(): string {
    const map: Record<string, string> = {
      Sarah: 'en-US-AvaNeural',
      Emma: 'en-GB-SoniaNeural',
      Alex: 'en-US-AndrewNeural',
      Yuki: 'ja-JP-NanamiNeural',
      Kenji: 'ja-JP-KeitaNeural',
    };
    return (
      map[this.config.coach] ||
      (this.config.language === 'ja' ? 'ja-JP-NanamiNeural' : 'en-US-AvaNeural')
    );
  }

  private getRate(): string {
    if (this.config.pace === 'slow') return '-15%';
    if (this.config.pace === 'fast') return '+15%';
    return '+0%';
  }

  async connect(skipGreeting = false): Promise<void> {
    this.stopped = false;
    this.callbacks.onStatus('connecting');

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.micCtx = new AudioContext();
      const src = this.micCtx.createMediaStreamSource(this.micStream);
      this.micAnalyser = this.micCtx.createAnalyser();
      this.micAnalyser.fftSize = 256;
      src.connect(this.micAnalyser);
      this.micBuf = new Uint8Array(new ArrayBuffer(this.micAnalyser.frequencyBinCount));
    } catch {
      // Allow typing-only hybrid calls cleanly
    }

    this.playCtx = new AudioContext();
    this.aiAnalyser = this.playCtx.createAnalyser();
    this.aiAnalyser.fftSize = 256;
    this.aiAnalyser.connect(this.playCtx.destination);
    this.aiBuf = new Uint8Array(new ArrayBuffer(this.aiAnalyser.frequencyBinCount));

    const tick = () => {
      if (this.stopped) return;
      if (this.micAnalyser && this.micBuf && !this.muted && !this.busy) {
        this.callbacks.onUserRms(computeRmsFromAnalyser(this.micAnalyser, this.micBuf));
      } else {
        this.callbacks.onUserRms(0);
      }
      if (this.aiAnalyser && this.aiBuf && this.activeSource) {
        this.callbacks.onAiRms(computeRmsFromAnalyser(this.aiAnalyser, this.aiBuf));
      } else {
        this.callbacks.onAiRms(0);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    tick();

    if (!skipGreeting) {
      const greetingGen = ++this.turnGen;
      const greeting =
        this.config.language === 'ja'
          ? `こんにちは！${this.config.coach}です。今日は「${this.config.scenario}」について気軽に話しましょう。まずは最近あったことを教えてくれますか？`
          : `Hi! I'm ${this.config.coach}. Today we're practicing "${this.config.scenario}". Tell me whatever comes to mind first — I'm listening!`;

      this.history.push({ role: 'coach', text: greeting });
      this.callbacks.onOutputTranscript(greeting, true);
      await this.speakReply(greeting, greetingGen);
      if (!this.stopped && greetingGen === this.turnGen) {
        this.callbacks.onTurnComplete();
      }
    }

    if (!this.stopped) {
      this.startRecognitionLoop();
    }
  }

  private startRecognitionLoop(): void {
    if (this.stopped || this.muted || this.busy) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      this.callbacks.onStatus('listening');
      return;
    }

    try {
      this.recognition = new Ctor();
      this.recognition.lang = this.config.language === 'ja' ? 'ja-JP' : 'en-US';
      this.recognition.continuous = false;
      this.recognition.interimResults = true;
      this.recognition.maxAlternatives = 1;

      this.recognition.onresult = (ev) => {
        if (this.stopped || this.muted || this.busy) return;
        let interim = '';
        let finalText = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) finalText += res[0]?.transcript || '';
          else interim += res[0]?.transcript || '';
        }
        if (interim.trim()) {
          // SpeechRecognition emits cumulative interim text (isCumulative = true)
          this.callbacks.onInputTranscript(
            cleanTranscriptText(interim.trim(), this.config.language),
            false,
            true
          );
        }
        if (finalText.trim()) {
          this.handleUserTurn(cleanTranscriptText(finalText.trim(), this.config.language));
        }
      };

      this.recognition.onerror = () => {
        // Auto-retry quietly
      };

      this.recognition.onend = () => {
        if (!this.stopped && !this.busy && !this.muted) {
          window.setTimeout(() => this.startRecognitionLoop(), 250);
        }
      };

      this.callbacks.onStatus('listening');
      this.recognition.start();
    } catch {
      this.callbacks.onStatus('listening');
    }
  }

  private stopRecognition(): void {
    if (this.recognition) {
      try {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
  }

  private abortActivePlayback(): void {
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    // Always resolve pending speakReply Promise so busy flag never hangs
    if (this.resolvePlay) {
      const done = this.resolvePlay;
      this.resolvePlay = null;
      done();
    }
    this.callbacks.onAiRms(0);
  }

  async sendTextNudge(text: string): Promise<void> {
    const clean = text.trim();
    if (!clean || this.stopped) return;
    this.turnGen += 1;
    this.abortActivePlayback();
    this.busy = false;
    await this.handleUserTurn(clean);
  }

  private async handleUserTurn(userText: string): Promise<void> {
    if (this.busy || this.stopped) return;
    const gen = ++this.turnGen;
    this.busy = true;
    this.stopRecognition();
    this.callbacks.onInputTranscript(userText, true);
    this.history.push({ role: 'user', text: userText });
    this.callbacks.onStatus('thinking');

    try {
      const turn = await api.conversationTurn({
        language: this.config.language,
        custom_scenario: this.config.scenario,
        coach_name: this.config.coach,
        history: this.history.slice(-10),
        user_text: userText,
      });
      if (this.stopped || gen !== this.turnGen) return;

      this.callbacks.onCoachFeedback?.(turn);
      if (turn.next_hint) {
        this.callbacks.onHint?.(turn.next_hint, turn.next_hint_translation || '');
      }
      this.history.push({ role: 'coach', text: turn.coach_reply });
      this.callbacks.onOutputTranscript(turn.coach_reply, true);
      await this.speakReply(turn.coach_reply, gen);
      if (this.stopped || gen !== this.turnGen) return;
      this.callbacks.onTurnComplete();
    } catch (err) {
      if (this.stopped || gen !== this.turnGen) return;
      const msg =
        err instanceof Error
          ? err.message
          : this.config.language === 'ja'
            ? 'AIコーチに接続できませんでした。'
            : 'Unable to reach AI coach.';
      this.callbacks.onError(msg);
    } finally {
      if (gen === this.turnGen) {
        this.busy = false;
        if (!this.stopped && !this.muted) {
          this.startRecognitionLoop();
        }
      }
    }
  }

  private async speakReply(text: string, gen: number): Promise<void> {
    if (this.stopped || gen !== this.turnGen) return;
    this.callbacks.onStatus('speaking');

    try {
      const blob = await api.fetchTtsBlob(
        text,
        this.config.language,
        this.getVoiceName(),
        this.getRate()
      );
      if (this.stopped || gen !== this.turnGen || !this.playCtx || !this.aiAnalyser) return;
      if (this.playCtx.state === 'suspended') {
        await this.playCtx.resume().catch(() => undefined);
      }
      const ab = await blob.arrayBuffer();
      if (this.stopped || gen !== this.turnGen || !this.playCtx || !this.aiAnalyser) return;
      const audioBuffer = await this.playCtx.decodeAudioData(ab);
      if (this.stopped || gen !== this.turnGen || !this.playCtx || !this.aiAnalyser) return;

      await new Promise<void>((resolve) => {
        if (!this.playCtx || !this.aiAnalyser || this.stopped || gen !== this.turnGen) {
          resolve();
          return;
        }
        this.resolvePlay = resolve;
        const src = this.playCtx.createBufferSource();
        src.buffer = audioBuffer;
        src.connect(this.aiAnalyser);
        this.activeSource = src;
        src.onended = () => {
          if (this.activeSource === src) this.activeSource = null;
          if (this.resolvePlay === resolve) {
            this.resolvePlay = null;
            resolve();
          }
        };
        src.start();
      });
    } catch {
      if (this.stopped || gen !== this.turnGen) return;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        await new Promise<void>((resolve) => {
          if (this.stopped || gen !== this.turnGen) {
            resolve();
            return;
          }
          this.resolvePlay = resolve;
          const finish = () => {
            if (this.resolvePlay === resolve) {
              this.resolvePlay = null;
              resolve();
            }
          };
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = this.config.language === 'ja' ? 'ja-JP' : 'en-US';
          utter.onend = finish;
          utter.onerror = finish;
          window.speechSynthesis.speak(utter);
        });
      }
    }
  }

  interrupt(): void {
    this.turnGen += 1;
    this.abortActivePlayback();
    this.busy = false;
    this.callbacks.onInterrupted();
    if (!this.stopped && !this.muted) {
      this.callbacks.onStatus('listening');
      this.startRecognitionLoop();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopRecognition();
      this.callbacks.onUserRms(0);
    } else if (!this.busy && !this.stopped) {
      this.startRecognitionLoop();
    }
  }

  disconnect(): void {
    this.stopped = true;
    this.turnGen += 1;
    cancelAnimationFrame(this.rafId);
    this.stopRecognition();
    this.abortActivePlayback();
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micCtx) {
      this.micCtx.close().catch(() => undefined);
      this.micCtx = null;
    }
    if (this.playCtx) {
      this.playCtx.close().catch(() => undefined);
      this.playCtx = null;
    }
    this.callbacks.onUserRms(0);
    this.callbacks.onAiRms(0);
    this.callbacks.onStatus('idle');
  }
}
