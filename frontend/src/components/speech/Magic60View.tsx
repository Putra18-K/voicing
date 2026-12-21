import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  History,
  RefreshCw,
  Languages,
  Lightbulb,
  Mic,
  Square,
  Keyboard,
  Send,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
} from 'lucide-react';
import type { Language, MagicPrompt, SpeechReport } from '../../lib/types';
import { api } from '../../lib/api';
import { createSpeechRecorder, stopTts } from '../../lib/audioEngine';
import { MOTION } from '../../lib/motion';

interface Magic60ViewProps {
  prompts: MagicPrompt[];
  language: Language;
  speechCount: number;
  onReportReady: (report: SpeechReport) => void;
  onOpenHistory: () => void;
}

const PIPELINE_STEPS_EN = [
  'Uploading audio',
  'Transcribing speech',
  'Scoring Fluency & Pronunciation',
  'Building Report',
];

const PIPELINE_STEPS_JA = [
  '音声を送信中',
  'スピーチを文字起こし中',
  '流暢さ・発音・文法を採点中',
  'レポートを作成中',
];

const TEXT_PIPELINE_STEPS_EN = [
  'Sending transcript',
  'Checking grammar & vocabulary',
  'Detecting fillers & tone',
  'Building Report',
];

const TEXT_PIPELINE_STEPS_JA = [
  'テキストを送信中',
  '文法と語彙をチェック中',
  'フィラーと感情トーンを解析中',
  'レポートを作成中',
];

const DOT_COUNT = 19;
const RING_RADIUS = 72;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const Magic60View: React.FC<Magic60ViewProps> = ({
  prompts,
  language,
  speechCount,
  onReportReady,
  onOpenHistory,
}) => {
  const isJa = language === 'ja';

  const [promptIdx, setPromptIdx] = useState(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [showPoints, setShowPoints] = useState(false);
  const [targetSec, setTargetSec] = useState(60);
  const [remainingSec, setRemainingSec] = useState(60);
  const [recording, setRecording] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [typeMode, setTypeMode] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingTextOnly, setAnalyzingTextOnly] = useState(false);
  const [pipelineStep, setPipelineStep] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => new Array(DOT_COUNT).fill(0.18));

  const recorderRef = useRef<ReturnType<typeof createSpeechRecorder> | null>(null);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const finishingRef = useRef(false);
  const submittingRef = useRef(false);
  const typeStartRef = useRef<number | null>(null);

  const pipelineSteps = analyzingTextOnly
    ? isJa
      ? TEXT_PIPELINE_STEPS_JA
      : TEXT_PIPELINE_STEPS_EN
    : isJa
    ? PIPELINE_STEPS_JA
    : PIPELINE_STEPS_EN;

  const safePromptIdx = prompts.length ? promptIdx % prompts.length : 0;
  const activePrompt: MagicPrompt = prompts[safePromptIdx] || {
    id: 'fallback',
    category: isJa ? '流暢さ' : 'Fluency',
    prompt: isJa
      ? '最近ハマっている趣味について、理由と一緒に話してください。'
      : 'What combinations of flavors do you like, and why do they taste so good?',
    translation: isJa
      ? 'Talk about a hobby you have been into recently and explain why.'
      : 'Kombinasi rasa apa yang kamu suka, dan mengapa rasanya enak?',
    sample_points: isJa
      ? ['いつ始めましたか？', '週にどのくらいしますか？', '一番楽しい点は何ですか？']
      : ['Name two favorite flavors', 'Describe a memorable meal', 'Explain why the contrast works'],
  };

  useEffect(() => {
    setPromptIdx(0);
    setShowTranslation(false);
    setShowPoints(false);
  }, [language]);

  useEffect(() => {
    if (!recording) setRemainingSec(targetSec);
  }, [targetSec, recording]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      stopTts();
    };
  }, []);

  const clearTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const runAnalysis = async (audioBlob: Blob | null, transcriptHint: string, durationSec: number) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    const isText = !audioBlob || audioBlob.size === 0;
    setAnalyzingTextOnly(isText);
    setAnalyzing(true);
    setErrorMsg('');
    setPipelineStep(0);

    const stepTimer = window.setInterval(() => {
      setPipelineStep((prev) => (prev < 2 ? prev + 1 : prev));
    }, 900);

    try {
      const report = await api.evaluateSpeech({
        audio: isText ? null : audioBlob,
        prompt: activePrompt.prompt,
        language,
        durationSec: Math.max(5, Math.round(durationSec)),
        transcriptHint,
        sessionType: 'magic60',
      });
      window.clearInterval(stepTimer);
      setPipelineStep(3);
      window.setTimeout(() => {
        setAnalyzing(false);
        submittingRef.current = false;
        onReportReady(report);
      }, 320);
    } catch (err) {
      window.clearInterval(stepTimer);
      setAnalyzing(false);
      submittingRef.current = false;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
          ? 'スピーチを評価できませんでした。ローカルサーバーを確認してください。'
          : 'Could not evaluate speech. Ensure the local backend is running.'
      );
    }
  };

  const stopAndAnalyze = async () => {
    if (finishingRef.current || submittingRef.current) return;
    finishingRef.current = true;
    clearTimer();
    setRecording(false);
    setLevels(new Array(DOT_COUNT).fill(0.18));

    const rec = recorderRef.current;
    recorderRef.current = null;
    const elapsed = Math.max(1, elapsedRef.current);

    if (rec) {
      const recorded = await rec.stop();
      finishingRef.current = false;
      if ((!recorded.blob || recorded.blob.size < 400) && !recorded.transcriptHint.trim()) {
        setErrorMsg(
          isJa
            ? '音声が検出されませんでした。もう少し大きく話してみてください。'
            : 'No speech audio was captured. Speak closer to the mic and try again.'
        );
        return;
      }
      void runAnalysis(
        recorded.blob,
        recorded.transcriptHint,
        Math.max(elapsed, recorded.durationSec)
      );
    } else {
      finishingRef.current = false;
    }
  };

  const startRecording = async () => {
    if (recording || analyzing || submittingRef.current) return;
    stopTts();
    setErrorMsg('');
    setLiveTranscript('');
    elapsedRef.current = 0;
    setRemainingSec(targetSec);
    finishingRef.current = false;

    const mid = (DOT_COUNT - 1) / 2;
    const rec = createSpeechRecorder(language, {
      onRms: (rms) => {
        const next: number[] = [];
        for (let i = 0; i < DOT_COUNT; i++) {
          const dist = Math.abs(i - mid) / mid;
          const ripple = 0.72 + 0.28 * Math.sin(Date.now() / 110 + i * 0.65);
          const env = 1 - dist * 0.5;
          next.push(Math.max(0.14, Math.min(1, rms * env * ripple * 1.4 + 0.14)));
        }
        setLevels(next);
      },
      onTranscript: (text) => setLiveTranscript(text),
      onError: () =>
        setErrorMsg(
          isJa
            ? 'マイクの使用が拒否されました。下の「テキストで入力する」からテストできます。'
            : 'Microphone permission denied. Use "Type speech instead" below to test.'
        ),
    });

    recorderRef.current = rec;
    try {
      await rec.start();
      setRecording(true);
      const sessionTargetSec = targetSec;
      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        const left = sessionTargetSec - elapsedRef.current;
        if (left <= 0) {
          setRemainingSec(0);
          void stopAndAnalyze();
        } else {
          setRemainingSec(left);
        }
      }, 1000);
    } catch {
      recorderRef.current = null;
      clearTimer();
      setLevels(new Array(DOT_COUNT).fill(0.18));
    }
  };

  const adjustDuration = (delta: number) => {
    if (recording || analyzing) return;
    setTargetSec((prev) => Math.max(30, Math.min(180, prev + delta)));
  };

  const handleReroll = () => {
    if (recording || analyzing || prompts.length <= 1) return;
    setPromptIdx((i) => (i + 1) % prompts.length);
    setShowTranslation(false);
    setShowPoints(false);
    setErrorMsg('');
  };

  const handleTypedChange = (value: string) => {
    if (value.trim() && typeStartRef.current === null) {
      typeStartRef.current = Date.now();
    }
    if (!value.trim()) {
      typeStartRef.current = null;
    }
    if (errorMsg) setErrorMsg('');
    setTypedText(value);
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (analyzing || submittingRef.current) return;
    const cleaned = typedText.trim();
    if (!cleaned) return;

    // Friendly client-side minimum-length validation matching backend (3+ words EN / 6+ chars JA)
    if (isJa) {
      const charLen = cleaned.replace(/\s+/g, '').length;
      if (charLen < 6) {
        setErrorMsg('6文字以上（短い1文程度）入力すると、より正確なフィードバックが受けられます。');
        return;
      }
    } else {
      const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
      if (wordCount < 3) {
        setErrorMsg(
          'Say or type at least one full sentence (3+ words) so your coach can give accurate feedback.'
        );
        return;
      }
    }

    const wallSec =
      typeStartRef.current !== null ? Math.round((Date.now() - typeStartRef.current) / 1000) : 0;
    const estUnits = isJa ? Math.max(8, cleaned.length / 2.6) : cleaned.split(/\s+/).length;
    const estSec = Math.max(5, Math.min(targetSec, wallSec >= 5 ? wallSec : Math.round(estUnits / 2.2)));
    typeStartRef.current = null;
    void runAnalysis(null, cleaned, estSec);
  };

  const progressFraction = targetSec > 0 ? Math.max(0, Math.min(1, remainingSec / targetSec)) : 1;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressFraction);
  const avgEnergy = levels.reduce((a, b) => a + b, 0) / Math.max(1, levels.length);

  return (
    <div className="space-y-4">
      {/* Compact Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 min-h-[38px] rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3.5">
          <span className="w-2 h-2 rounded-full bg-[var(--accent-text)]" />
          <span className="text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
            {isJa ? `スピーチ #${speechCount + 1}` : `Speech #${speechCount + 1}`}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenHistory}
          className="inline-flex items-center gap-1.5 min-h-[40px] rounded-full bg-[var(--accent-soft)] hover:bg-[var(--accent-primary)]/30 border border-[var(--accent-text)]/40 px-4 text-[13px] font-semibold text-[var(--text-primary)] cursor-pointer press-tactile"
        >
          <History className="w-4 h-4 text-[var(--accent-text)]" />
          <span>{isJa ? '履歴' : 'History'}</span>
        </button>
      </div>

      {/* Compact Active Prompt Card with Subtle Cobalt/Mint BorderBeam */}
      <div className="border-beam-wrap rounded-[24px] p-[1.5px] bg-white/[0.08]">
        <div className="border-beam-inner rounded-[22.5px] bg-[#161618] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="inline-flex items-center rounded-full bg-white/[0.06] border border-[var(--border-hairline)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-teal)]">
              {activePrompt.category}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowTranslation((v) => !v)}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-hairline)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer press-tactile"
                title={isJa ? 'ヒントを表示' : 'Toggle translation'}
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{isJa ? 'ヒント' : 'Hint'}</span>
              </button>
              <button
                type="button"
                onClick={handleReroll}
                disabled={recording || analyzing || prompts.length <= 1}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-hairline)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer press-tactile disabled:opacity-40"
                title={isJa ? 'トピック変更' : 'New topic'}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isJa ? '変更' : 'Reroll'}</span>
              </button>
            </div>
          </div>

          <h2 className="text-[18px] sm:text-[22px] font-bold tracking-[-0.015em] text-[var(--text-primary)] leading-snug">
            {activePrompt.prompt}
          </h2>

          {isJa && activePrompt.reading && (
            <p className="text-[12.5px] text-[var(--accent-teal)] mt-1">{activePrompt.reading}</p>
          )}

          <AnimatePresence initial={false}>
            {showTranslation && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: MOTION.ease }}
                className="text-[13px] text-[var(--text-secondary)] mt-2 pt-2 border-t border-[var(--border-hairline)]"
              >
                {activePrompt.translation}
              </motion.p>
            )}
          </AnimatePresence>

          {activePrompt.sample_points?.length > 0 && (
            <div className="mt-2.5 pt-2.5 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setShowPoints((v) => !v)}
                className="inline-flex items-center gap-1.5 min-h-[32px] text-[12.5px] font-semibold text-[var(--accent-text)] hover:text-white cursor-pointer transition-colors"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>{isJa ? '話すポイント' : 'Sample talking points'}</span>
                {showPoints ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              <AnimatePresence initial={false}>
                {showPoints && (
                  <motion.ul
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: MOTION.ease }}
                    className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2"
                  >
                    {activePrompt.sample_points.map((pt, i) => (
                      <li
                        key={i}
                        className="rounded-xl bg-[var(--bg-surface-inset)] px-3 py-2 text-[12px] text-[var(--text-secondary)]"
                      >
                        <span className="text-[var(--accent-text)] font-bold tabular-nums mr-1.5">
                          {i + 1}.
                        </span>
                        {pt}
                      </li>
                    ))}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {/* Analysis Pipeline Stepper OR Compact Above-the-Fold 60s Countdown Studio */}
      {analyzing ? (
        <div className="surface-card rounded-3xl p-6 sm:p-8 max-w-md mx-auto text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-full bg-[var(--accent-soft)] border border-[var(--accent-text)]/40 flex items-center justify-center">
            <Loader2 className="w-7 h-7 text-[var(--accent-text)] animate-spin" />
          </div>
          <div>
            <h3 className="text-[18px] font-bold text-[var(--text-primary)]">
              {isJa ? 'スピーチレポートを作成中' : 'Building your Speech Report'}
            </h3>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1">
              {analyzingTextOnly
                ? isJa
                  ? '文法・語彙・内容・感情トーンを採点しています'
                  : 'Scoring Grammar, Vocabulary, Content & Emotions'
                : isJa
                ? '流暢さ・発音・文法・語彙・感情を採点しています'
                : 'Scoring Fluency, Pronunciation, Grammar, Vocabulary & Emotions'}
            </p>
          </div>
          <div className="space-y-2 text-left">
            {pipelineSteps.map((label, idx) => {
              const done = idx < pipelineStep;
              const active = idx === pipelineStep;
              return (
                <div
                  key={label}
                  className={`flex items-center gap-3 rounded-xl px-4 py-2.5 border text-[13.5px] font-medium ${
                    done
                      ? 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)]/35 text-emerald-200'
                      : active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-text)]/45 text-white'
                      : 'bg-[var(--bg-surface-inset)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent-emerald-text)] shrink-0" />
                  ) : active ? (
                    <Loader2 className="w-4 h-4 text-[var(--accent-text)] animate-spin shrink-0" />
                  ) : (
                    <span className="w-4 h-4 rounded-full border border-white/25 shrink-0" />
                  )}
                  <span>{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="surface-card rounded-[24px] py-4 px-4 sm:py-6 sm:px-6 flex flex-col items-center gap-3.5 sm:gap-4">
          {/* Compact Countdown Ring flanked by -30s / +30s (fits above the fold on 1440, 1024 & 390!) */}
          <div className="flex items-center justify-center gap-4 sm:gap-9">
            <button
              type="button"
              onClick={() => adjustDuration(-30)}
              disabled={recording || targetSec <= 30}
              aria-label={isJa ? '30秒短くする' : 'Subtract 30 seconds'}
              className="liquid-glass-clear w-11 h-11 rounded-full flex items-center justify-center text-[11.5px] font-bold text-[var(--text-secondary)] hover:text-white tabular-nums cursor-pointer press-tactile disabled:opacity-35"
            >
              <Minus className="w-3 h-3 mr-0.5" />
              30
            </button>

            <div className="relative w-[144px] h-[144px] sm:w-[168px] sm:h-[168px] flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 172 172">
                <circle
                  cx="86"
                  cy="86"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="rgba(255,255,255,0.10)"
                  strokeWidth="10"
                />
                <circle
                  cx="86"
                  cy="86"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={remainingSec < 15 && recording ? '#32d7c8' : '#0a84ff'}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={strokeDashoffset}
                  style={{
                    transition: recording
                      ? 'stroke-dashoffset 0.9s linear, stroke 0.25s ease'
                      : 'stroke-dashoffset 0.25s var(--ease-out)',
                  }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[44px] sm:text-[50px] font-bold tracking-[-0.03em] text-white tabular-nums leading-none">
                  {remainingSec}
                </span>
                <span className="text-[11px] font-semibold text-[var(--text-muted)] mt-1">
                  {recording ? (isJa ? '録音中' : 'Recording') : isJa ? '秒' : 'seconds'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => adjustDuration(30)}
              disabled={recording || targetSec >= 180}
              aria-label={isJa ? '30秒延ばす' : 'Add 30 seconds'}
              className="liquid-glass-clear w-11 h-11 rounded-full flex items-center justify-center text-[11.5px] font-bold text-[var(--text-secondary)] hover:text-white tabular-nums cursor-pointer press-tactile disabled:opacity-35"
            >
              <Plus className="w-3 h-3 mr-0.5" />
              30
            </button>
          </div>

          {/* Live Audio-Reactive Dotted Waveform */}
          <div className="flex flex-col items-center gap-2 w-full max-w-sm">
            <div className="h-7 flex items-center justify-center gap-1.5" aria-hidden="true">
              {levels.map((lvl, i) => (
                <span
                  key={i}
                  style={{
                    transform: `scaleY(${recording ? lvl * 1.9 : 0.3})`,
                    opacity: recording ? Math.max(0.45, lvl) : 0.28,
                  }}
                  className={`w-1.5 h-4 rounded-full origin-center ${
                    recording ? 'bg-[var(--accent-text)]' : 'bg-white/55'
                  }`}
                />
              ))}
            </div>
            <div className="w-full h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
              <div
                style={{
                  transform: `scaleX(${recording ? Math.min(1, 0.25 + avgEnergy * 1.1) : 0})`,
                  opacity: recording ? 1 : 0,
                }}
                className="h-full w-full origin-center rounded-full bg-gradient-to-r from-[var(--accent-primary)] via-[var(--accent-teal)] to-[var(--accent-primary)] transition-transform duration-150"
              />
            </div>
          </div>

          {/* Primary Mic Button (clean offset shadow, no zero-offset neon halo) */}
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={recording ? () => void stopAndAnalyze() : () => void startRecording()}
              aria-label={
                recording
                  ? isJa
                    ? '停止して分析'
                    : 'Stop and analyze'
                  : isJa
                  ? '録音を開始'
                  : 'Start speaking'
              }
              className={`relative w-[68px] h-[68px] rounded-full flex items-center justify-center cursor-pointer press-tactile ${
                recording
                  ? 'bg-[var(--accent-coral)] hover:bg-red-600 text-white shadow-[0_8px_20px_-6px_rgba(0,0,0,0.75)]'
                  : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white shadow-[0_10px_24px_-8px_rgba(0,0,0,0.8)]'
              }`}
            >
              {recording ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-6 h-6" />}
            </button>
            <span className="text-[13px] font-medium text-[var(--text-secondary)]">
              {recording
                ? isJa
                  ? 'タップして停止・分析する'
                  : 'Tap to stop & analyze'
                : isJa
                ? 'マイクをタップして自由に話す'
                : 'Tap mic & speak freely'}
            </span>
          </div>

          {recording && liveTranscript && (
            <div className="w-full max-w-xl rounded-2xl bg-[var(--bg-surface-inset)] px-4 py-2.5 text-[13.5px] text-[var(--text-secondary)] leading-relaxed text-center">
              {isJa ? `「${liveTranscript}」` : `“${liveTranscript}”`}
            </div>
          )}

          {/* Type Speech Fallback Toggle */}
          <div className="w-full max-w-xl flex flex-col items-center gap-2.5 pt-2.5 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => {
                setTypeMode((v) => {
                  const next = !v;
                  if (!next) typeStartRef.current = null;
                  return next;
                });
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>
                {typeMode
                  ? isJa
                    ? '入力欄を隠す'
                    : 'Hide text input'
                  : isJa
                  ? 'テキストで入力する'
                  : 'Type speech instead'}
              </span>
            </button>

            <AnimatePresence initial={false}>
              {typeMode && (
                <motion.form
                  onSubmit={handleTypedSubmit}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: MOTION.ease }}
                  className="w-full space-y-2.5"
                >
                  <textarea
                    rows={3}
                    maxLength={4000}
                    value={typedText}
                    onChange={(e) => handleTypedChange(e.target.value)}
                    placeholder={
                      isJa
                        ? 'マイクが使えない場合は、6文字以上の日本語を入力して評価できます…'
                        : 'Type at least one full sentence (3+ words) for Grammar, Vocab, Content & Emotion feedback…'
                    }
                    className="w-full rounded-2xl bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] p-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-text)] focus:outline-none resize-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] text-[var(--text-muted)]">
                      {isJa
                        ? '音声発音・WPMの計測にはマイク録音が必要です'
                        : 'Audio pronunciation & WPM require mic recording.'}
                    </span>
                    <button
                      type="submit"
                      disabled={!typedText.trim() || analyzing}
                      className="inline-flex items-center gap-2 min-h-[40px] rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-45 px-5 text-[13px] font-semibold text-white cursor-pointer press-tactile shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isJa ? 'スピーチを分析' : 'Analyze Speech'}</span>
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>

          {errorMsg && (
            <div className="w-full max-w-xl rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/40 px-4 py-2.5 text-[13px] text-red-200 text-center">
              {errorMsg}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
