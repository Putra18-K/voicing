import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Volume2, Mic, Square, ArrowRight, CheckCircle2, RotateCcw } from 'lucide-react';
import type { Language, PronunciationWord } from '../../lib/types';
import { api } from '../../lib/api';
import { createSpeechRecorder, stopTts } from '../../lib/audioEngine';
import { MOTION, backdropFade, modalSurface } from '../../lib/motion';

interface PronunciationDrillModalProps {
  words: PronunciationWord[];
  language: Language;
  onClose: () => void;
  onComplete?: (avgScore: number) => void;
}

function renderHighlightedSentence(sentence: string, target: string) {
  if (!target) return sentence;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = sentence.split(regex);
  return parts.map((part, i) =>
    part.toLowerCase() === target.toLowerCase() ? (
      <span
        key={i}
        className="inline-block rounded-lg bg-amber-500/20 text-[var(--accent-amber-text)] border border-[var(--accent-amber-text)]/40 px-2 py-0.5 font-semibold mx-0.5"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

/**
 * Deduplicates reading vs phonetic so Japanese cards never print kana twice.
 */
function formatPhoneticLine(word: PronunciationWord): string {
  const reading = (word.reading || '').trim();
  const phonetic = (word.phonetic || '').trim();
  if (reading && phonetic) {
    if (phonetic.toLowerCase().includes(reading.toLowerCase())) return phonetic;
    if (reading.toLowerCase().includes(phonetic.toLowerCase())) return reading;
    return `${reading} · ${phonetic}`;
  }
  return reading || phonetic;
}

export const PronunciationDrillModal: React.FC<PronunciationDrillModalProps> = ({
  words,
  language,
  onClose,
  onComplete,
}) => {
  const isJa = language === 'ja';
  const [index, setIndex] = useState(0);
  const [scores, setScores] = useState<Record<number, number>>({});
  const [currentScore, setCurrentScore] = useState<number | null>(words[0]?.score ?? null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [phonemeTip, setPhonemeTip] = useState(words[0]?.tip || '');
  const [heardText, setHeardText] = useState('');
  const [recording, setRecording] = useState(false);
  const [checking, setChecking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [done, setDone] = useState(false);

  const recorderRef = useRef<ReturnType<typeof createSpeechRecorder> | null>(null);
  const checkingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const current = words[index];
  const progressPct = done ? 100 : words.length ? ((index + 0.5) / words.length) * 100 : 100;

  useEffect(() => {
    setCurrentScore(scores[index] ?? words[index]?.score ?? null);
    setFeedback('');
    setErrorMsg('');
    setPhonemeTip(words[index]?.tip || '');
    setHeardText('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      recorderRef.current?.cancel();
      audioRef.current?.pause();
      stopTts();
    };
  }, [onClose]);

  if (!current && !done) return null;

  const playNative = async (slow = false) => {
    if (!current || playing) return;
    stopTts();
    setPlaying(true);
    try {
      const blob = await api.fetchTtsBlob(
        current.word,
        language,
        undefined,
        slow ? '-15%' : undefined
      );
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPlaying(false);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPlaying(false);
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(current.word);
        utter.lang = isJa ? 'ja-JP' : 'en-US';
        utter.rate = slow ? 0.72 : 0.95;
        utter.onend = () => setPlaying(false);
        utter.onerror = () => setPlaying(false);
        window.speechSynthesis.speak(utter);
      } else {
        setPlaying(false);
      }
    }
  };

  const startRecording = async () => {
    if (!current || recording || checking || checkingRef.current) return;
    stopTts();
    audioRef.current?.pause();
    setPlaying(false);
    setFeedback('');
    setErrorMsg('');
    setHeardText('');

    const rec = createSpeechRecorder(language, {
      onError: () =>
        setErrorMsg(
          isJa
            ? 'マイクの使用が許可されていません。ブラウザの設定を確認してください。'
            : 'Microphone permission denied. Allow mic access to record this word.'
        ),
    });
    recorderRef.current = rec;
    try {
      await rec.start();
      setRecording(true);
    } catch {
      recorderRef.current = null;
    }
  };

  const stopRecording = async () => {
    if (!recorderRef.current || !current || checkingRef.current) return;
    checkingRef.current = true;
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    setChecking(true);
    setErrorMsg('');
    try {
      const result = await rec.stop();
      const res = await api.checkPronunciation({
        audio: result.blob,
        targetWord: current.word,
        targetSentence: current.sentence,
        language,
        transcriptHint: result.transcriptHint,
      });
      setCurrentScore(res.score);
      setScores((prev) => ({ ...prev, [index]: res.score }));
      setFeedback(res.feedback);
      setPhonemeTip(res.phoneme_tip || current.tip);
      setHeardText(res.heard_text);
    } catch (err) {
      // Honest failure — never fabricate a fake 76% score
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
          ? '採点サーバーに接続できませんでした。もう一度お試しください。'
          : 'Could not reach the pronunciation scorer. Please tap to try again.'
      );
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };

  const recordedValues = Object.values(scores);
  const avgRecordedScore =
    recordedValues.length > 0
      ? Math.round(recordedValues.reduce((a, b) => a + b, 0) / recordedValues.length)
      : null;

  const handleNext = () => {
    if (index + 1 < words.length) {
      setIndex((i) => i + 1);
    } else {
      setDone(true);
      if (avgRecordedScore !== null) {
        onComplete?.(avgRecordedScore);
      }
    }
  };

  const scoreColor =
    currentScore === null
      ? 'text-[var(--text-muted)]'
      : currentScore >= 75
      ? 'text-[var(--accent-emerald-text)]'
      : currentScore >= 50
      ? 'text-[var(--accent-amber-text)]'
      : 'text-[var(--accent-coral-text)]';

  // Honest match indicator comparing target word vs heard_text (never arbitrary idx % 2 coloring!)
  const normalizedTarget = (current?.word || '').trim().toLowerCase();
  const normalizedHeard = heardText.trim().toLowerCase();
  const matchedWord =
    Boolean(normalizedHeard) &&
    (normalizedHeard.includes(normalizedTarget) ||
      (currentScore !== null && currentScore >= 75));

  return (
    <motion.div
      variants={backdropFade}
      initial="initial"
      animate="animate"
      exit="exit"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={isJa ? '発音ドリル' : 'Pronunciation drill'}
    >
      <motion.div
        variants={modalSurface}
        initial="initial"
        animate="animate"
        exit="exit"
        className="liquid-glass w-full max-w-[520px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px]"
      >
        {/* Amber Top Progress Header */}
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-3 mb-2.5">
            <div>
              <h2 className="text-[15.5px] font-bold text-[var(--text-primary)] leading-tight">
                {isJa ? '発音をトレーニングしよう' : "Let's improve pronunciation"}
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] tabular-nums mt-0.5">
                {done
                  ? isJa
                    ? 'ドリル完了'
                    : 'Drill Complete'
                  : isJa
                  ? `単語 ${index + 1} / ${words.length}`
                  : `Word ${index + 1} of ${words.length}`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={isJa ? '閉じる' : 'Close drill'}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.06] cursor-pointer press-tactile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <motion.div
              initial={false}
              animate={{ scaleX: progressPct / 100 }}
              transition={{ duration: MOTION.durations.calm, ease: MOTION.ease }}
              className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[var(--accent-amber)] to-amber-300"
            />
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {done ? (
            <div className="text-center py-6 space-y-4">
              <div
                className={`w-14 h-14 mx-auto rounded-full border flex items-center justify-center ${
                  avgRecordedScore === null
                    ? 'bg-white/[0.06] border-[var(--border-strong)]'
                    : 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)]/40'
                }`}
              >
                {avgRecordedScore === null ? (
                  <Mic className="w-6 h-6 text-[var(--text-muted)]" />
                ) : (
                  <CheckCircle2 className="w-7 h-7 text-[var(--accent-emerald-text)]" />
                )}
              </div>
              <div>
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {isJa ? '録音スコア平均' : 'Average Recorded Score'}
                </div>
                <div className="text-[44px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-1">
                  {avgRecordedScore !== null ? `${avgRecordedScore}%` : '—'}
                </div>
                <p className="text-[13.5px] text-[var(--text-secondary)] mt-1 max-w-sm mx-auto">
                  {avgRecordedScore === null
                    ? isJa
                      ? 'スキップしたため採点されませんでした。マイクをタップして練習しましょう。'
                      : 'All words were skipped — record your voice to receive real scores.'
                    : isJa
                    ? `${words.length} 語中 ${recordedValues.length} 語を採点しました。`
                    : `Scored ${recordedValues.length} of ${words.length} words from your voice.`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-7 py-2.5 text-[14px] font-semibold text-white cursor-pointer press-tactile"
              >
                <span>{isJa ? '閉じる' : 'Done'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-[16.5px] leading-relaxed text-[var(--text-primary)] font-medium text-center px-1">
                {renderHighlightedSentence(current.sentence, current.word)}
              </p>

              <div className="surface-card rounded-2xl p-5 text-center space-y-2">
                <div className="text-[12px] text-[var(--text-muted)]">
                  {isJa ? '声に出して読んでみましょう' : 'Read this word aloud'}
                </div>
                <div className="text-[34px] font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-tight">
                  {current.word}
                </div>
                <div className="text-[14px] text-[var(--accent-amber-text)] font-medium">
                  {formatPhoneticLine(current)}
                </div>

                {/* Honest Heard-vs-Target Status Chip (replaces fake alternating idx % 2 coloring) */}
                {heardText && (
                  <div className="pt-1 flex items-center justify-center">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold border ${
                        matchedWord
                          ? 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)]/40 text-[var(--accent-emerald-text)]'
                          : 'bg-[var(--accent-amber-soft)] border-[var(--accent-amber-text)]/45 text-[var(--accent-amber-text)]'
                      }`}
                    >
                      {isJa ? `認識: 「${heardText}」` : `Heard: “${heardText}”`}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void playNative(false)}
                    disabled={playing}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-full bg-[var(--bg-surface-elevated)] hover:bg-white/[0.1] border border-[var(--border-strong)] px-4 text-[12.5px] font-semibold text-[var(--text-primary)] cursor-pointer press-tactile disabled:opacity-60"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>
                      {playing
                        ? isJa
                          ? '再生中…'
                          : 'Playing…'
                        : isJa
                        ? 'お手本を聴く'
                        : 'Listen'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void playNative(true)}
                    disabled={playing}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-full bg-[var(--bg-surface-inset)] hover:bg-white/[0.06] border border-[var(--border-hairline)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer press-tactile disabled:opacity-60"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{isJa ? 'ゆっくり' : 'Slow'}</span>
                  </button>
                </div>

                {(phonemeTip || current.tip) && (
                  <p className="text-[12.5px] text-[var(--text-secondary)] pt-3 border-t border-[var(--border-hairline)] leading-relaxed">
                    {phonemeTip || current.tip}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 rounded-2xl bg-[var(--bg-surface-inset)] p-4">
                <div>
                  <div className={`text-[32px] font-bold tabular-nums leading-none ${scoreColor}`}>
                    {currentScore !== null ? `${currentScore}%` : '—'}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)] mt-1">
                    {currentScore !== null
                      ? isJa
                        ? '現在のスコア'
                        : 'Current score'
                      : isJa
                      ? '未録音'
                      : 'Not scored yet'}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={recording ? () => void stopRecording() : () => void startRecording()}
                  disabled={checking}
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] rounded-full px-6 py-2.5 text-[14px] font-semibold cursor-pointer press-tactile disabled:opacity-60 ${
                    recording
                      ? 'bg-[var(--accent-coral)] hover:bg-red-600 text-white'
                      : 'bg-[var(--accent-emerald)] hover:bg-emerald-600 text-white'
                  }`}
                >
                  {recording ? (
                    <>
                      <Square className="w-4 h-4 fill-current" />
                      <span>{isJa ? '停止' : 'Stop'}</span>
                    </>
                  ) : checking ? (
                    <span>{isJa ? '採点中…' : 'Scoring…'}</span>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      <span>{isJa ? 'タップして話す' : 'Tap to Speak'}</span>
                    </>
                  )}
                </button>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/40 px-4 py-2.5 text-[12.5px] text-red-200">
                  {errorMsg}
                </div>
              )}

              {feedback && (
                <div className="rounded-xl bg-[var(--bg-surface)] px-4 py-2.5 text-[12.5px] text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {isJa ? 'フィードバック: ' : 'Feedback: '}
                  </span>
                  {feedback}
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[36px] text-[12.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer transition-colors"
                >
                  {isJa ? 'スキップ' : 'Skip word'}
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-5 text-[13px] font-semibold text-white cursor-pointer press-tactile"
                >
                  <span>
                    {index + 1 < words.length
                      ? isJa
                        ? '次の単語'
                        : 'Next word'
                      : isJa
                      ? 'ドリルを終了'
                      : 'Finish drill'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
