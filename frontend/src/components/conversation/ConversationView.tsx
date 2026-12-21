import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Languages,
  Lightbulb,
  Loader2,
  Mic,
  Send,
  Square,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { createSpeechRecorder, playTts, stopTts } from '../../lib/audioEngine';
import { backdropFade, modalSurface, MOTION, sheetSurface } from '../../lib/motion';
import type {
  ConversationMessage,
  Language,
  RoleplayScenario,
  SpeechReport,
} from '../../lib/types';

type CustomScenarioInput = {
  id: string;
  title: string;
  subtitle: string;
  coach_name: string;
  opening_line: string;
  opening_translation: string;
  suggested_hints: string[];
  target_turns: number;
  custom_scenario?: string;
};

interface ConversationViewProps {
  scenario: RoleplayScenario | CustomScenarioInput;
  language: Language;
  onBack: () => void;
  onCompleteReport: (report: SpeechReport) => void;
}

function getCoachAvatar(coachName: string, language: Language): string {
  const lower = coachName.toLowerCase();
  if (lower.includes('kenji')) return '/assets/coach-kenji.jpg';
  if (lower.includes('emma')) return '/assets/coach-emma.jpg';
  if (lower.includes('yuki') || language === 'ja') return '/assets/coach-yuki.jpg';
  return '/assets/coach-sarah.jpg';
}

export const ConversationView: React.FC<ConversationViewProps> = ({
  scenario,
  language,
  onBack,
  onCompleteReport,
}) => {
  const isJa = language === 'ja';
  const avatar = getCoachAvatar(scenario.coach_name, language);

  const [messages, setMessages] = useState<ConversationMessage[]>(() => [
    {
      id: 'opening-0',
      role: 'coach',
      text: scenario.opening_line,
      translation: scenario.opening_translation,
      timestamp: new Date().toISOString(),
    },
  ]);

  const [visibleTranslations, setVisibleTranslations] = useState<Record<string, boolean>>({});
  const [expandedFeedback, setExpandedFeedback] = useState<Record<string, boolean>>({});
  const [hintText, setHintText] = useState(scenario.suggested_hints[0] || '');
  const [hintTranslation, setHintTranslation] = useState('');
  const [hintOpen, setHintOpen] = useState(false);

  const [inputText, setInputText] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordingHintMode, setRecordingHintMode] = useState(false);
  const [liveRms, setLiveRms] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [sending, setSending] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const startTimeRef = useRef<number>(Date.now());
  const recorderRef = useRef<ReturnType<typeof createSpeechRecorder> | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const sendingRef = useRef(false);
  const finishingRef = useRef(false);

  const userTurns = messages.filter((m) => m.role === 'user').length;
  const targetTurns = Math.max(3, scenario.target_turns || 5);
  const progressRatio = Math.min(1, userTurns / targetTurns);
  const starsEarned =
    userTurns >= targetTurns
      ? 3
      : userTurns >= Math.ceil(targetTurns * 0.66)
        ? 2
        : userTurns >= 1
          ? 1
          : 0;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    if (!showCelebration) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !generatingReport) setShowCelebration(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCelebration, generatingReport]);

  useEffect(() => {
    playTts(scenario.opening_line, language).catch(() => undefined);
    return () => {
      stopTts();
      recorderRef.current?.cancel();
    };
  }, [scenario.opening_line, language]);

  const handlePlay = async (id: string, text: string) => {
    setPlayingId(id);
    try {
      await playTts(text, language);
    } finally {
      setPlayingId((cur) => (cur === id ? null : cur));
    }
  };

  const toggleTranslation = (id: string) => {
    setVisibleTranslations((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleFeedback = (id: string) => {
    setExpandedFeedback((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const sendTurn = async (text: string) => {
    const clean = text.trim();
    if (!clean || sendingRef.current) return;
    sendingRef.current = true;
    setErrorMsg(null);
    setInputText('');
    setLiveTranscript('');

    const userMsgId = `u-${Date.now()}`;
    const nextHistory = [
      ...messages,
      {
        id: userMsgId,
        role: 'user' as const,
        text: clean,
        timestamp: new Date().toISOString(),
      },
    ];
    setMessages(nextHistory);
    setSending(true);

    try {
      const customPrompt =
        'custom_scenario' in scenario ? scenario.custom_scenario : undefined;
      const res = await api.conversationTurn({
        language,
        scenario_id: customPrompt ? undefined : scenario.id,
        custom_scenario: customPrompt,
        coach_name: scenario.coach_name,
        history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        user_text: clean,
      });

      const coachMsgId = `c-${Date.now()}`;
      setMessages((prev) => {
        const withFeedback = prev.map((m) =>
          m.id === userMsgId ? { ...m, feedback: res.user_feedback } : m
        );
        return [
          ...withFeedback,
          {
            id: coachMsgId,
            role: 'coach',
            text: res.coach_reply,
            translation: res.coach_translation,
            reading: res.coach_reading,
            timestamp: new Date().toISOString(),
          },
        ];
      });

      if (res.user_feedback?.grammar) {
        setExpandedFeedback((prev) => ({ ...prev, [userMsgId]: true }));
      }

      if (res.next_hint) {
        setHintText(res.next_hint);
        setHintTranslation(res.next_hint_translation || '');
      }

      playTts(res.coach_reply, language).catch(() => undefined);

      const newTurnCount = nextHistory.filter((m) => m.role === 'user').length;
      if (newTurnCount >= targetTurns) {
        window.setTimeout(() => setShowCelebration(true), 500);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? 'AIコーチへの送信に失敗しました。'
            : 'Failed to reach AI coach.'
      );
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  };

  const startRecording = async (forHint = false) => {
    if (recording || sendingRef.current) return;
    stopTts();
    setErrorMsg(null);
    setLiveTranscript('');
    setRecordingHintMode(forHint);
    const rec = createSpeechRecorder(language, {
      onRms: (rms) => setLiveRms(rms),
      onTranscript: (t) => setLiveTranscript(t),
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

  const stopRecording = async () => {
    const rec = recorderRef.current;
    if (!rec) return;
    setRecording(false);
    setLiveRms(0);
    const result = await rec.stop();
    recorderRef.current = null;

    const spokenText = result.transcriptHint.trim();
    if (spokenText) {
      await sendTurn(spokenText);
    } else if (recordingHintMode && hintText.trim()) {
      await sendTurn(hintText.trim());
    } else {
      setErrorMsg(
        isJa
          ? '音声が認識できませんでした。マイクに近づいて話すか、下の欄から入力してください。'
          : 'No speech transcript detected — try speaking closer to the mic or type below.'
      );
    }
  };

  const handleFinishSession = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setGeneratingReport(true);
    setErrorMsg(null);
    try {
      const durationSec = Math.max(15, Math.round((Date.now() - startTimeRef.current) / 1000));
      const report = await api.finishConversation({
        language,
        session_type: 'roleplay',
        title: scenario.title,
        duration_sec: durationSec,
        transcript_turns: messages.map((m) => ({ role: m.role, text: m.text })),
      });
      onCompleteReport(report);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? 'レポートの生成に失敗しました。'
            : 'Could not generate report.'
      );
    } finally {
      setGeneratingReport(false);
      finishingRef.current = false;
    }
  };

  const totalCount = messages
    .filter((m) => m.role === 'user')
    .reduce((acc, m) => {
      if (isJa) return acc + m.text.replace(/\s+/g, '').length;
      return acc + (m.text.trim().split(/\s+/).filter(Boolean).length || 0);
    }, 0);

  const scoredTurns = messages
    .filter((m) => m.role === 'user' && m.feedback?.score)
    .map((m) => m.feedback!.score);
  const avgScore =
    scoredTurns.length > 0
      ? Math.round(scoredTurns.reduce((a, b) => a + b, 0) / scoredTurns.length)
      : 0;
  const elapsedMin = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 60000));

  return (
    <div className="mx-auto flex h-[calc(100dvh-5.5rem)] max-h-[860px] w-full max-w-3xl flex-col lg:h-[calc(100dvh-4.5rem)]">
      {/* Top Progress Header + 3 Mint Stars */}
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border-hairline)] pb-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={isJa ? 'シナリオ一覧へ戻る' : 'Back to scenarios'}
          className="press-tactile inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[#161618] text-white hover:bg-[#1f1f22]"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-white">
              {isJa
                ? `${scenario.coach_name} と会話 · ${scenario.title}`
                : `Speak with ${scenario.coach_name} · ${scenario.title}`}
            </span>
            <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
              {userTurns}/{targetTurns}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <motion.div
              animate={{ scaleX: progressRatio }}
              initial={{ scaleX: 0 }}
              transition={{ duration: MOTION.durations.calm, ease: MOTION.ease }}
              className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#0a84ff] to-[#32d7c8]"
            />
          </div>
        </div>

        <div
          className="hidden items-center gap-1 sm:flex"
          aria-label={`${starsEarned} of 3 stars earned`}
        >
          {[1, 2, 3].map((n) => (
            <motion.div
              key={n}
              animate={n <= starsEarned ? { scale: [1, 1.24, 1] } : { scale: 1 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
            >
              <Star
                className={`h-5 w-5 ${
                  n <= starsEarned
                    ? 'fill-[#30d158] text-[#30d158]'
                    : 'text-[var(--text-muted)]'
                }`}
              />
            </motion.div>
          ))}
        </div>

        {userTurns >= 1 && (
          <button
            type="button"
            onClick={() => setShowCelebration(true)}
            className="press-tactile min-h-[34px] shrink-0 rounded-full border border-[#30d158]/40 bg-[#30d158]/14 px-3 py-1 text-xs font-semibold text-[#30d158] hover:bg-[#30d158]/22"
          >
            {isJa ? '完了' : 'Finish'}
          </button>
        )}
      </div>

      {/* Scrollable Chat Messages (Monochrome #1c1c1e Coach, Cobalt #0974df User) */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-4">
        {messages.map((msg) => {
          const isCoach = msg.role === 'coach';
          const showTrans = Boolean(visibleTranslations[msg.id]);
          const showFb = Boolean(expandedFeedback[msg.id]);

          if (isCoach) {
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: MOTION.ease }}
                className="flex items-start gap-3"
              >
                <img
                  src={avatar}
                  alt={scenario.coach_name}
                  className="h-10 w-10 shrink-0 rounded-full object-cover object-top ring-1 ring-white/15"
                />
                <div className="max-w-[84%] rounded-2xl rounded-tl-sm border border-[var(--border-hairline)] bg-[#1c1c1e] p-4">
                  <p className="text-sm leading-relaxed text-white">{msg.text}</p>
                  {msg.reading && msg.reading.trim() !== msg.text.trim() && (
                    <p className="mt-1 text-xs text-[#4da3ff]">{msg.reading}</p>
                  )}
                  {showTrans && msg.translation && msg.translation.trim() !== msg.text.trim() && (
                    <p className="mt-2 border-t border-[var(--border-hairline)] pt-2 text-xs text-[var(--text-secondary)]">
                      {msg.translation}
                    </p>
                  )}
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePlay(msg.id, msg.text)}
                      className="press-tactile inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-white hover:bg-[#0a84ff]/25"
                      aria-label={isJa ? '音声を再生' : 'Play coach audio'}
                    >
                      <Volume2
                        className={`h-3.5 w-3.5 ${playingId === msg.id ? 'text-[#4da3ff]' : ''}`}
                      />
                    </button>
                    {msg.translation && msg.translation.trim() !== msg.text.trim() && (
                      <button
                        type="button"
                        onClick={() => toggleTranslation(msg.id)}
                        className={`press-tactile inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium ${
                          showTrans
                            ? 'bg-[#0a84ff]/22 text-white'
                            : 'bg-white/[0.08] text-[var(--text-secondary)] hover:text-white'
                        }`}
                      >
                        <Languages className="h-3.5 w-3.5" />
                        {showTrans ? (isJa ? '閉じる' : 'Hide') : isJa ? '翻訳' : 'Translate'}
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          }

          const hasFeedback = Boolean(
            msg.feedback?.grammar ||
              msg.feedback?.pronunciation_tip ||
              msg.feedback?.vocab_upgrade
          );

          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: MOTION.ease }}
              className="flex flex-col items-end gap-1.5"
            >
              <div className="max-w-[84%] rounded-2xl rounded-tr-sm bg-[#0974df] px-4 py-3 text-sm leading-relaxed text-white shadow-sm">
                {msg.text}
              </div>

              {msg.feedback && (
                <div className="flex max-w-[88%] flex-col items-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleFeedback(msg.id)}
                    className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[#161618] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white"
                  >
                    <span className="font-semibold text-[#30d158] tabular-nums">
                      {msg.feedback.score}%
                    </span>
                    {hasFeedback
                      ? isJa
                        ? 'フィードバックを表示'
                        : 'View Coach Feedback'
                      : isJa
                        ? 'とても自然です！'
                        : 'Great turn!'}
                    {hasFeedback &&
                      (showFb ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      ))}
                  </button>

                  {showFb && hasFeedback && (
                    <div className="surface-elevated w-full space-y-2.5 rounded-2xl p-3.5 text-xs">
                      {msg.feedback.grammar && (
                        <div className="space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#0a84ff]/16 px-2 py-0.5 text-[10px] font-semibold text-[#4da3ff] uppercase">
                            {isJa ? '文法' : 'Grammar'}
                          </div>
                          <div className="flex items-start gap-2 rounded-xl border border-[#ff453a]/25 bg-[#ff453a]/12 px-3 py-2 text-red-100">
                            <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ff6961]" />
                            <span>{msg.feedback.grammar.original}</span>
                          </div>
                          <div className="flex items-start gap-2 rounded-xl border border-[#30d158]/25 bg-[#30d158]/12 px-3 py-2 text-emerald-100">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#30d158]" />
                            <span>{msg.feedback.grammar.corrected}</span>
                          </div>
                          <p className="text-[var(--text-secondary)]">
                            {msg.feedback.grammar.explanation}
                          </p>
                        </div>
                      )}

                      {msg.feedback.pronunciation_tip && (
                        <div className="rounded-xl border border-[#ff9f0a]/25 bg-[#ff9f0a]/10 px-3 py-2 text-amber-100">
                          <span className="font-semibold text-[#ffb340]">
                            {isJa ? '発音ヒント: ' : 'Pronunciation: '}
                          </span>
                          {msg.feedback.pronunciation_tip}
                        </div>
                      )}

                      {msg.feedback.vocab_upgrade && (
                        <div className="rounded-xl border border-[#4da3ff]/25 bg-[#0a84ff]/10 px-3 py-2 text-white">
                          <span className="font-semibold text-[#4da3ff]">
                            {isJa ? '表現アップ: ' : 'Upgrade: '}
                          </span>
                          <span className="line-through opacity-70">
                            {msg.feedback.vocab_upgrade.original}
                          </span>{' '}
                          →{' '}
                          <span className="font-semibold text-[#32d7c8]">
                            {msg.feedback.vocab_upgrade.upgraded}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          );
        })}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[#4da3ff]" />
            {isJa ? `${scenario.coach_name} が返信中…` : `${scenario.coach_name} is replying…`}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Error Notice */}
      {errorMsg && (
        <div className="mb-2 shrink-0 rounded-xl border border-[#ff453a]/30 bg-[#ff453a]/12 px-3 py-2 text-xs text-red-100">
          {errorMsg}
        </div>
      )}

      {/* Collapsible Liquid Glass Hint Sheet */}
      {hintText && (
        <div className="mb-2.5 shrink-0">
          {!hintOpen ? (
            <button
              type="button"
              onClick={() => setHintOpen(true)}
              className="press-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[#161618] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1f1f22]"
            >
              <Lightbulb className="h-3.5 w-3.5 text-[#ffb340]" />
              {isJa ? 'ヒントを見る' : 'Hint'}
            </button>
          ) : (
            <motion.div
              {...sheetSurface}
              className="liquid-glass overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                onClick={() => setHintOpen(false)}
                className="flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-[#4da3ff]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Lightbulb className="h-3.5 w-3.5 text-[#ffb340]" />
                  {isJa ? '下のヒントを声に出してみましょう' : 'Need help? Try reading the HINT below'}
                </span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-2.5">
                <div className="min-w-[180px] flex-1">
                  <p className="text-sm font-medium text-white">&ldquo;{hintText}&rdquo;</p>
                  {hintTranslation && hintTranslation.trim() !== hintText.trim() && (
                    <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      {hintTranslation}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePlay('hint', hintText)}
                    className="press-tactile inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/18"
                    aria-label={isJa ? 'ヒントを聞く' : 'Listen to hint'}
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => (recording ? stopRecording() : startRecording(true))}
                    className="press-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0974df] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0066cc]"
                  >
                    {recording && recordingHintMode ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        {isJa ? '停止して送信' : 'Stop & Send'}
                      </>
                    ) : (
                      <>
                        <Mic className="h-3 w-3" />
                        {isJa ? '声に出して読む' : 'Read hint out loud'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      )}

      {/* Live recording feedback pill */}
      {recording && (
        <div className="mb-2 flex shrink-0 items-center gap-3 rounded-xl border border-[#30d158]/35 bg-[#30d158]/12 px-3.5 py-2 text-xs text-emerald-100">
          <div className="flex h-4 items-center gap-1">
            {[0.6, 1, 0.75, 0.9].map((mult, idx) => (
              <span
                key={idx}
                className="h-full w-1 origin-center rounded-full bg-[#30d158]"
                style={{ transform: `scaleY(${Math.max(0.2, Math.min(1, liveRms * mult * 1.6))})` }}
              />
            ))}
          </div>
          <span className="flex-1 truncate">
            {liveTranscript || (isJa ? '聞き取り中… そのまま話してください。' : 'Listening… speak naturally now.')}
          </span>
        </div>
      )}

      {/* Floating Liquid Glass Composer Dock */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendTurn(inputText);
        }}
        className="liquid-glass flex shrink-0 items-center gap-2 rounded-full p-1.5"
      >
        <button
          type="button"
          onClick={() => (recording ? stopRecording() : startRecording(false))}
          aria-label={recording ? (isJa ? '録音を停止' : 'Stop recording') : isJa ? 'マイクで話す' : 'Tap to speak'}
          className={`press-tactile flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white ${
            recording
              ? 'bg-[#ff453a] shadow-[0_6px_18px_rgba(255,69,58,0.4)]'
              : 'bg-[#0974df] hover:bg-[#0066cc]'
          }`}
        >
          {recording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-5 w-5" />}
        </button>

        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          maxLength={400}
          placeholder={
            isJa
              ? 'マイクをタップして話すか、ここに入力…'
              : 'Tap mic to speak or type your reply…'
          }
          className="flex-1 bg-transparent px-2 py-2 text-sm text-white placeholder:text-[var(--text-muted)] focus:outline-none"
        />

        <button
          type="submit"
          disabled={!inputText.trim() || sending}
          aria-label={isJa ? '送信' : 'Send reply'}
          className="press-tactile flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12 text-white hover:bg-[#0974df] disabled:opacity-35"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {/* 3-Star Celebration Liquid Glass Modal */}
      <AnimatePresence>
        {showCelebration && (
          <motion.div
            {...backdropFade}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          >
            <motion.div
              {...modalSurface}
              role="dialog"
              aria-modal="true"
              className="liquid-glass w-full max-w-sm rounded-3xl p-7 text-center"
            >
              <div className="mb-4 flex items-center justify-center gap-2">
                {[1, 2, 3].map((n) => (
                  <Star
                    key={n}
                    className={`h-10 w-10 ${
                      n <= Math.max(1, starsEarned)
                        ? 'fill-[#30d158] text-[#30d158]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  />
                ))}
              </div>
              <h3 className="text-2xl font-bold text-white">
                {isJa ? 'お疲れさまでした！' : 'Nice work!'}
              </h3>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {isJa
                  ? `${scenario.coach_name} と「${scenario.title}」を完了しました。`
                  : `You completed “${scenario.title}” with ${scenario.coach_name}.`}
              </p>

              <div className="mt-5 grid grid-cols-3 gap-2">
                <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
                  <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                    {isJa ? '文字数' : 'Words'}
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">{totalCount}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
                  <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                    {isJa ? '時間(分)' : 'Minutes'}
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">{elapsedMin}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
                  <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                    {isJa ? 'スコア' : 'Score'}
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#30d158] tabular-nums">
                    {avgScore > 0 ? `${avgScore}%` : '—'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={generatingReport}
                onClick={handleFinishSession}
                className="press-tactile mt-6 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#0974df] py-3 text-sm font-semibold text-white hover:bg-[#0066cc] disabled:opacity-60"
              >
                {generatingReport ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isJa ? 'レポート生成中…' : 'Generating Report…'}
                  </>
                ) : isJa ? (
                  '詳細スピーチレポートを見る'
                ) : (
                  'View Full Speech Report'
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowCelebration(false)}
                className="mt-2 w-full py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-white"
              >
                {isJa ? '会話を続ける' : 'Keep chatting'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
