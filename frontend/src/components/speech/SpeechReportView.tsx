import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  FileText,
  Play,
  Pause,
  Sparkles,
  Volume2,
  BookmarkPlus,
  Check,
  XCircle,
  CheckCircle2,
  Mic,
  MicOff,
  AlertTriangle,
  Gauge,
  MessageSquareWarning,
  ChevronRight,
  Cpu,
  Radio,
  Lightbulb,
} from 'lucide-react';
import type { PronunciationWord, SpeechReport } from '../../lib/types';
import { api } from '../../lib/api';
import { MOTION } from '../../lib/motion';
import { PronunciationDrillModal } from './PronunciationDrillModal';

interface SpeechReportViewProps {
  report: SpeechReport;
  onBack: () => void;
  onSavedWord?: () => void;
}

type ReportTab = 'fluency' | 'pronunciation' | 'vocabulary' | 'grammar' | 'content' | 'emotions';

const TABS: { id: ReportTab; label: string; labelJa: string }[] = [
  { id: 'fluency', label: 'Fluency', labelJa: '流暢さ' },
  { id: 'pronunciation', label: 'Pronunciation', labelJa: '発音' },
  { id: 'vocabulary', label: 'Vocabulary', labelJa: '語彙' },
  { id: 'grammar', label: 'Grammar', labelJa: '文法' },
  { id: 'content', label: 'Content', labelJa: '内容' },
  { id: 'emotions', label: 'Emotions', labelJa: '感情' },
];

const METRIC_CARDS: {
  key: keyof SpeechReport['scores'];
  label: string;
  labelJa: string;
  gradient: string;
  targetTab: ReportTab;
}[] = [
  {
    key: 'vocabulary',
    label: 'Vocabulary',
    labelJa: '語彙',
    gradient: 'var(--card-vocab)',
    targetTab: 'vocabulary',
  },
  {
    key: 'pronunciation',
    label: 'Pronunciation',
    labelJa: '発音',
    gradient: 'var(--card-pronunciation)',
    targetTab: 'pronunciation',
  },
  {
    key: 'fluency',
    label: 'Fluency',
    labelJa: '流暢さ',
    gradient: 'var(--card-fluency)',
    targetTab: 'fluency',
  },
  {
    key: 'grammar',
    label: 'Grammar',
    labelJa: '文法',
    gradient: 'var(--card-grammar)',
    targetTab: 'grammar',
  },
  {
    key: 'content',
    label: 'Content',
    labelJa: '内容',
    gradient: 'var(--card-content)',
    targetTab: 'content',
  },
  {
    key: 'emotion',
    label: 'Emotion',
    labelJa: '感情',
    gradient: 'var(--card-emotion)',
    targetTab: 'emotions',
  },
];

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function cleanDisplayPrompt(raw: string): string {
  if (!raw) return '';
  const stripped = raw.replace(/^Dialogue context:[\s\S]*$/i, '').trim();
  return stripped || 'Live Conversation Session';
}

function MiniRing({
  value,
  size = 54,
  stroke = 5,
  color = '#FFFFFF',
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  label?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  const offset = c * (1 - pct / 100);
  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute text-[12px] font-bold text-white tabular-nums text-center leading-none">
        {label ?? `${Math.round(pct)}%`}
      </span>
    </div>
  );
}

/**
 * Teal Semicircle Band Gauge — JLPT hero inside arc for JA (zero overlap!), Band hero for EN.
 */
function BandSemiGauge({
  band,
  jlpt,
  isJa,
}: {
  band: number;
  jlpt?: string | null;
  isJa: boolean;
}) {
  const clamped = Math.max(3, Math.min(9, band));
  const pct = (clamped - 3) / 6;
  const r = 74;
  const halfCircumference = Math.PI * r;
  const dashOffset = halfCircumference * (1 - pct);
  const ticks = [3, 4.5, 6, 7.5, 9];

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex flex-col items-center">
        <svg width="210" height="118" viewBox="0 0 210 118" className="overflow-visible">
          <defs>
            <linearGradient id="voicingBandGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0ea5e9" />
              <stop offset="55%" stopColor="#2dd4bf" />
              <stop offset="100%" stopColor="#22c55e" />
            </linearGradient>
          </defs>
          <path
            d="M 31 102 A 74 74 0 0 1 179 102"
            fill="none"
            stroke="rgba(255,255,255,0.10)"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <path
            d="M 31 102 A 74 74 0 0 1 179 102"
            fill="none"
            stroke="url(#voicingBandGrad)"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={halfCircumference}
            strokeDashoffset={dashOffset}
          />
          {ticks.map((t) => {
            const frac = (t - 3) / 6;
            const angle = Math.PI * (1 - frac);
            const x = 105 + Math.cos(angle) * 95;
            const y = 102 - Math.sin(angle) * 95;
            return (
              <text
                key={t}
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-[#9494ad] text-[10px] font-semibold tabular-nums"
              >
                {t.toFixed(t % 1 ? 1 : 0)}
              </text>
            );
          })}
        </svg>

        <div className="absolute bottom-2 flex flex-col items-center">
          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
            {isJa ? 'JLPT 目安' : 'Band Score'}
          </span>
          <span className="text-[36px] font-bold tracking-[-0.03em] text-[var(--accent-teal)] tabular-nums leading-none">
            {isJa ? jlpt || 'N3' : clamped.toFixed(1)}
          </span>
        </div>
      </div>

      {/* Placed cleanly BELOW the SVG so it never overlaps tick labels or arc */}
      {isJa && (
        <span className="mt-1 inline-flex items-center rounded-full bg-[var(--accent-soft)] border border-[var(--accent-text)]/35 px-3 py-0.5 text-[11.5px] font-semibold text-[var(--accent-text)] tabular-nums">
          Band目安 {clamped.toFixed(1)}
        </span>
      )}
    </div>
  );
}

/**
 * Sleek custom dark audio player replacing the jarring white native browser control.
 */
function DarkAudioPlayer({ src, isJa }: { src: string; isJa: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [curTime, setCurTime] = useState(0);
  const [dur, setDur] = useState(0);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (isPlaying) {
      a.pause();
    } else {
      void a.play();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurTime(val);
    }
  };

  const pct = dur > 0 ? Math.min(100, (curTime / dur) * 100) : 0;

  return (
    <div className="surface-card rounded-2xl p-4 flex items-center gap-3.5">
      <audio
        ref={audioRef}
        src={src}
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        preload="metadata"
      />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? (isJa ? '一時停止' : 'Pause') : isJa ? '再生' : 'Play'}
        className="w-10 h-10 rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white flex items-center justify-center shrink-0 cursor-pointer press-tactile"
      >
        {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-center justify-between text-[11.5px] font-medium text-[var(--text-secondary)]">
          <span>{isJa ? '録音した音声' : 'Your Recording'}</span>
          <span className="tabular-nums text-[var(--text-muted)]">
            {formatTime(curTime)} / {formatTime(dur)}
          </span>
        </div>
          <div className="relative h-2 rounded-full bg-white/[0.1] overflow-hidden">
          <div
            style={{ transform: `scaleX(${pct / 100})` }}
            className="h-full w-full origin-left bg-gradient-to-r from-[#0974df] to-[#32d7c8]"
          />
          <input
            type="range"
            min={0}
            max={dur || 1}
            step={0.1}
            value={curTime}
            onChange={handleSeek}
            aria-label={isJa ? '再生位置' : 'Audio progress'}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}

function renderHighlightedTranscript(transcript: string, flagged: string[]) {
  if (!flagged.length) return transcript;
  const escaped = flagged
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return transcript;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = transcript.split(regex);
  const lowerSet = new Set(flagged.map((w) => w.toLowerCase()));
  return parts.map((part, i) =>
    lowerSet.has(part.toLowerCase()) ? (
      <mark
        key={i}
        className="rounded bg-amber-500/20 text-[var(--accent-amber-text)] border-b border-[var(--accent-amber-text)]/70 px-1 py-0.5 font-semibold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

function highlightPhrases(text: string, phrases: string[] | undefined, tone: 'bad' | 'good') {
  if (!phrases || !phrases.length) return text;
  const escaped = phrases
    .filter(Boolean)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return text;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  const set = new Set(phrases.map((p) => p.toLowerCase()));
  return parts.map((p, i) =>
    set.has(p.toLowerCase()) ? (
      <span
        key={i}
        className={
          tone === 'bad'
            ? 'rounded bg-red-500/25 text-red-200 line-through decoration-red-400/80 px-1 font-semibold'
            : 'rounded bg-emerald-500/25 text-emerald-200 px-1 font-semibold'
        }
      >
        {p}
      </span>
    ) : (
      <React.Fragment key={i}>{p}</React.Fragment>
    )
  );
}

export const SpeechReportView: React.FC<SpeechReportViewProps> = ({
  report,
  onBack,
  onSavedWord,
}) => {
  const isJa = report.language === 'ja';
  const isTextMode = report.input_mode === 'text';

  const [activeTab, setActiveTab] = useState<ReportTab>('fluency');
  const [showTranscript, setShowTranscript] = useState(false);
  const [showRecordingPlayer, setShowRecordingPlayer] = useState(false);
  const [savedWords, setSavedWords] = useState<Record<string, boolean>>({});
  const [savingWord, setSavingWord] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [playingText, setPlayingText] = useState<string | null>(null);
  const [drillWords, setDrillWords] = useState<PronunciationWord[] | null>(null);
  const [drillResultNote, setDrillResultNote] = useState<string>('');

  const detailsRef = useRef<HTMLDivElement>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      ttsAudioRef.current?.pause();
    };
  }, []);

  const flashToast = (text: string, tone: 'ok' | 'err') => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 2800);
  };

  const labelStyle =
    report.overall_label === 'Excellent' || report.overall_label === 'Strong'
      ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald-text)] border-[var(--accent-emerald-text)]/40'
      : report.overall_label === 'Good'
      ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber-text)] border-[var(--accent-amber-text)]/40'
      : 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)] border-[var(--accent-coral-text)]/40';

  const jumpToTab = (tab: ReportTab) => {
    setActiveTab(tab);
    detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const playTts = async (text: string) => {
    if (playingText === text) {
      ttsAudioRef.current?.pause();
      setPlayingText(null);
      return;
    }
    setPlayingText(text);
    try {
      const blob = await api.fetchTtsBlob(text, report.language);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      ttsAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPlayingText(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPlayingText(null);
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = isJa ? 'ja-JP' : 'en-US';
        u.onend = () => setPlayingText(null);
        u.onerror = () => setPlayingText(null);
        window.speechSynthesis.speak(u);
      } else {
        setPlayingText(null);
      }
    }
  };

  const handleSaveWord = async (u: SpeechReport['vocabulary_details']['upgrades'][number]) => {
    if (savedWords[u.upgraded] || savingWord[u.upgraded]) return;
    setSavingWord((p) => ({ ...p, [u.upgraded]: true }));
    try {
      await api.addDictionaryWord({
        language: report.language,
        word: u.upgraded,
        phonetic: u.phonetic || '',
        meaning: u.meaning,
        example: u.example,
        upgraded_from: u.original,
      });
      setSavedWords((p) => ({ ...p, [u.upgraded]: true }));
      flashToast(
        isJa ? `「${u.upgraded}」をマイ辞書に保存しました` : `Saved “${u.upgraded}” to Dictionary`,
        'ok'
      );
      onSavedWord?.();
    } catch {
      flashToast(
        isJa ? '辞書への保存に失敗しました。もう一度お試しください。' : 'Could not save word. Please retry.',
        'err'
      );
    } finally {
      setSavingWord((p) => ({ ...p, [u.upgraded]: false }));
    }
  };

  const flaggedPronunciation = report.pronunciation_details?.flagged_words || [];
  const allPronunciationWords: PronunciationWord[] = flaggedPronunciation.map((w) => ({
    word: w.word,
    phonetic: w.phonetic,
    sentence: w.sentence || report.transcript,
    tip: w.tip,
    score: w.score,
  }));

  // Real recording duration axis (never forces a 14s speech to 0s–60s!)
  const rawTimeline = report.emotion_details?.timeline || [];
  const totalTimelineSec = Math.max(
    6,
    report.duration_sec || rawTimeline.reduce((acc, s) => Math.max(acc, s.end_sec), 0) || 12
  );
  const timeline =
    rawTimeline.length >= 4
      ? rawTimeline
      : Array.from({ length: 12 }, (_, i) => {
          const start = Math.round((i * totalTimelineSec) / 12);
          const end = Math.round(((i + 1) * totalTimelineSec) / 12);
          const matched = rawTimeline[i % Math.max(1, rawTimeline.length)];
          return {
            start_sec: start,
            end_sec: end,
            sentiment: matched?.sentiment || ('neutral' as const),
          };
        });

  const displayPrompt = cleanDisplayPrompt(report.prompt);

  return (
    <div className="space-y-6">
      {/* Inline Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: MOTION.ease }}
            className={`fixed top-4 right-4 z-50 rounded-2xl border px-4 py-2.5 text-[13px] font-semibold shadow-xl ${
              toast.tone === 'ok'
                ? 'bg-[var(--bg-surface-elevated)] border-[var(--accent-emerald-text)]/50 text-[var(--accent-emerald-text)]'
                : 'bg-[var(--bg-surface-elevated)] border-[var(--accent-coral-text)]/50 text-[var(--accent-coral-text)]'
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-full bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer press-tactile"
            aria-label={isJa ? '戻る' : 'Back'}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-tight">
              {isJa ? 'スピーチレポート' : 'Speech Report'}
            </h1>
            <p className="text-[12.5px] text-[var(--text-muted)] tabular-nums">
              {isJa ? `スピーチ #${report.speech_number}` : `Speech #${report.speech_number}`} ·{' '}
              {report.duration_sec}s · CEFR {report.cefr_level} · +{report.xp_earned} XP
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold ${
              isTextMode
                ? 'bg-[var(--accent-amber-soft)] border-[var(--accent-amber-text)]/35 text-[var(--accent-amber-text)]'
                : 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)]/35 text-[var(--accent-emerald-text)]'
            }`}
          >
            {isTextMode ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {isTextMode
              ? isJa
                ? 'テキスト練習モード'
                : 'Text Practice Mode'
              : isJa
              ? '音声録音'
              : 'Voice Recording'}
          </span>
          {report.engine && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-[var(--border-hairline)] px-3 py-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
              {report.engine === 'gemini' ? (
                <Radio className="w-3.5 h-3.5 text-[var(--accent-teal)]" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              )}
              {report.engine === 'gemini' ? 'Gemini AI' : isJa ? 'ローカル評価' : 'Local Coach'}
            </span>
          )}
        </div>
      </div>

      {/* Top Summary Row */}
      <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr] gap-4">
        <div className="surface-card rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
                {isJa ? '総合評価' : 'Overall Performance'}
              </div>
              <div className="mt-2">
                <span
                  className={`inline-flex items-center rounded-full border px-3 py-1 text-[12.5px] font-bold ${labelStyle}`}
                >
                  {report.overall_label}
                </span>
              </div>
              <p className="text-[13.5px] text-[var(--text-secondary)] mt-3 leading-relaxed max-w-[36ch]">
                {report.content_details?.relevance ||
                  report.fluency_details?.summary ||
                  (isJa
                    ? '毎日の練習でペースとイントネーションを磨きましょう。'
                    : 'Keep practicing daily to sharpen your pace and intonation.')}
              </p>
            </div>
            <MiniRing
              value={report.overall_score}
              size={84}
              stroke={7}
              color={
                report.overall_score >= 75
                  ? '#4ade80'
                  : report.overall_score >= 55
                  ? '#fbbf24'
                  : '#f87171'
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setShowTranscript((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-full px-3.5 text-[12.5px] font-semibold border cursor-pointer press-tactile ${
                showTranscript
                  ? 'bg-[var(--accent-primary)] text-white border-transparent'
                  : 'bg-[var(--bg-surface-inset)] text-[var(--text-primary)] border-[var(--border-strong)] hover:bg-white/[0.06]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isJa ? '文字起こし' : 'Transcript'}</span>
            </button>

            {report.audio_url && (
              <button
                type="button"
                onClick={() => setShowRecordingPlayer((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-full px-3.5 text-[12.5px] font-semibold border cursor-pointer press-tactile ${
                  showRecordingPlayer
                    ? 'bg-[var(--accent-emerald)] text-white border-transparent'
                    : 'bg-[var(--bg-surface-inset)] text-[var(--text-primary)] border-[var(--border-strong)] hover:bg-white/[0.06]'
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isJa ? '録音再生' : 'Recording'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => jumpToTab('content')}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded-full px-3.5 text-[12.5px] font-semibold border bg-[var(--bg-surface-inset)] text-[var(--text-primary)] border-[var(--border-strong)] hover:bg-white/[0.06] cursor-pointer press-tactile"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent-teal)]" />
              <span>{isJa ? '模範解答（ネイティブ）' : 'Model Band 8.5 Answer'}</span>
            </button>
          </div>
        </div>

        <div className="surface-card rounded-3xl p-5 sm:p-6 flex flex-col items-center justify-center gap-2.5">
          <BandSemiGauge
            band={report.band_score}
            jlpt={isJa ? report.jlpt_level || 'N3' : null}
            isJa={isJa}
          />
          <p className="text-[12.5px] text-[var(--text-muted)] text-center max-w-[34ch] line-clamp-2">
            <span className="text-[var(--text-secondary)]">{displayPrompt}</span>
          </p>
        </div>
      </div>

      {/* Expandable Drawers */}
      <AnimatePresence initial={false}>
        {showRecordingPlayer && report.audio_url && (
          <motion.div
            key="rec-drawer"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: MOTION.ease }}
          >
            <DarkAudioPlayer src={report.audio_url} isJa={isJa} />
          </motion.div>
        )}

        {showTranscript && (
          <motion.div
            key="transcript-drawer"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: MOTION.ease }}
            className="surface-card rounded-2xl p-5 space-y-2"
          >
            <div className="text-[12px] font-semibold text-[var(--text-muted)]">
              {isJa ? '全文テキスト' : 'Full Transcript'}
            </div>
            <p className="text-[14.5px] leading-[1.75] text-[var(--text-primary)]">
              {report.transcript}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2×3 Gradient Metric Cards (all WCAG >=4.5:1) */}
      <section className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
        {METRIC_CARDS.map((card) => {
          const isVoiceLocked =
            isTextMode &&
            (card.key === 'pronunciation' ||
              (card.key === 'fluency' && (report.scores.fluency ?? 0) === 0));
          const val = report.scores[card.key] ?? 0;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => jumpToTab(card.targetTab)}
              style={{
                background: isVoiceLocked
                  ? 'linear-gradient(135deg, #1f2230 0%, #151722 100%)'
                  : card.gradient,
              }}
              className={`hover-lift press-tactile rounded-2xl sm:rounded-3xl p-4 sm:p-5 text-left flex flex-col justify-between gap-4 border shadow-lg cursor-pointer ${
                isVoiceLocked ? 'border-[var(--border-strong)]' : 'border-white/15'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[15px] sm:text-[16px] font-bold text-white leading-tight block">
                    {isJa ? card.labelJa : card.label}
                  </span>
                  {isVoiceLocked && (
                    <span className="text-[11.5px] font-medium text-[var(--accent-amber-text)] mt-1 inline-flex items-center gap-1">
                      <MicOff className="w-3 h-3" />
                      {isJa ? 'マイク必要' : 'Needs Mic'}
                    </span>
                  )}
                </div>
                {isVoiceLocked ? (
                  <div className="w-[50px] h-[50px] rounded-full border-2 border-dashed border-white/30 flex items-center justify-center shrink-0">
                    <span className="text-[12px] font-bold text-white/75">—</span>
                  </div>
                ) : (
                  <MiniRing value={val} size={50} stroke={4.5} color="#FFFFFF" />
                )}
              </div>
              <div className="inline-flex items-center gap-1 text-[12px] font-semibold text-white/90">
                <span>{isJa ? '詳細を見る' : 'See more'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </button>
          );
        })}
      </section>

      {/* Detailed Metric Tabs — Apple iOS 26 Liquid Glass Segmented Bar */}
      <section ref={detailsRef} className="space-y-4 scroll-mt-6">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 scroll-fade-x">
          <div className="liquid-glass inline-flex items-center rounded-full p-1">
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`relative z-10 min-h-[36px] rounded-full px-4 text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'text-white'
                      : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="report-tab"
                      transition={MOTION.springPop}
                      className="liquid-glass-pill absolute inset-0 -z-10 rounded-full"
                    />
                  )}
                  {isJa ? t.labelJa : t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Instant crossfade content panel (zero mode="wait" lag) */}
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: MOTION.ease }}
        >
          {/* FLUENCY TAB */}
          {activeTab === 'fluency' && (
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="rounded-2xl bg-[var(--bg-surface-inset)] p-4">
                  <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] mb-1">
                    <Gauge className="w-4 h-4 text-[var(--accent-teal)]" />
                    <span>{isJa ? '話すスピード' : 'Speaking Pace'}</span>
                  </div>
                  {isTextMode || !report.fluency_details.wpm ? (
                    <>
                      <div className="text-[20px] font-bold text-[var(--accent-amber-text)] leading-tight mt-1">
                        {isJa ? 'マイク必要' : 'Needs Mic'}
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)] mt-1">
                        {isJa ? '音声録音時に計測' : 'Unlocked with audio recording'}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[32px] font-bold tabular-nums text-[var(--text-primary)] leading-tight">
                        {report.fluency_details.wpm}{' '}
                        <span className="text-[14px] font-medium text-[var(--text-muted)]">WPM</span>
                      </div>
                      <div className="text-[12px] text-[var(--accent-teal)] mt-1 tabular-nums">
                        {isJa ? '目安: ' : 'Ideal: '}
                        {report.fluency_details.ideal_wpm_range}
                      </div>
                    </>
                  )}
                </div>

                <div className="rounded-2xl bg-[var(--bg-surface-inset)] p-4">
                  <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] mb-1">
                    <MessageSquareWarning className="w-4 h-4 text-[var(--accent-amber-text)]" />
                    <span>{isJa ? 'フィラー語' : 'Filler Words'}</span>
                  </div>
                  <div className="text-[32px] font-bold tabular-nums text-[var(--accent-amber-text)] leading-tight">
                    {report.fluency_details.filler_count}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {report.fluency_details.filler_words.length ? (
                      report.fluency_details.filler_words.map((fw, i) => (
                        <span
                          key={`${fw}-${i}`}
                          className="rounded-full bg-[var(--accent-amber-soft)] text-[var(--accent-amber-text)] px-2 py-0.5 text-[11.5px] font-semibold"
                        >
                          {fw}
                        </span>
                      ))
                    ) : (
                      <span className="text-[12px] text-[var(--accent-emerald-text)]">
                        {isJa ? 'スッキリした話し方です！' : 'Clean speech!'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-[var(--bg-surface-inset)] p-4">
                  <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] mb-1">
                    <AlertTriangle className="w-4 h-4 text-[var(--accent-coral-text)]" />
                    <span>{isJa ? '不自然な間' : 'Awkward Pauses'}</span>
                  </div>
                  <div className="text-[32px] font-bold tabular-nums text-[var(--text-primary)] leading-tight">
                    {isTextMode ? '—' : report.fluency_details.awkward_pauses}
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)] mt-1">
                    {isTextMode
                      ? isJa
                        ? '音声録音時に計測'
                        : 'Requires microphone input'
                      : isJa
                      ? '1.5秒以上の無音'
                      : 'Pauses longer than 1.5s'}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-hairline)]">
                <div className="text-[12px] font-semibold text-[var(--text-muted)] mb-1">
                  {isJa ? 'AIコーチの総評' : 'Coach Summary'}
                </div>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                  {report.fluency_details.summary}
                </p>
              </div>
            </div>
          )}

          {/* PRONUNCIATION TAB */}
          {activeTab === 'pronunciation' && (
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-5">
              {isTextMode ? (
                <div className="rounded-2xl bg-[var(--bg-surface-inset)] p-6 text-center space-y-2.5">
                  <div className="w-12 h-12 mx-auto rounded-full bg-[var(--accent-amber-soft)] border border-[var(--accent-amber-text)]/40 flex items-center justify-center">
                    <MicOff className="w-6 h-6 text-[var(--accent-amber-text)]" />
                  </div>
                  <h3 className="text-[16px] font-bold text-[var(--text-primary)]">
                    {isJa
                      ? '発音分析にはマイク録音が必要です'
                      : 'Record with Microphone for Pronunciation Analysis'}
                  </h3>
                  <p className="text-[13.5px] text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                    {report.pronunciation_details.band_boost_tip ||
                      (isJa
                        ? 'テキスト入力モードでは音声の発音採点は行われません。文法・語彙・内容・感情タブを確認してください。'
                        : 'Text practice mode does not fabricate audio pronunciation scores. Explore Grammar, Vocabulary, Content, and Emotion insights.')}
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <h3 className="text-[16.5px] font-bold text-[var(--text-primary)] mb-2">
                      {isJa ? '発音の改善ポイント' : 'Pronunciation Focus Areas'}
                    </h3>
                    <div className="rounded-2xl bg-[var(--bg-surface-inset)] p-4 sm:p-5 text-[15px] leading-[1.85] text-[var(--text-primary)]">
                      {renderHighlightedTranscript(
                        report.transcript,
                        flaggedPronunciation.map((w) => w.word)
                      )}
                    </div>
                  </div>

                  {flaggedPronunciation.length > 0 && (
                    <div className="rounded-2xl bg-[var(--accent-amber-soft)] border border-[var(--accent-amber-text)]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-[14px] font-bold text-amber-100">
                          {isJa
                            ? `${flaggedPronunciation.length} 語を集中的に練習しましょう`
                            : `Practice these ${flaggedPronunciation.length} focus ${
                                flaggedPronunciation.length === 1 ? 'word' : 'words'
                              }`}
                        </div>
                        <p className="text-[12.5px] text-amber-100/80 mt-0.5">
                          {report.pronunciation_details.band_boost_tip}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDrillWords(allPronunciationWords)}
                        className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-full bg-[var(--accent-emerald)] hover:bg-emerald-600 text-white px-5 text-[13px] font-bold cursor-pointer shrink-0 press-tactile"
                      >
                        <Mic className="w-4 h-4" />
                        <span>{isJa ? 'すべて練習する' : 'Drill All Words'}</span>
                      </button>
                    </div>
                  )}

                  {drillResultNote && (
                    <div className="rounded-xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-text)]/35 px-4 py-2.5 text-[13px] font-medium text-[var(--accent-emerald-text)]">
                      {drillResultNote}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {flaggedPronunciation.length > 0 ? (
                      flaggedPronunciation.map((item, idx) => (
                        <button
                          key={`${item.word}-${idx}`}
                          type="button"
                          onClick={() =>
                            setDrillWords([
                              {
                                word: item.word,
                                phonetic: item.phonetic,
                                sentence: item.sentence || report.transcript,
                                tip: item.tip,
                                score: item.score,
                              },
                            ])
                          }
                          className="rounded-2xl bg-[var(--bg-surface-inset)] hover:border-[var(--accent-amber-text)]/50 border border-[var(--border-hairline)] p-4 text-left flex items-center justify-between gap-3 cursor-pointer press-tactile"
                        >
                          <div className="min-w-0">
                            <div className="text-[16px] font-bold text-[var(--accent-amber-text)] truncate">
                              {item.word}
                            </div>
                            <div className="text-[12px] text-[var(--text-muted)]">{item.phonetic}</div>
                            <div className="text-[12.5px] text-[var(--text-secondary)] mt-1 line-clamp-2">
                              {item.tip}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`text-[20px] font-bold tabular-nums ${
                                item.score >= 75
                                  ? 'text-[var(--accent-emerald-text)]'
                                  : 'text-[var(--accent-amber-text)]'
                              }`}
                            >
                              {item.score}%
                            </div>
                            <div className="text-[11.5px] font-semibold text-[var(--accent-text)] mt-0.5">
                              {isJa ? '練習 →' : 'Drill →'}
                            </div>
                          </div>
                        </button>
                      ))
                    ) : (
                      <p className="text-[13.5px] text-[var(--accent-emerald-text)] col-span-full">
                        {isJa
                          ? '大きな発音エラーは検出されませんでした。素晴らしい明瞭度です！'
                          : 'No major pronunciation errors detected — great clarity!'}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* GRAMMAR TAB */}
          {activeTab === 'grammar' && (
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
              <p className="text-[13.5px] text-[var(--text-secondary)]">
                {report.grammar_details.summary}
              </p>

              {report.grammar_details.issues.length > 0 ? (
                <div className="space-y-4">
                  {report.grammar_details.issues.map((issue, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl bg-[var(--bg-surface-inset)] p-4 space-y-3"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/40 p-3.5 flex items-start gap-2.5">
                          <XCircle className="w-5 h-5 text-[var(--accent-coral-text)] shrink-0 mt-0.5" />
                          <p className="text-[14px] text-red-100 leading-relaxed">
                            {highlightPhrases(issue.original, issue.highlight_wrong, 'bad')}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-text)]/40 p-3.5 flex items-start gap-2.5">
                          <CheckCircle2 className="w-5 h-5 text-[var(--accent-emerald-text)] shrink-0 mt-0.5" />
                          <p className="text-[14px] text-emerald-100 leading-relaxed">
                            {highlightPhrases(issue.corrected, issue.highlight_right, 'good')}
                          </p>
                        </div>
                      </div>
                      <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {isJa ? '解説: ' : 'Why: '}
                        </span>
                        {issue.explanation}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-text)]/35 p-4 text-[14px] text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>
                    {isJa
                      ? '大きな文法ミスは見つかりませんでした。'
                      : 'Zero major grammar errors spotted in this session.'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* VOCABULARY TAB */}
          {activeTab === 'vocabulary' && (
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] text-[var(--text-secondary)]">
                  {report.vocabulary_details.summary}
                </p>
                <span className="rounded-full bg-white/[0.06] border border-[var(--border-hairline)] px-3 py-1 text-[12px] font-semibold text-[var(--text-primary)] tabular-nums">
                  {report.vocabulary_details.unique_words}{' '}
                  {isJa ? 'ユニーク語数' : 'unique words'}
                </span>
              </div>

              {report.vocabulary_details.upgrades.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {report.vocabulary_details.upgrades.map((u, idx) => {
                    const saved = Boolean(savedWords[u.upgraded]);
                    const isSaving = Boolean(savingWord[u.upgraded]);
                    return (
                      <div
                        key={`${u.upgraded}-${idx}`}
                        className="rounded-2xl bg-[var(--bg-surface-inset)] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[12.5px] text-[var(--text-muted)] line-through">
                              {u.original}
                            </span>
                            <span className="text-[var(--text-muted)]">→</span>
                            <span className="text-[16.5px] font-bold text-[var(--accent-text)]">
                              {u.upgraded}
                            </span>
                            {u.phonetic && (
                              <span className="text-[12px] text-[var(--text-muted)]">
                                {u.phonetic}
                              </span>
                            )}
                          </div>
                          <p className="text-[13px] text-[var(--text-primary)]">{u.meaning}</p>
                          <p className="text-[12.5px] text-[var(--text-secondary)] italic">
                            “{u.example}”
                          </p>
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                          <button
                            type="button"
                            onClick={() => void handleSaveWord(u)}
                            disabled={saved || isSaving}
                            className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full px-3.5 text-[12px] font-semibold cursor-pointer press-tactile ${
                              saved
                                ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald-text)] border border-[var(--accent-emerald-text)]/35'
                                : 'bg-[var(--accent-soft)] hover:bg-[var(--accent-primary)]/30 text-[var(--text-primary)] border border-[var(--accent-text)]/40'
                            }`}
                          >
                            {saved ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                {isJa ? '保存済み' : 'Saved'}
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="w-3.5 h-3.5" />
                                {isSaving
                                  ? isJa
                                    ? '保存中…'
                                    : 'Saving…'
                                  : isJa
                                  ? 'マイ辞書に保存'
                                  : 'Save to Dictionary'}
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void playTts(u.upgraded)}
                            className="inline-flex items-center gap-1 min-h-[36px] rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-3 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer press-tactile"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>
                              {playingText === u.upgraded
                                ? isJa
                                  ? '再生中…'
                                  : 'Playing…'
                                : isJa
                                ? '再生'
                                : 'Play'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[13.5px] text-[var(--text-secondary)]">
                  {isJa
                    ? '今回の発話には自然な語彙が使われています。'
                    : 'Your word choices were natural — no direct upgrades flagged.'}
                </p>
              )}
            </div>
          )}

          {/* DEDICATED CONTENT TAB (completes 6-card -> 6-tab mental model!) */}
          {activeTab === 'content' && (
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-5">
              <div>
                <div className="text-[12px] font-semibold text-[var(--text-muted)] mb-1">
                  {isJa ? 'トピックへの適合度' : 'Topic Relevance'}
                </div>
                <p className="text-[14.5px] text-[var(--text-primary)] leading-relaxed">
                  {report.content_details.relevance}
                </p>
              </div>

              <div className="rounded-2xl bg-[var(--bg-surface-inset)] p-5 space-y-3 border border-[var(--accent-text)]/25">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[var(--accent-teal)]" />
                    <span className="text-[13.5px] font-bold text-[var(--text-primary)]">
                      {isJa ? '模範解答（ネイティブ / N1）' : 'Model IELTS Band 8.5 Answer'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void playTts(report.content_details.model_answer)}
                    className="inline-flex items-center gap-1.5 min-h-[36px] rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-4 text-[12px] font-semibold text-white cursor-pointer press-tactile"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>
                      {playingText === report.content_details.model_answer
                        ? isJa
                          ? '再生中…'
                          : 'Playing…'
                        : isJa
                        ? '音声を聴く'
                        : 'Play Native Audio'}
                    </span>
                  </button>
                </div>
                <p className="text-[14.5px] leading-[1.78] text-[var(--text-primary)]">
                  {report.content_details.model_answer}
                </p>
                {report.content_details.model_answer_translation && (
                  <p className="text-[13px] text-[var(--text-secondary)] pt-2.5 border-t border-[var(--border-hairline)]">
                    {report.content_details.model_answer_translation}
                  </p>
                )}
              </div>

              {report.content_details.tips?.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--text-primary)]">
                    <Lightbulb className="w-4 h-4 text-[var(--accent-amber-text)]" />
                    <span>{isJa ? '次回さらに伸ばすヒント' : 'Tips to Level Up'}</span>
                  </div>
                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {report.content_details.tips.map((tip, idx) => (
                      <li
                        key={idx}
                        className="rounded-xl bg-[var(--bg-surface-inset)] px-4 py-3 text-[13px] text-[var(--text-secondary)] leading-relaxed"
                      >
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* EMOTIONS TAB (uses real recording duration on X-axis!) */}
          {activeTab === 'emotions' && (
            <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] font-medium text-[var(--text-muted)] mb-1">
                    {isJa ? '主な感情トーン' : 'Primary Tone'}
                  </div>
                  <span className="inline-flex items-center rounded-full bg-[var(--accent-amber-soft)] border border-[var(--accent-amber-text)]/45 px-4 py-1.5 text-[14px] font-bold text-[var(--accent-amber-text)] capitalize">
                    {report.emotion_details.primary_emotion}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-[12px] font-medium text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#22c55e]" />
                    {isJa ? 'ポジティブ' : 'Positive'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#f59e0b]" />
                    {isJa ? 'ニュートラル' : 'Neutral'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#ef4444]" />
                    {isJa ? 'ネガティブ' : 'Negative'}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex w-full h-11 rounded-2xl overflow-hidden gap-1 bg-[var(--bg-surface-inset)] p-1">
                  {timeline.map((seg, i) => {
                    const flexGrow = Math.max(0.5, seg.end_sec - seg.start_sec);
                    const colorCls =
                      seg.sentiment === 'positive'
                        ? 'bg-[#22c55e]'
                        : seg.sentiment === 'negative'
                        ? 'bg-[#ef4444]'
                        : 'bg-[#f59e0b]';
                    return (
                      <div
                        key={i}
                        style={{ flexGrow }}
                        title={`${seg.start_sec}s–${seg.end_sec}s: ${seg.sentiment}`}
                        className={`h-full rounded-lg opacity-90 ${colorCls}`}
                      />
                    );
                  })}
                </div>
                <div className="flex justify-between text-[11.5px] font-semibold text-[var(--text-muted)] tabular-nums px-1">
                  <span>0s</span>
                  <span>{Math.round(totalTimelineSec / 2)}s</span>
                  <span>{totalTimelineSec}s</span>
                </div>
              </div>

              <div>
                <div className="text-[13px] font-bold text-[var(--text-primary)] mb-2.5">
                  {isJa ? '感情ワード一覧' : 'Sentimental Words'}
                </div>
                <div className="rounded-2xl bg-[var(--bg-surface-inset)] overflow-hidden">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-[var(--border-hairline)] text-[11.5px] text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">{isJa ? '単語' : 'Word'}</th>
                        <th className="py-2.5 px-4 font-semibold">{isJa ? 'トーン' : 'Tone'}</th>
                        <th className="py-2.5 px-4 font-semibold text-right">
                          {isJa ? '回数' : 'Count'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {report.emotion_details.sentimental_words.length > 0 ? (
                        report.emotion_details.sentimental_words.map((sw, i) => (
                          <tr key={`${sw.word}-${i}`}>
                            <td className="py-2.5 px-4 font-semibold text-[var(--text-primary)]">
                              {sw.word}
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold capitalize ${
                                  sw.sentiment === 'positive'
                                    ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald-text)]'
                                    : sw.sentiment === 'negative'
                                    ? 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]'
                                    : 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber-text)]'
                                }`}
                              >
                                {sw.sentiment}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                              {sw.count}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={3} className="py-4 px-4 text-center text-[var(--text-muted)]">
                            {isJa
                              ? '強い感情を示す語は検出されませんでした。'
                              : 'No strong sentiment markers detected.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </section>

      <AnimatePresence>
        {drillWords && (
          <PronunciationDrillModal
            words={drillWords}
            language={report.language}
            onClose={() => setDrillWords(null)}
            onComplete={(avg) =>
              setDrillResultNote(
                isJa
                  ? `発音ドリル完了！録音平均スコア: ${avg}%`
                  : `Pronunciation drill finished — average recorded score: ${avg}%`
              )
            }
          />
        )}
      </AnimatePresence>
    </div>
  );
};
