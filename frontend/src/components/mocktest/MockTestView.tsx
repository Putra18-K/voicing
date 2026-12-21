import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Mic,
  Square,
  Volume2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { createSpeechRecorder, playTts, stopTts } from '../../lib/audioEngine';
import { backdropFade, modalSurface, MOTION } from '../../lib/motion';
import type { Language, MockTest, MockTestPart, SpeechReport } from '../../lib/types';

function stripPartPrefix(title: string): string {
  return title.replace(/^(Part|パート)\s*\d+\s*[:：\-—]\s*/i, '').trim();
}

interface MockTestViewProps {
  mockTests: MockTest[];
  language: Language;
  onReportReady: (report: SpeechReport) => void;
}

interface AnswerRecord {
  part_number: number;
  question: string;
  answer: string;
}

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function BandArcGauge({
  band,
  jlpt,
  isJa,
}: {
  band: number;
  jlpt?: string | null;
  isJa: boolean;
}) {
  const clamped = Math.max(3, Math.min(9, band));
  const ratio = (clamped - 3) / 6;
  const r = 84;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex flex-col items-center">
        <svg width="220" height="128" viewBox="0 0 220 128" aria-label={`Score ${isJa && jlpt ? jlpt : band}`}>
          <path
            d="M 26 112 A 84 84 0 0 1 194 112"
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <motion.path
            d="M 26 112 A 84 84 0 0 1 194 112"
            fill="none"
            stroke="#32d7c8"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={{ duration: 0.7, ease: MOTION.ease }}
          />
        </svg>
        <div className="absolute bottom-2 flex flex-col items-center">
          <span className="text-[11px] font-semibold tracking-wider text-[#32d7c8] uppercase">
            {isJa && jlpt ? 'JLPT 推定' : 'Band Score'}
          </span>
          <span className="text-4xl font-bold tracking-tight text-white tabular-nums">
            {isJa && jlpt ? jlpt : band.toFixed(1)}
          </span>
        </div>
      </div>
      {isJa && jlpt && (
        <span className="mt-1 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
          Band目安 {band.toFixed(1)}
        </span>
      )}
    </div>
  );
}

function SubScoreRing({
  label,
  value,
  note,
  color,
  needsMic,
  isJa,
}: {
  label: string;
  value: number;
  note: string;
  color: string;
  needsMic?: boolean;
  isJa: boolean;
}) {
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(100, needsMic ? 0 : value)) / 100);
  return (
    <div
      className={`surface-card flex items-center justify-between gap-3 rounded-2xl p-4 ${
        needsMic ? 'opacity-75' : ''
      }`}
    >
      <div className="min-w-0">
        <div className="text-sm font-semibold text-white">{label}</div>
        <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
          {needsMic
            ? isJa
              ? 'マイク録音で評価されます。'
              : 'Record voice audio to score this metric.'
            : note}
        </p>
      </div>
      <div className="relative h-14 w-14 shrink-0">
        <svg width="56" height="56" viewBox="0 0 56 56" className="-rotate-90">
          <circle
            cx="28"
            cy="28"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.09)"
            strokeWidth="5"
            strokeDasharray={needsMic ? '4 4' : undefined}
          />
          {!needsMic && (
            <motion.circle
              cx="28"
              cy="28"
              r={r}
              fill="none"
              stroke={color}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={c}
              initial={{ strokeDashoffset: c }}
              animate={{ strokeDashoffset: offset }}
              transition={{ duration: 0.6, ease: MOTION.ease }}
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-white tabular-nums">
          {needsMic ? '—' : `${Math.round(value)}%`}
        </span>
      </div>
    </div>
  );
}

export const MockTestView: React.FC<MockTestViewProps> = ({
  mockTests,
  language,
  onReportReady,
}) => {
  const isJa = language === 'ja';
  const [activeTest, setActiveTest] = useState<MockTest | null>(null);
  const [partIdx, setPartIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);
  const [isPrepPhase, setIsPrepPhase] = useState(false);
  const [timeLeft, setTimeLeft] = useState(30);
  const [scratchpad, setScratchpad] = useState('');
  const [currentAnswer, setCurrentAnswer] = useState('');
  const [answerMap, setAnswerMap] = useState<Record<number, AnswerRecord>>({});
  const [recording, setRecording] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const [liveRms, setLiveRms] = useState(0);
  const [evaluating, setEvaluating] = useState(false);
  const [resultReport, setResultReport] = useState<SpeechReport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const startedAtRef = useRef<number>(Date.now());
  const recorderRef = useRef<ReturnType<typeof createSpeechRecorder> | null>(null);
  const submitLockRef = useRef(false);

  const currentPart: MockTestPart | null = activeTest ? activeTest.parts[partIdx] || null : null;
  const currentQuestion = currentPart ? currentPart.questions[qIdx] || null : null;
  const examinerAvatar = isJa ? '/assets/coach-yuki.jpg' : '/assets/coach-emma.jpg';
  const examinerName = isJa ? 'Yuki（試験官）' : 'Emma (IELTS Examiner)';

  const totalQuestions = useMemo(
    () => (activeTest ? activeTest.parts.reduce((acc, p) => acc + p.questions.length, 0) : 0),
    [activeTest]
  );

  const globalQuestionIdx = useMemo(() => {
    if (!activeTest) return 0;
    let idx = 0;
    for (let i = 0; i < partIdx; i++) {
      idx += activeTest.parts[i].questions.length;
    }
    return idx + qIdx;
  }, [activeTest, partIdx, qIdx]);

  const answeredCount = useMemo(
    () => Object.values(answerMap).filter((a) => a.answer.trim().length > 0).length,
    [answerMap]
  );

  useEffect(() => {
    if (!activeTest || resultReport || evaluating) return;
    const id = window.setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeTest, resultReport, evaluating]);

  useEffect(() => {
    if (!activeTest || !currentPart || resultReport) return;
    if (isPrepPhase && currentPart.cue_card_title) {
      playTts(`${currentPart.instructions}. ${currentPart.cue_card_title}`, language).catch(
        () => undefined
      );
    } else if (currentQuestion) {
      playTts(currentQuestion.text, language).catch(() => undefined);
    }
  }, [activeTest, partIdx, qIdx, isPrepPhase, currentPart, currentQuestion, language, resultReport]);

  useEffect(() => {
    if (!showExitConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowExitConfirm(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showExitConfirm]);

  useEffect(() => {
    return () => {
      stopTts();
      recorderRef.current?.cancel();
    };
  }, []);

  const startTest = (test: MockTest) => {
    setActiveTest(test);
    setPartIdx(0);
    setQIdx(0);
    setAnswerMap({});
    setCurrentAnswer('');
    setScratchpad('');
    setUsedVoice(false);
    setResultReport(null);
    setErrorMsg(null);
    setShowExitConfirm(false);
    startedAtRef.current = Date.now();

    const firstPart = test.parts[0];
    if (firstPart && firstPart.prep_seconds > 0) {
      setIsPrepPhase(true);
      setTimeLeft(firstPart.prep_seconds);
    } else {
      setIsPrepPhase(false);
      setTimeLeft(firstPart?.speak_seconds || 45);
    }
  };

  const requestExit = () => {
    if (answeredCount > 0 || currentAnswer.trim().length > 0) {
      setShowExitConfirm(true);
      return;
    }
    stopTts();
    recorderRef.current?.cancel();
    setActiveTest(null);
  };

  const confirmExit = () => {
    setShowExitConfirm(false);
    stopTts();
    recorderRef.current?.cancel();
    setActiveTest(null);
  };

  const toggleRecording = async () => {
    if (recording) {
      setRecording(false);
      setLiveRms(0);
      const rec = recorderRef.current;
      recorderRef.current = null;
      if (rec) {
        const res = await rec.stop();
        if (res.transcriptHint.trim()) {
          setUsedVoice(true);
          setCurrentAnswer((prev) =>
            prev.trim() ? `${prev.trim()} ${res.transcriptHint.trim()}` : res.transcriptHint.trim()
          );
        }
      }
      return;
    }

    stopTts();
    setErrorMsg(null);
    const rec = createSpeechRecorder(language, {
      onRms: setLiveRms,
      onTranscript: (t) => {
        if (t.trim()) {
          setUsedVoice(true);
          setCurrentAnswer(t);
        }
      },
      onError: (msg) => setErrorMsg(msg),
    });
    recorderRef.current = rec;
    try {
      await rec.start();
      setRecording(true);
    } catch {
      setRecording(false);
    }
  };

  const advance = async () => {
    if (!activeTest || !currentPart || !currentQuestion || submitLockRef.current) return;
    if (recording) await toggleRecording();

    if (isPrepPhase) {
      setIsPrepPhase(false);
      setTimeLeft(currentPart.speak_seconds || 90);
      return;
    }

    const trimmed = currentAnswer.trim();
    const nextMap: Record<number, AnswerRecord> = { ...answerMap };
    if (trimmed) {
      nextMap[globalQuestionIdx] = {
        part_number: currentPart.part_number,
        question: currentQuestion.text,
        answer: trimmed,
      };
    } else {
      delete nextMap[globalQuestionIdx];
    }
    setAnswerMap(nextMap);

    const isLastQuestion =
      partIdx + 1 === activeTest.parts.length && qIdx + 1 === currentPart.questions.length;

    if (!isLastQuestion) {
      setErrorMsg(null);
      if (qIdx + 1 < currentPart.questions.length) {
        const nextGlobal = globalQuestionIdx + 1;
        setQIdx(qIdx + 1);
        setCurrentAnswer(nextMap[nextGlobal]?.answer || '');
        setTimeLeft(currentPart.speak_seconds || 45);
        return;
      }

      const nextPart = activeTest.parts[partIdx + 1];
      const nextGlobal = globalQuestionIdx + 1;
      setPartIdx(partIdx + 1);
      setQIdx(0);
      setCurrentAnswer(nextMap[nextGlobal]?.answer || '');
      if (nextPart.prep_seconds > 0) {
        setIsPrepPhase(true);
        setTimeLeft(nextPart.prep_seconds);
      } else {
        setIsPrepPhase(false);
        setTimeLeft(nextPart.speak_seconds || 60);
      }
      return;
    }

    const validAnswers = Object.keys(nextMap)
      .map(Number)
      .sort((a, b) => a - b)
      .map((k) => nextMap[k])
      .filter((a) => a.answer.trim().length > 0);

    if (validAnswers.length === 0) {
      setErrorMsg(
        isJa
          ? '採点するには少なくとも1問以上に回答してください（音声またはテキスト入力）。'
          : 'Please record or type an answer to at least one question before finishing.'
      );
      return;
    }

    submitLockRef.current = true;
    setEvaluating(true);
    setErrorMsg(null);
    try {
      const durationSec = Math.max(30, Math.round((Date.now() - startedAtRef.current) / 1000));
      const report = await api.evaluateMockTest({
        language,
        test_id: activeTest.id,
        test_title: activeTest.title,
        duration_sec: durationSec,
        answers: validAnswers,
      });
      setResultReport(report);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? '模擬試験の評価に失敗しました。もう一度お試しください。'
            : 'Failed to evaluate mock test. Please retry.'
      );
    } finally {
      setEvaluating(false);
      submitLockRef.current = false;
    }
  };

  // =========================================================================
  // RESULT SUMMARY
  // =========================================================================
  if (resultReport) {
    const isTextMode =
      resultReport.input_mode === 'text' || (!usedVoice && resultReport.scores.pronunciation === 0);
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <div className="surface-card rounded-3xl p-6 text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#32d7c8]/15 px-3 py-1 text-xs font-semibold text-[#32d7c8] uppercase">
            <Award className="h-3.5 w-3.5" />
            {isJa ? '模擬試験 結果レポート' : 'Official-Style Mock Result'}
          </div>
          <h2 className="mt-2 text-2xl font-bold text-white">{activeTest?.title}</h2>
          <div className="mt-4">
            <BandArcGauge band={resultReport.band_score} jlpt={resultReport.jlpt_level} isJa={isJa} />
          </div>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {isJa
              ? `総合 ${resultReport.overall_score}% · CEFR ${resultReport.cefr_level} · +${resultReport.xp_earned} XP 獲得`
              : `Overall ${resultReport.overall_score}% · CEFR ${resultReport.cefr_level} · +${resultReport.xp_earned} XP earned`}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SubScoreRing
            label={isJa ? '発音' : 'Pronunciation'}
            value={resultReport.scores.pronunciation}
            note={resultReport.pronunciation_details.summary}
            color="#0a84ff"
            needsMic={isTextMode && resultReport.scores.pronunciation === 0}
            isJa={isJa}
          />
          <SubScoreRing
            label={isJa ? '語彙' : 'Vocabulary'}
            value={resultReport.scores.vocabulary}
            note={resultReport.vocabulary_details.summary}
            color="#32d7c8"
            isJa={isJa}
          />
          <SubScoreRing
            label={isJa ? '文法' : 'Grammar'}
            value={resultReport.scores.grammar}
            note={resultReport.grammar_details.summary}
            color="#30d158"
            isJa={isJa}
          />
          <SubScoreRing
            label={isJa ? '流暢さ' : 'Fluency'}
            value={resultReport.scores.fluency}
            note={resultReport.fluency_details.summary}
            color="#ff9f0a"
            needsMic={isTextMode && resultReport.scores.fluency === 0}
            isJa={isJa}
          />
        </div>

        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => onReportReady(resultReport)}
            className="press-tactile min-h-[44px] rounded-full bg-[#0974df] px-6 py-3 text-sm font-semibold text-white hover:bg-[#0066cc]"
          >
            {isJa ? '詳細レポートを開く' : 'Open Full Detailed Report'}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTest(null);
              setResultReport(null);
            }}
            className="press-tactile min-h-[44px] rounded-full border border-[var(--border-strong)] bg-[#161618] px-5 py-3 text-sm font-medium text-white hover:bg-[#1f1f22]"
          >
            {isJa ? '別の試験を受ける' : 'Take Another Test'}
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TEST SELECTOR
  // =========================================================================
  if (!activeTest) {
    return (
      <div className="flex flex-col gap-5">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            {isJa ? (
              <>
                JLPT &amp; ビジネス日本語 <span className="text-[#32d7c8]">模擬試験</span>
              </>
            ) : (
              <>
                IELTS Speaking <span className="text-[#32d7c8]">Mock Tests</span>
              </>
            )}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {isJa
              ? 'AI試験官の音声読み上げ・Part 2メモ帳・タイマー付きの本番形式3パート模擬試験。'
              : 'Full 3-part timed exam simulator with spoken AI examiner, Part 2 cue card prep notepad, and Band / JLPT evaluation.'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {mockTests.map((test) => (
            <div
              key={test.id}
              className="surface-card hover-lift flex flex-col justify-between rounded-2xl p-5"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full border border-[#32d7c8]/35 bg-[#32d7c8]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#32d7c8] uppercase">
                    {test.exam_type}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {test.duration_label}
                  </span>
                </div>

                <h3 className="mt-3 text-lg font-bold text-white">{test.title}</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{test.subtitle}</p>

                <div className="mt-4 space-y-1.5 border-t border-[var(--border-hairline)] pt-3">
                  {test.parts.map((part) => (
                    <div
                      key={part.part_number}
                      className="flex items-center justify-between text-xs text-[var(--text-secondary)]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#32d7c8]" />
                        <span className="truncate">
                          {isJa ? `パート${part.part_number}` : `Part ${part.part_number}`}:{' '}
                          {stripPartPrefix(part.title)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                        {part.questions.length}
                        {isJa ? '問' : 'q'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => startTest(test)}
                className="press-tactile mt-5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#0974df] py-2.5 text-sm font-semibold text-white hover:bg-[#0066cc]"
              >
                {isJa ? '模擬試験を始める' : 'Start Mock Exam'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE EXAM SIMULATOR
  // =========================================================================
  const isTimeUp = timeLeft === 0;
  const isLastQ =
    partIdx + 1 === activeTest.parts.length &&
    qIdx + 1 === (currentPart?.questions.length || 0);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={requestExit}
          className="press-tactile inline-flex min-h-[38px] items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          {isJa ? '試験を終了' : 'Exit Exam'}
        </button>

        <div className="liquid-glass inline-flex items-center gap-1 rounded-full p-1">
          {activeTest.parts.map((p, idx) => (
            <span
              key={p.part_number}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                idx === partIdx
                  ? 'liquid-glass-pill text-white'
                  : idx < partIdx
                    ? 'text-[#30d158]'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              {isJa ? `パート${p.part_number}` : `Part ${p.part_number}`}
            </span>
          ))}
        </div>

        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-sm font-semibold tabular-nums ${
            isTimeUp
              ? 'border-[#ff9f0a]/60 bg-[#ff9f0a]/22 text-amber-100'
              : 'border-[#ff9f0a]/35 bg-[#ff9f0a]/12 text-[#ffb340]'
          }`}
        >
          <Clock className="h-4 w-4" />
          {isTimeUp ? (isJa ? '時間終了' : "Time's up") : formatClock(timeLeft)}
        </div>
      </div>

      {/* Examiner Question Card */}
      {currentPart && (
        <div className="surface-card rounded-3xl p-6">
          <div className="flex items-center gap-3">
            <img
              src={examinerAvatar}
              alt={examinerName}
              className="h-12 w-12 rounded-full object-cover object-top ring-2 ring-[#32d7c8]/45"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold tracking-wide text-[#32d7c8] uppercase">
                {examinerName} · {isJa ? `パート${currentPart.part_number}` : `Part ${currentPart.part_number}`}:{' '}
                {stripPartPrefix(currentPart.title)}
              </div>
              <p className="text-xs text-[var(--text-muted)]">{currentPart.instructions}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                playTts(
                  isPrepPhase && currentPart.cue_card_title
                    ? currentPart.cue_card_title
                    : currentQuestion?.text || '',
                  language
                )
              }
              aria-label={isJa ? '質問をもう一度聞く' : 'Replay question audio'}
              className="press-tactile inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white hover:bg-[#0a84ff]/25"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>

          {currentPart.cue_card_title && (
            <div className="mt-4 rounded-2xl border border-[#32d7c8]/30 bg-[#32d7c8]/8 p-4">
              <div className="text-xs font-semibold text-[#32d7c8] uppercase">
                {isJa ? 'トピックカード' : 'Cue Card Topic'}
              </div>
              <p className="mt-1 text-base font-semibold text-white">
                {currentPart.cue_card_title}
              </p>
              {currentPart.cue_card_bullets && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--text-secondary)]">
                  {currentPart.cue_card_bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              )}

              {!isPrepPhase && scratchpad.trim() && (
                <div className="mt-3 rounded-xl border border-[#4da3ff]/25 bg-[#161618] p-3">
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-[#4da3ff] uppercase">
                    <FileText className="h-3 w-3" />
                    {isJa ? 'あなたの準備メモ' : 'Your Prep Notes'}
                  </div>
                  <p className="whitespace-pre-wrap text-xs text-white">{scratchpad}</p>
                </div>
              )}
            </div>
          )}

          {!isPrepPhase && currentQuestion && (
            <div className="mt-4">
              <div className="text-xs text-[var(--text-muted)] tabular-nums">
                {isJa
                  ? `質問 ${globalQuestionIdx + 1} / ${totalQuestions}`
                  : `Question ${globalQuestionIdx + 1} of ${totalQuestions}`}
              </div>
              <h3 className="mt-1 text-xl font-semibold leading-snug text-white">
                {currentQuestion.text}
              </h3>
              {currentQuestion.translation &&
                currentQuestion.translation.trim() !== currentQuestion.text.trim() && (
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">
                    {currentQuestion.translation}
                  </p>
                )}
            </div>
          )}
        </div>
      )}

      {/* Prep Scratchpad or Answer Recorder */}
      {isPrepPhase ? (
        <div className="surface-card rounded-2xl p-5">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#4da3ff] uppercase">
            <FileText className="h-4 w-4" />
            {isJa ? 'Part 2 準備メモ（任意）' : 'Part 2 Preparation Scratchpad (Optional)'}
          </div>
          <textarea
            rows={5}
            maxLength={1200}
            value={scratchpad}
            onChange={(e) => setScratchpad(e.target.value)}
            placeholder={
              isJa
                ? 'キーワードや話の構成、使いたい表現をメモしましょう…'
                : 'Jot down keywords, story outline, and linking phrases…'
            }
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] p-3 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
          />
          <button
            type="button"
            onClick={advance}
            className="press-tactile mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#0974df] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0066cc]"
          >
            {isJa ? 'スピーチを始める' : 'Start Speaking Answer'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="surface-card space-y-4 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={toggleRecording}
              className={`press-tactile inline-flex min-h-[44px] items-center gap-2.5 rounded-full px-5 py-2.5 text-sm font-semibold text-white ${
                recording
                  ? 'bg-[#ff453a] shadow-[0_6px_18px_rgba(255,69,58,0.4)]'
                  : 'bg-[#0974df] hover:bg-[#0066cc]'
              }`}
            >
              {recording ? (
                <>
                  <Square className="h-4 w-4 fill-current" />
                  {isJa ? '録音を停止' : 'Stop Recording'}
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" />
                  {isJa ? '音声で回答' : 'Record Answer'}
                </>
              )}
            </button>

            {recording && (
              <div className="flex h-6 items-center gap-1">
                {[0.4, 0.75, 1, 0.85, 0.55].map((m, i) => (
                  <span
                    key={i}
                    className="h-full w-1.5 origin-center rounded-full bg-[#30d158]"
                    style={{
                      transform: `scaleY(${Math.max(0.18, Math.min(1, liveRms * m * 1.6))})`,
                    }}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={evaluating}
              onClick={advance}
              className="press-tactile inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#32d7c8] px-5 py-2.5 text-sm font-semibold text-[#061413] hover:brightness-105 disabled:opacity-50"
            >
              {evaluating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isJa ? '採点中…' : 'Evaluating Exam…'}
                </>
              ) : isLastQ ? (
                isJa ? '完了してスコアを見る' : 'Finish & Get Score'
              ) : (
                <>
                  {currentAnswer.trim()
                    ? isJa
                      ? '次の質問へ'
                      : 'Next Question'
                    : isJa
                      ? 'スキップして次へ'
                      : 'Skip Question'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          <textarea
            rows={4}
            maxLength={3000}
            value={currentAnswer}
            onChange={(e) => setCurrentAnswer(e.target.value)}
            placeholder={
              isJa
                ? '音声認識された回答がここに表示されます（直接入力・編集も可能です）…'
                : 'Your live transcript appears here — edit or type directly if needed…'
            }
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] p-3 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
          />

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-[#ff9f0a]/35 bg-[#ff9f0a]/12 px-3 py-2 text-xs text-amber-100">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ffb340]" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Exit Confirmation Liquid Glass Dialog */}
      <AnimatePresence>
        {showExitConfirm && (
          <motion.div
            {...backdropFade}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm"
            onClick={() => setShowExitConfirm(false)}
          >
            <motion.div
              {...modalSurface}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass w-full max-w-sm rounded-3xl p-6"
            >
              <h3 className="text-lg font-bold text-white">
                {isJa ? '試験を中断しますか？' : 'Exit Mock Exam?'}
              </h3>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {isJa
                  ? 'このまま戻ると、現在の回答は保存されずに破棄されます。'
                  : 'Your current answers in this exam will be discarded if you exit now.'}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExitConfirm(false)}
                  className="press-tactile min-h-[40px] rounded-full border border-white/16 px-4 py-2 text-sm font-medium text-white hover:bg-white/10"
                >
                  {isJa ? '続ける' : 'Continue Exam'}
                </button>
                <button
                  type="button"
                  onClick={confirmExit}
                  className="press-tactile min-h-[40px] rounded-full bg-[#ff453a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e53935]"
                >
                  {isJa ? '破棄して終了' : 'Exit'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
