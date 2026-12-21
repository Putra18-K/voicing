import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  X,
  Volume2,
  Mic,
  Square,
  CheckCircle2,
  ArrowRight,
  Languages,
  MessageSquare,
  RotateCcw,
  Lightbulb,
} from 'lucide-react';
import type { Language, UnitLesson } from '../../lib/types';
import { api } from '../../lib/api';
import { createSpeechRecorder, stopTts } from '../../lib/audioEngine';
import { MOTION, backdropFade, modalSurface } from '../../lib/motion';

interface LessonModalProps {
  lesson: UnitLesson;
  language: Language;
  onClose: () => void;
  onCompleted: (score: number) => void;
  onLaunchRoleplay: (scenarioId: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export const LessonModal: React.FC<LessonModalProps> = ({
  lesson,
  language,
  onClose,
  onCompleted,
  onLaunchRoleplay,
}) => {
  const isJa = language === 'ja';
  const coachAvatar = isJa ? '/assets/coach-yuki.jpg' : '/assets/coach-sarah-3d.jpg';
  const coachPhoto = isJa ? '/assets/coach-yuki.jpg' : '/assets/coach-sarah.jpg';

  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [readScore, setReadScore] = useState<number | null>(null);
  const [readFeedback, setReadFeedback] = useState('');
  const [readError, setReadError] = useState('');
  const [heardText, setHeardText] = useState('');

  // Grammar states
  const questions = lesson.questions || [];
  const [qIndex, setQIndex] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [grammarDone, setGrammarDone] = useState(false);

  // Pronunciation drill states — only records real mic attempts (zero fake fallback scores)
  const drillWords = lesson.pronunciation_words || [];
  const [wIndex, setWIndex] = useState(0);
  const [wordScores, setWordScores] = useState<Record<number, number>>({});
  const [drillDone, setDrillDone] = useState(false);

  const recorderRef = useRef<ReturnType<typeof createSpeechRecorder> | null>(null);
  const submittingRef = useRef(false);
  const pendingTargetRef = useRef<{
    targetWord: string;
    targetSentence: string;
    onScored: (score: number, fb: string, heard: string) => void;
  } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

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

  const playNative = async (text: string, slow = false) => {
    if (!text || playing) return;
    stopTts();
    setPlaying(true);
    try {
      const blob = await api.fetchTtsBlob(
        text,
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
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = isJa ? 'ja-JP' : 'en-US';
        utter.rate = slow ? 0.72 : 0.96;
        utter.onend = () => setPlaying(false);
        utter.onerror = () => setPlaying(false);
        window.speechSynthesis.speak(utter);
      } else {
        setPlaying(false);
      }
    }
  };

  const startRec = async (
    targetWord: string,
    targetSentence: string,
    onScored: (score: number, fb: string, heard: string) => void
  ) => {
    if (recording || checking || submittingRef.current) return;
    stopTts();
    audioRef.current?.pause();
    setPlaying(false);
    setReadFeedback('');
    setReadError('');
    pendingTargetRef.current = { targetWord, targetSentence, onScored };

    const rec = createSpeechRecorder(language, {
      onError: () =>
        setReadError(
          isJa
            ? 'マイクへのアクセスが拒否されました。ブラウザの設定を確認してください。'
            : 'Microphone access was blocked. Allow mic permission and try again.'
        ),
    });
    recorderRef.current = rec;
    try {
      await rec.start();
      setRecording(true);
    } catch {
      recorderRef.current = null;
      pendingTargetRef.current = null;
    }
  };

  const stopRec = async () => {
    const rec = recorderRef.current;
    const pending = pendingTargetRef.current;
    recorderRef.current = null;
    pendingTargetRef.current = null;
    setRecording(false);
    if (!rec || !pending || submittingRef.current) return;

    submittingRef.current = true;
    setChecking(true);
    setReadError('');
    try {
      const recorded = await rec.stop();
      const res = await api.checkPronunciation({
        audio: recorded.blob,
        targetWord: pending.targetWord,
        targetSentence: pending.targetSentence,
        language,
        transcriptHint: recorded.transcriptHint,
      });
      pending.onScored(res.score, res.feedback, res.heard_text);
    } catch (err) {
      // Honest failure — never fabricate a fake 80% pass score
      setReadError(
        err instanceof Error
          ? err.message
          : isJa
          ? '採点サーバーに接続できませんでした。もう一度録音してください。'
          : 'Could not reach the pronunciation scorer. Please retry.'
      );
    } finally {
      submittingRef.current = false;
      setChecking(false);
    }
  };

  let progressRatio = 0.5;
  if (lesson.type === 'grammar') {
    progressRatio = grammarDone ? 1 : (qIndex + 1) / Math.max(1, questions.length);
  } else if (lesson.type === 'pronunciation') {
    progressRatio = drillDone ? 1 : (wIndex + 1) / Math.max(1, drillWords.length);
  } else {
    progressRatio = readScore !== null ? 1 : 0.45;
  }

  const currentQ = questions[qIndex];
  const currentWord = drillWords[wIndex];

  const handleGrammarAnswer = (optIdx: number) => {
    if (selectedOpt !== null || !currentQ) return;
    setSelectedOpt(optIdx);
    if (optIdx === currentQ.correct_index) {
      setCorrectCount((c) => c + 1);
    }
  };

  const handleGrammarNext = () => {
    if (qIndex + 1 < questions.length) {
      setQIndex((i) => i + 1);
      setSelectedOpt(null);
    } else {
      setGrammarDone(true);
      const pct = Math.round((correctCount / Math.max(1, questions.length)) * 100);
      onCompleted(pct);
    }
  };

  const scoredValues = Object.values(wordScores);
  const scoredPronAvg =
    scoredValues.length > 0
      ? Math.round(scoredValues.reduce((a, b) => a + b, 0) / scoredValues.length)
      : null;

  const handleDrillNext = () => {
    if (wIndex + 1 < drillWords.length) {
      setWIndex((i) => i + 1);
      setReadFeedback('');
      setReadError('');
      setHeardText('');
    } else {
      setDrillDone(true);
      // Never submit a fabricated 78% if user skipped every word
      if (scoredPronAvg !== null) {
        onCompleted(scoredPronAvg);
      }
    }
  };

  const renderHighlightedWord = (sentence: string, target: string) => {
    if (!target) return sentence;
    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = sentence.split(new RegExp(`(${escaped})`, 'gi'));
    return parts.map((p, i) =>
      p.toLowerCase() === target.toLowerCase() ? (
        <span
          key={i}
          className="inline-block rounded-lg bg-amber-500/20 text-[var(--accent-amber-text)] border border-[var(--accent-amber-text)]/40 px-2 py-0.5 font-semibold mx-0.5"
        >
          {p}
        </span>
      ) : (
        <React.Fragment key={i}>{p}</React.Fragment>
      )
    );
  };

  return (
    <motion.div
      variants={backdropFade}
      initial="initial"
      animate="animate"
      exit="exit"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={lesson.title}
    >
      <motion.div
        variants={modalSurface}
        initial="initial"
        animate="animate"
        exit="exit"
        className="liquid-glass w-full max-w-[580px] max-h-[92dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] overflow-hidden"
      >
        {/* Header + Progress Bar */}
        <div className="px-5 pt-4 pb-3 border-b border-white/[0.1]">
          <div className="flex items-center justify-between gap-3 mb-2.5">
            <h2 className="text-[16px] font-bold text-white truncate">{lesson.title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={isJa ? '閉じる' : 'Close lesson'}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] cursor-pointer press-tactile shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
            <motion.div
              initial={false}
              animate={{ scaleX: progressRatio }}
              transition={{ duration: MOTION.durations.calm, ease: MOTION.ease }}
              className={`h-full w-full origin-left rounded-full ${
                lesson.type === 'pronunciation'
                  ? 'bg-gradient-to-r from-[#d97706] to-[#ffb340]'
                  : 'bg-gradient-to-r from-[#0974df] to-[#32d7c8]'
              }`}
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* GRAMMAR LESSON */}
          {lesson.type === 'grammar' && (
            <>
              {grammarDone || !currentQ ? (
                <div className="text-center py-8 space-y-4">
                  <div className="w-16 h-16 mx-auto rounded-full bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-text)]/40 flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8 text-[var(--accent-emerald-text)]" />
                  </div>
                  <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {isJa ? '文法スコア' : 'Grammar Score'}
                  </div>
                  <div className="text-[46px] font-bold text-[var(--text-primary)] tabular-nums leading-none">
                    {Math.round((correctCount / Math.max(1, questions.length)) * 100)}%
                  </div>
                  <p className="text-[14px] text-[var(--text-secondary)] tabular-nums">
                    {isJa
                      ? `${questions.length} 問中 ${correctCount} 問正解 · +${lesson.xp_reward} XP`
                      : `${correctCount} of ${questions.length} answers correct · +${lesson.xp_reward} XP`}
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-7 py-2.5 text-[14px] font-semibold text-white cursor-pointer press-tactile"
                  >
                    {isJa ? 'ロードマップに戻る' : 'Back to Roadmap'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-[12.5px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      {isJa
                        ? `問題 ${qIndex + 1} / ${questions.length}`
                        : `Question ${qIndex + 1} of ${questions.length}`}
                    </span>
                    <span className="text-[var(--accent-emerald-text)] font-semibold">
                      {isJa ? `${correctCount} 問正解` : `${correctCount} correct`}
                    </span>
                  </div>

                  {/* Sentence Prompt */}
                  <div className="surface-card rounded-2xl p-5 text-center space-y-2.5">
                    <p className="text-[19px] sm:text-[21px] font-semibold text-[var(--text-primary)] leading-relaxed">
                      {currentQ.prompt_before}{' '}
                      <span
                        className={`inline-block min-w-[78px] px-3 py-0.5 rounded-lg border-b-2 font-bold ${
                          selectedOpt === null
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-text)] text-[var(--accent-text)]'
                            : selectedOpt === currentQ.correct_index
                            ? 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)] text-[var(--accent-emerald-text)]'
                            : 'bg-[var(--accent-amber-soft)] border-[var(--accent-amber-text)] text-[var(--accent-amber-text)]'
                        }`}
                      >
                        {selectedOpt !== null ? currentQ.options[selectedOpt] : '______'}
                      </span>{' '}
                      {currentQ.prompt_after}
                    </p>
                    {currentQ.translation && (
                      <p className="text-[13px] text-[var(--text-secondary)]">
                        {currentQ.translation}
                      </p>
                    )}
                  </div>

                  <div className="flex justify-center">
                    <img
                      src={coachAvatar}
                      alt={isJa ? 'Coach Yuki' : 'Coach Sarah'}
                      className="w-20 h-20 rounded-full object-cover object-[center_20%] border-2 border-[var(--border-strong)] shadow-lg"
                    />
                  </div>

                  {/* Options */}
                  <div className="space-y-2.5">
                    {currentQ.options.map((opt, idx) => {
                      const isSelected = selectedOpt === idx;
                      const isCorrect = idx === currentQ.correct_index;
                      const revealed = selectedOpt !== null;
                      let stateCls =
                        'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:border-[var(--accent-text)]/60 text-[var(--text-primary)]';
                      if (revealed) {
                        if (isCorrect) {
                          stateCls =
                            'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)] text-emerald-100';
                        } else if (isSelected && !isCorrect) {
                          stateCls =
                            'bg-[var(--accent-amber-soft)] border-[var(--accent-amber-text)] text-amber-100';
                        } else {
                          stateCls =
                            'bg-[var(--bg-surface-inset)] border-[var(--border-hairline)] text-[var(--text-muted)] opacity-65';
                        }
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={revealed}
                          onClick={() => handleGrammarAnswer(idx)}
                          className={`w-full rounded-2xl border px-4 py-3.5 flex items-center gap-3.5 text-left cursor-pointer press-tactile disabled:cursor-default ${stateCls}`}
                        >
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center text-[12px] font-bold shrink-0 ${
                              revealed && isCorrect
                                ? 'bg-[var(--accent-emerald)] text-white'
                                : revealed && isSelected && !isCorrect
                                ? 'bg-[var(--accent-amber)] text-white'
                                : 'bg-white/[0.08] text-[var(--text-secondary)]'
                            }`}
                          >
                            {OPTION_LETTERS[idx] || idx + 1}
                          </span>
                          <span className="flex-1 text-[14.5px] font-semibold">{opt}</span>
                          {revealed && isCorrect && (
                            <CheckCircle2 className="w-5 h-5 text-[var(--accent-emerald-text)] shrink-0" />
                          )}
                          {revealed && isSelected && !isCorrect && (
                            <Lightbulb className="w-5 h-5 text-[var(--accent-amber-text)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Warm Encouraging Feedback Drawer */}
                  {selectedOpt !== null && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: MOTION.ease }}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        selectedOpt === currentQ.correct_index
                          ? 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)]/45'
                          : 'bg-[var(--accent-amber-soft)] border-[var(--accent-amber-text)]/45'
                      }`}
                    >
                      <div>
                        <div
                          className={`text-[13.5px] font-bold flex items-center gap-1.5 ${
                            selectedOpt === currentQ.correct_index
                              ? 'text-[var(--accent-emerald-text)]'
                              : 'text-[var(--accent-amber-text)]'
                          }`}
                        >
                          {selectedOpt === currentQ.correct_index ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              {isJa ? '正解です！ナイス！' : 'Spot on! Great job'}
                            </>
                          ) : (
                            <>
                              <Lightbulb className="w-4 h-4" />
                              {isJa ? '惜しい！ポイントを確認しよう' : "Almost! Let's check why"}
                            </>
                          )}
                        </div>
                        <p className="text-[13.5px] text-[var(--text-primary)] mt-1 leading-relaxed">
                          {selectedOpt !== currentQ.correct_index && (
                            <span className="font-semibold">
                              {isJa ? 'おすすめの答え: ' : 'Best answer: '}
                              <span className="underline">
                                {currentQ.options[currentQ.correct_index]}
                              </span>
                              .{' '}
                            </span>
                          )}
                          <span className="text-[var(--text-secondary)]">
                            {currentQ.explanation}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleGrammarNext}
                        className="w-full rounded-full bg-white text-[#0a0a0c] hover:bg-white/90 py-2.5 px-5 text-[13.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-tactile"
                      >
                        <span>
                          {qIndex + 1 < questions.length
                            ? isJa
                              ? '次の問題へ'
                              : 'Continue to next question'
                            : isJa
                            ? '結果を見る'
                            : 'See final score'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </motion.div>
                  )}
                </div>
              )}
            </>
          )}

          {/* PRONUNCIATION INLINE DRILL (flat single-layer surfaces, zero fake scores) */}
          {lesson.type === 'pronunciation' && (
            <>
              {drillDone || !currentWord ? (
                <div className="text-center py-8 space-y-4">
                  <div
                    className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center border ${
                      scoredPronAvg === null
                        ? 'bg-white/[0.06] border-[var(--border-strong)]'
                        : 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald-text)]/40'
                    }`}
                  >
                    {scoredPronAvg === null ? (
                      <Mic className="w-7 h-7 text-[var(--text-muted)]" />
                    ) : (
                      <CheckCircle2 className="w-8 h-8 text-[var(--accent-emerald-text)]" />
                    )}
                  </div>
                  <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                    {isJa ? '録音スコア平均' : 'Average Recorded Score'}
                  </div>
                  <div className="text-[44px] font-bold text-[var(--text-primary)] tabular-nums leading-none">
                    {scoredPronAvg !== null ? `${scoredPronAvg}%` : '—'}
                  </div>
                  <p className="text-[13.5px] text-[var(--text-secondary)] max-w-sm mx-auto">
                    {scoredPronAvg === null
                      ? isJa
                        ? '録音された単語がありません。マイクをタップすると採点されます。'
                        : 'No words were recorded yet — tap the mic next time to get a real score.'
                      : isJa
                      ? `${drillWords.length} 語中 ${scoredValues.length} 語を採点しました。`
                      : `Scored ${scoredValues.length} of ${drillWords.length} words from your voice.`}
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-7 py-2.5 text-[14px] font-semibold text-white cursor-pointer press-tactile"
                  >
                    {isJa ? '閉じる' : 'Done'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-[16.5px] leading-relaxed text-[var(--text-primary)] text-center px-2">
                    {renderHighlightedWord(currentWord.sentence, currentWord.word)}
                  </p>

                  <div className="surface-card rounded-2xl p-5 text-center space-y-2">
                    <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
                      {isJa
                        ? `単語 ${wIndex + 1} / ${drillWords.length}`
                        : `Word ${wIndex + 1} of ${drillWords.length}`}
                    </div>
                    <div className="text-[36px] font-bold text-[var(--text-primary)] leading-tight">
                      {currentWord.word}
                    </div>
                    <div className="text-[14px] text-[var(--accent-amber-text)]">
                      {currentWord.reading &&
                      currentWord.phonetic &&
                      !currentWord.phonetic.includes(currentWord.reading)
                        ? `${currentWord.reading} · ${currentWord.phonetic}`
                        : currentWord.phonetic || currentWord.reading}
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => void playNative(currentWord.word, false)}
                        disabled={playing}
                        className="inline-flex items-center gap-1.5 min-h-[38px] rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] px-4 text-[12.5px] font-semibold cursor-pointer press-tactile disabled:opacity-60"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        <span>
                          {playing
                            ? isJa
                              ? '再生中…'
                              : 'Playing…'
                            : isJa
                            ? 'お手本'
                            : 'Listen'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void playNative(currentWord.word, true)}
                        disabled={playing}
                        className="inline-flex items-center gap-1 min-h-[38px] rounded-full bg-[var(--bg-surface-inset)] border border-[var(--border-hairline)] px-3.5 text-[12px] text-[var(--text-secondary)] cursor-pointer press-tactile disabled:opacity-60"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{isJa ? 'ゆっくり' : 'Slow'}</span>
                      </button>
                    </div>
                    <p className="text-[12.5px] text-[var(--text-secondary)] pt-3 border-t border-[var(--border-hairline)] leading-relaxed">
                      {currentWord.tip}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-2xl bg-[var(--bg-surface-inset)] p-4">
                    <div>
                      <div
                        className={`text-[30px] font-bold tabular-nums leading-none ${
                          wordScores[wIndex] === undefined
                            ? 'text-[var(--text-muted)]'
                            : wordScores[wIndex] >= 75
                            ? 'text-[var(--accent-emerald-text)]'
                            : 'text-[var(--accent-amber-text)]'
                        }`}
                      >
                        {wordScores[wIndex] !== undefined ? `${wordScores[wIndex]}%` : '—'}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)] mt-1">
                        {wordScores[wIndex] !== undefined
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
                      disabled={checking}
                      onClick={() =>
                        recording
                          ? void stopRec()
                          : void startRec(
                              currentWord.word,
                              currentWord.sentence,
                              (score, fb, heard) => {
                                setWordScores((prev) => ({ ...prev, [wIndex]: score }));
                                setReadFeedback(fb);
                                setHeardText(heard);
                              }
                            )
                      }
                      className={`inline-flex items-center gap-2 min-h-[44px] rounded-full px-6 py-2.5 text-[14px] font-semibold cursor-pointer press-tactile disabled:opacity-60 ${
                        recording
                          ? 'bg-[var(--accent-coral)] text-white'
                          : 'bg-[var(--accent-emerald)] hover:bg-emerald-600 text-white'
                      }`}
                    >
                      {recording ? (
                        <>
                          <Square className="w-4 h-4 fill-current" />
                          {isJa ? '停止' : 'Stop'}
                        </>
                      ) : checking ? (
                        isJa ? '採点中…' : 'Scoring…'
                      ) : (
                        <>
                          <Mic className="w-4 h-4" />
                          {isJa ? 'タップして話す' : 'Tap to Speak'}
                        </>
                      )}
                    </button>
                  </div>

                  {readError && (
                    <div className="rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/40 px-4 py-2.5 text-[12.5px] text-red-200">
                      {readError}
                    </div>
                  )}

                  {readFeedback && (
                    <div className="rounded-xl bg-[var(--bg-surface)] px-4 py-2.5 text-[12.5px] text-[var(--text-secondary)]">
                      {readFeedback}
                      {heardText && (
                        <span className="block text-[11.5px] text-[var(--text-muted)] mt-0.5">
                          {isJa ? `認識結果: 「${heardText}」` : `Heard: “${heardText}”`}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[12px] text-[var(--text-muted)]">
                      {wordScores[wIndex] === undefined
                        ? isJa
                          ? 'スキップ時は採点されません'
                          : 'Skipped words are not scored'
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={handleDrillNext}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-5 py-2 text-[13.5px] font-semibold text-white cursor-pointer press-tactile"
                    >
                      <span>
                        {wIndex + 1 < drillWords.length
                          ? isJa
                            ? '次の単語'
                            : 'Next word'
                          : isJa
                          ? 'レッスンを終了'
                          : 'Finish lesson'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* INTRO & READING LESSON — crisp uncropped square avatar beside title/audio */}
          {(lesson.type === 'intro' || lesson.type === 'reading') && (
            <div className="space-y-5">
              <div className="flex items-center gap-4 surface-card rounded-2xl p-4">
                <img
                  src={coachPhoto}
                  alt={isJa ? 'Coach Yuki' : 'Coach Sarah'}
                  className="w-20 h-20 rounded-2xl object-cover object-top border border-[var(--border-strong)] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-medium text-[var(--text-muted)]">
                    {isJa ? 'Coach Yuki' : 'Coach Sarah'}
                  </div>
                  <div className="text-[15px] font-bold text-[var(--text-primary)] leading-snug mt-0.5">
                    {lesson.subtitle}
                  </div>
                  <button
                    type="button"
                    onClick={() => void playNative(lesson.script_text || lesson.subtitle)}
                    disabled={playing}
                    className="mt-2.5 inline-flex items-center gap-1.5 min-h-[36px] rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-4 text-[12.5px] font-semibold text-white cursor-pointer press-tactile disabled:opacity-60"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>
                      {playing
                        ? isJa
                          ? '再生中…'
                          : 'Playing…'
                        : isJa
                        ? '音声を聴く'
                        : 'Play Audio'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="surface-card rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--text-muted)]">
                    {isJa ? '音読スクリプト' : 'Read Aloud Script'}
                  </span>
                  {lesson.translation && (
                    <button
                      type="button"
                      onClick={() => setShowTranslation((v) => !v)}
                      className="inline-flex items-center gap-1 min-h-[32px] rounded-full bg-white/[0.06] hover:bg-white/[0.1] px-3 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer press-tactile"
                    >
                      <Languages className="w-3.5 h-3.5" />
                      <span>
                        {showTranslation
                          ? isJa
                            ? '訳を隠す'
                            : 'Hide translation'
                          : isJa
                          ? '訳を表示'
                          : 'Show translation'}
                      </span>
                    </button>
                  )}
                </div>
                <p className="text-[16.5px] leading-[1.7] text-[var(--text-primary)] font-medium">
                  {lesson.script_text || lesson.subtitle}
                </p>
                {showTranslation && lesson.translation && (
                  <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)] pt-3 border-t border-[var(--border-hairline)] whitespace-pre-line">
                    {lesson.translation}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[var(--bg-surface-inset)] p-4">
                <div>
                  <div className="text-[12px] text-[var(--text-muted)]">
                    {isJa ? '音読スコア' : 'Read Aloud Score'}
                  </div>
                  <div
                    className={`text-[28px] font-bold tabular-nums leading-tight ${
                      readScore === null
                        ? 'text-[var(--text-muted)]'
                        : readScore >= 75
                        ? 'text-[var(--accent-emerald-text)]'
                        : 'text-[var(--accent-amber-text)]'
                    }`}
                  >
                    {readScore !== null ? `${readScore}%` : '—'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => {
                      const fullScript = (lesson.script_text || lesson.subtitle).trim();
                      if (recording) {
                        void stopRec();
                      } else {
                        // Send the full script for honest pronunciation scoring (not just first 3 words)
                        void startRec(fullScript, fullScript, (score, fb, heard) => {
                          setReadScore(score);
                          setReadFeedback(fb);
                          setHeardText(heard);
                        });
                      }
                    }}
                    className={`inline-flex items-center gap-2 min-h-[42px] rounded-full px-5 text-[13.5px] font-semibold cursor-pointer press-tactile disabled:opacity-60 ${
                      recording
                        ? 'bg-[var(--accent-coral)] text-white'
                        : 'bg-[var(--accent-emerald)] hover:bg-emerald-600 text-white'
                    }`}
                  >
                    {recording ? (
                      <>
                        <Square className="w-4 h-4 fill-current" />
                        {isJa ? '停止' : 'Stop'}
                      </>
                    ) : checking ? (
                      isJa ? '採点中…' : 'Scoring…'
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        {isJa ? '音読する' : 'Read Aloud'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      // Honest score: 0 when user only read silently without recording (never fake 88%)
                      onCompleted(readScore ?? 0);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[42px] rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-5 text-[13.5px] font-semibold text-white cursor-pointer press-tactile"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {readScore !== null
                        ? isJa
                          ? `完了 +${lesson.xp_reward} XP`
                          : `Complete +${lesson.xp_reward} XP`
                        : isJa
                        ? `読み終わって完了 (+${lesson.xp_reward} XP)`
                        : `Complete Reading (+${lesson.xp_reward} XP)`}
                    </span>
                  </button>
                </div>
              </div>

              {readError && (
                <div className="rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/40 px-4 py-2.5 text-[12.5px] text-red-200">
                  {readError}
                </div>
              )}

              {readFeedback && (
                <div className="rounded-xl bg-[var(--bg-surface)] px-4 py-2.5 text-[12.5px] text-[var(--text-secondary)]">
                  {readFeedback}
                  {heardText && (
                    <span className="block text-[11.5px] text-[var(--text-muted)] mt-0.5">
                      {isJa ? `認識結果: 「${heardText}」` : `Heard: “${heardText}”`}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ROLEPLAY HANDOFF */}
          {lesson.type === 'roleplay' && (
            <div className="text-center py-6 space-y-5">
              <img
                src={coachPhoto}
                alt={isJa ? 'Coach Yuki' : 'Coach Sarah'}
                className="w-24 h-24 mx-auto rounded-full object-cover object-top border-2 border-[var(--accent-text)]/50"
              />
              <div>
                <h3 className="text-[20px] font-bold text-[var(--text-primary)]">{lesson.title}</h3>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1 max-w-md mx-auto">
                  {lesson.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLaunchRoleplay(lesson.scenario_id || '');
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-7 py-3 text-[14.5px] font-semibold text-white cursor-pointer press-tactile"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{isJa ? 'ロールプレイを始める' : 'Start Roleplay'}</span>
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
