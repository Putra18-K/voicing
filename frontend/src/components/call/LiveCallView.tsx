import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRightLeft,
  Captions,
  ChevronDown,
  ChevronUp,
  Hand,
  History,
  Info,
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react';
import { api } from '../../lib/api';
import {
  cleanTranscriptText,
  HybridVoiceClient,
  LiveVoiceClient,
  type VoiceCallStatus,
} from '../../lib/audioEngine';
import { backdropFade, MOTION } from '../../lib/motion';
import type {
  ConversationTurnResponse,
  HealthStatus,
  Language,
  SpeechReport,
  UserProfile,
  VoiceEngineMode,
} from '../../lib/types';

interface LiveCallViewProps {
  language: Language;
  profile: UserProfile;
  health: HealthStatus | null;
  onCallFinished: (report: SpeechReport) => void;
  onOpenHistory: () => void;
  onActiveCallChange?: (active: boolean) => void;
}

interface CoachOption {
  id: string;
  name: string;
  roleEn: string;
  roleJa: string;
  language: Language;
  avatar: string;
  tagEn: string;
  tagJa: string;
}

const COACHES: CoachOption[] = [
  {
    id: 'Sarah',
    name: 'Sarah',
    roleEn: 'US English Coach',
    roleJa: 'アメリカ英語コーチ',
    language: 'en',
    avatar: '/assets/coach-sarah.jpg',
    tagEn: 'Everyday & Fluency',
    tagJa: '日常英会話・流暢さ',
  },
  {
    id: 'Emma',
    name: 'Emma',
    roleEn: 'UK IELTS Coach',
    roleJa: 'イギリス IELTS コーチ',
    language: 'en',
    avatar: '/assets/coach-emma.jpg',
    tagEn: 'IELTS Band 8+',
    tagJa: 'IELTS 対策',
  },
  {
    id: 'Yuki',
    name: 'Yuki (ユキ)',
    roleEn: 'Tokyo Japanese Coach',
    roleJa: '東京・日本語コーチ',
    language: 'ja',
    avatar: '/assets/coach-yuki.jpg',
    tagEn: 'Daily & Pitch Accent',
    tagJa: '日常会話・アクセント',
  },
  {
    id: 'Kenji',
    name: 'Kenji (ケンジ)',
    roleEn: 'Japanese Business Coach',
    roleJa: 'ビジネス日本語コーチ',
    language: 'ja',
    avatar: '/assets/coach-kenji.jpg',
    tagEn: 'Keigo & Interviews',
    tagJa: '敬語・面接対策',
  },
];

const SCENARIOS_EN = [
  'Free Talk — Anything on your mind',
  'IELTS Speaking Warmup',
  'Job Interview Practice',
  'Coffee Shop Small Talk',
  'Team Standup & Feedback',
  'Airport & Travel Trouble',
];

const SCENARIOS_JA = [
  'フリートーク — 自由に話そう',
  '東京での自己紹介',
  '居酒屋で注文する',
  '日本の就職面接',
  'コンビニの会計',
  'JLPT スピーキング練習',
];

interface TranscriptEntry {
  id: string;
  role: 'coach' | 'user';
  text: string;
  time: string;
}

const WAVE_BARS = 24;

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const LiveCallView: React.FC<LiveCallViewProps> = ({
  language,
  profile,
  health,
  onCallFinished,
  onOpenHistory,
  onActiveCallChange,
}) => {
  const isJa = language === 'ja';
  const prefersReducedMotion = useReducedMotion();

  const availableCoaches = useMemo(
    () => COACHES.filter((c) => c.language === language),
    [language]
  );

  const defaultCoachId = isJa
    ? profile.preferred_coach_ja || 'Yuki'
    : profile.preferred_coach_en || 'Sarah';

  const scenarios = useMemo(() => (isJa ? SCENARIOS_JA : SCENARIOS_EN), [isJa]);

  const [selectedCoachId, setSelectedCoachId] = useState<string>(defaultCoachId);
  const [selectedScenario, setSelectedScenario] = useState<string>(scenarios[0]);
  const [pace, setPace] = useState<'slow' | 'natural' | 'fast'>('natural');
  const [coachingMode, setCoachingMode] = useState<'natural' | 'gentle'>('gentle');
  const [engineMode, setEngineMode] = useState<VoiceEngineMode>(
    health?.gemini_configured ? profile.voice_engine || 'gemini_live' : 'hybrid_local'
  );

  // Active call state
  const [inCall, setInCall] = useState(false);
  const [status, setStatus] = useState<VoiceCallStatus>('idle');
  const [activeEngine, setActiveEngine] = useState<VoiceEngineMode>('gemini_live');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoToast, setInfoToast] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  // Live transcripts & coaching hints
  const [coachLiveText, setCoachLiveText] = useState('');
  const [userLiveText, setUserLiveText] = useState('');
  const [liveHint, setLiveHint] = useState<{ hint: string; translation: string } | null>(null);
  const [coachTip, setCoachTip] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [nudgeInput, setNudgeInput] = useState('');

  // Ref-driven 60fps audio visualizer — ZERO React setState per audio frame
  const userRmsRef = useRef(0);
  const aiRmsRef = useRef(0);
  const smoothUserRef = useRef(0);
  const smoothAiRef = useRef(0);
  const statusRef = useRef<VoiceCallStatus>('idle');
  const mutedRef = useRef(false);
  const orbAuraRef = useRef<HTMLDivElement | null>(null);
  const orbRingRef = useRef<HTMLDivElement | null>(null);
  const beamRef = useRef<HTMLDivElement | null>(null);
  const userBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const aiBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const userWaveHistoryRef = useRef<number[]>(Array(WAVE_BARS).fill(0.1));
  const aiWaveHistoryRef = useRef<number[]>(Array(WAVE_BARS).fill(0.1));

  const clientRef = useRef<LiveVoiceClient | HybridVoiceClient | null>(null);
  const coachStreamBufRef = useRef('');
  const userStreamBufRef = useRef('');
  const transcriptRef = useRef<TranscriptEntry[]>([]);
  const elapsedRef = useRef(0);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const endingRef = useRef(false);

  statusRef.current = status;
  mutedRef.current = muted;

  useEffect(() => {
    onActiveCallChange?.(inCall);
    return () => {
      onActiveCallChange?.(false);
    };
  }, [inCall, onActiveCallChange]);

  useEffect(() => {
    if (!inCall) {
      setSelectedScenario(isJa ? SCENARIOS_JA[0] : SCENARIOS_EN[0]);
      setSelectedCoachId((prev) =>
        COACHES.some((c) => c.id === prev && c.language === language)
          ? prev
          : isJa
            ? 'Yuki'
            : 'Sarah'
      );
    }
  }, [isJa, language, inCall]);

  useEffect(() => {
    if (!inCall && health) {
      setEngineMode(
        health.gemini_configured ? profile.voice_engine || 'gemini_live' : 'hybrid_local'
      );
    }
  }, [health, profile.voice_engine, inCall]);

  useEffect(() => {
    if (!inCall) return;
    elapsedRef.current = 0;
    setElapsedSec(0);
    const id = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsedSec(elapsedRef.current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [inCall]);

  useEffect(() => {
    if (drawerOpen && transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
  }, [transcript.length, drawerOpen]);

  // Ref-driven 60fps Apple Liquid Orb, Dual-Track Waveform & VoiceBeam
  useEffect(() => {
    if (!inCall) return;
    let rafId = 0;
    let frame = 0;
    const render = (now: number) => {
      frame += 1;
      const t = now * 0.0025;
      smoothUserRef.current += (userRmsRef.current - smoothUserRef.current) * 0.28;
      smoothAiRef.current += (aiRmsRef.current - smoothAiRef.current) * 0.28;
      const u = mutedRef.current ? 0 : smoothUserRef.current;
      const a = smoothAiRef.current;
      const active = Math.max(u, a);
      const isThinking = statusRef.current === 'thinking';

      if (orbAuraRef.current) {
        const scale = prefersReducedMotion ? 1 : 1 + active * 0.22;
        orbAuraRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        orbAuraRef.current.style.opacity = (0.38 + active * 0.5).toFixed(3);
      }

      if (orbRingRef.current) {
        const scale = prefersReducedMotion ? 1 : 1 + active * 0.14;
        const rot = prefersReducedMotion ? 0 : (now * 0.036) % 360;
        orbRingRef.current.style.transform = `rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      }

      if (beamRef.current) {
        const scaleX = mutedRef.current ? 0.08 : Math.max(0.08, u * 1.45);
        beamRef.current.style.transform = `scaleX(${Math.min(1, scaleX).toFixed(3)})`;
        beamRef.current.style.opacity = mutedRef.current ? '0.18' : (0.45 + u * 0.55).toFixed(3);
      }

      if (frame % 3 === 0) {
        const uHist = userWaveHistoryRef.current;
        const aHist = aiWaveHistoryRef.current;
        uHist.shift();
        aHist.shift();

        if (isThinking && !prefersReducedMotion) {
          uHist.push(0.12);
          aHist.push(0.18 + 0.28 * Math.abs(Math.sin(t * 2.1)));
        } else {
          const idleU = prefersReducedMotion ? 0.1 : 0.1 + 0.06 * Math.abs(Math.sin(t));
          const idleA = prefersReducedMotion ? 0.1 : 0.1 + 0.07 * Math.abs(Math.cos(t * 0.85));
          uHist.push(Math.max(idleU, Math.min(1, u * 1.55)));
          aHist.push(Math.max(idleA, Math.min(1, a * 1.55)));
        }

        for (let i = 0; i < WAVE_BARS; i++) {
          const uBar = userBarRefs.current[i];
          if (uBar) uBar.style.transform = `scaleY(${uHist[i].toFixed(3)})`;
          const aBar = aiBarRefs.current[i];
          if (aBar) aBar.style.transform = `scaleY(${aHist[i].toFixed(3)})`;
        }
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [inCall, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, []);

  const selectedCoach = useMemo(
    () =>
      availableCoaches.find((c) => c.id === selectedCoachId) ||
      availableCoaches[0] ||
      COACHES[0],
    [availableCoaches, selectedCoachId]
  );

  const appendEntry = useCallback(
    (role: 'coach' | 'user', text: string) => {
      const cleaned = cleanTranscriptText(text.trim(), language);
      if (!cleaned) return;
      const entry: TranscriptEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role,
        text: cleaned,
        time: formatTimer(elapsedRef.current),
      };
      transcriptRef.current = [...transcriptRef.current, entry];
      setTranscript(transcriptRef.current);
    },
    [language]
  );

  const handleCoachFeedback = useCallback(
    (turn: ConversationTurnResponse) => {
      const fb = turn.user_feedback;
      if (!fb) return;
      if (fb.grammar) {
        setCoachTip(
          `${isJa ? '文法ヒント' : 'Grammar'}: “${fb.grammar.original}” → “${fb.grammar.corrected}”`
        );
      } else if (fb.vocab_upgrade) {
        setCoachTip(
          `${isJa ? '表現アップ' : 'Upgrade'}: ${fb.vocab_upgrade.original} → ${fb.vocab_upgrade.upgraded}`
        );
      } else if (fb.pronunciation_tip) {
        setCoachTip(`${isJa ? '発音ヒント' : 'Pronunciation'}: ${fb.pronunciation_tip}`);
      } else {
        setCoachTip(null);
      }
    },
    [isJa]
  );

  const makeCallbacks = useCallback(
    () => ({
      onStatus: (s: VoiceCallStatus) => setStatus(s),
      onUserRms: (rms: number) => {
        userRmsRef.current = rms;
      },
      onAiRms: (rms: number) => {
        aiRmsRef.current = rms;
      },
      onInputTranscript: (text: string, isFinal?: boolean, isCumulative?: boolean) => {
        if (isFinal) {
          const cleaned = cleanTranscriptText(text, language);
          setUserLiveText(cleaned);
          appendEntry('user', cleaned);
          userStreamBufRef.current = '';
        } else if (isCumulative) {
          const cleaned = cleanTranscriptText(text, language);
          userStreamBufRef.current = cleaned;
          setUserLiveText(cleaned);
        } else {
          const combined = cleanTranscriptText(userStreamBufRef.current + text, language);
          userStreamBufRef.current = combined;
          setUserLiveText(combined);
        }
      },
      onOutputTranscript: (text: string, isFinal?: boolean) => {
        if (isFinal) {
          const cleaned = cleanTranscriptText(text, language);
          setCoachLiveText(cleaned);
          appendEntry('coach', cleaned);
          coachStreamBufRef.current = '';
        } else {
          const combined = cleanTranscriptText(coachStreamBufRef.current + text, language);
          coachStreamBufRef.current = combined;
          setCoachLiveText(combined);
        }
      },
      onTurnComplete: () => {
        if (userStreamBufRef.current.trim()) {
          appendEntry('user', userStreamBufRef.current);
          userStreamBufRef.current = '';
        }
        if (coachStreamBufRef.current.trim()) {
          appendEntry('coach', coachStreamBufRef.current);
          coachStreamBufRef.current = '';
        }
      },
      onInterrupted: () => {
        if (coachStreamBufRef.current.trim()) {
          appendEntry('coach', `${coachStreamBufRef.current.trim()}…`);
          coachStreamBufRef.current = '';
        }
      },
      onHint: (hint: string, translation: string) => {
        setLiveHint({ hint, translation });
      },
      onCoachFeedback: handleCoachFeedback,
      onError: (msg: string) => {
        setErrorMsg(msg);
      },
    }),
    [appendEntry, handleCoachFeedback, language]
  );

  const startCall = async () => {
    setErrorMsg(null);
    setInfoToast(null);
    setFallbackNotice(null);
    setCoachTip(null);
    setCoachLiveText('');
    setUserLiveText('');
    setLiveHint({
      hint: isJa
        ? 'まずは「こんにちは、最近こんなことがあって…」と気軽に話しかけてみましょう。'
        : 'Try opening with "Recently I’ve been..." or ask your coach a question.',
      translation: isJa
        ? '途中で話しかけたい時は「割り込み」ボタンを使えます。'
        : 'Tap Interrupt anytime to jump in mid-sentence.',
    });
    coachStreamBufRef.current = '';
    userStreamBufRef.current = '';
    transcriptRef.current = [];
    userWaveHistoryRef.current = Array(WAVE_BARS).fill(0.1);
    aiWaveHistoryRef.current = Array(WAVE_BARS).fill(0.1);
    setTranscript([]);
    setMuted(false);
    setInCall(true);
    setStatus('connecting');

    const config = {
      language,
      coach: selectedCoach.id,
      scenario: selectedScenario,
      pace,
      coachingMode,
    };

    if (engineMode === 'gemini_live') {
      const liveClient = new LiveVoiceClient(makeCallbacks());
      clientRef.current = liveClient;
      setActiveEngine('gemini_live');
      try {
        await liveClient.connect(config);
        return;
      } catch {
        liveClient.disconnect();
        setFallbackNotice(
          isJa
            ? 'Gemini Live に接続できなかったため、ハイブリッド音声に切り替えました。'
            : 'Gemini Live unavailable — switched smoothly to Hybrid Local Voice.'
        );
        setErrorMsg(null);
      }
    }

    const hybridClient = new HybridVoiceClient(config, makeCallbacks());
    clientRef.current = hybridClient;
    setActiveEngine('hybrid_local');
    try {
      await hybridClient.connect();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? '通話を開始できませんでした。'
            : 'Could not start voice call.'
      );
      setStatus('error');
    }
  };

  const switchToHybridMidCall = async () => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setErrorMsg(null);
    setFallbackNotice(
      isJa
        ? 'ハイブリッド音声モードで会話を継続します。'
        : 'Continued call seamlessly using Hybrid Local Voice.'
    );

    const existingTurns = transcriptRef.current.map((t) => ({ role: t.role, text: t.text }));
    const hybridClient = new HybridVoiceClient(
      {
        language,
        coach: selectedCoach.id,
        scenario: selectedScenario,
        pace,
        coachingMode,
      },
      makeCallbacks(),
      existingTurns
    );
    clientRef.current = hybridClient;
    setActiveEngine('hybrid_local');
    try {
      await hybridClient.connect(existingTurns.length > 0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? '音声エンジンの切替に失敗しました。'
            : 'Unable to switch voice engine.'
      );
      setStatus('error');
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    clientRef.current?.setMuted(next);
  };

  const handleInterrupt = () => {
    clientRef.current?.interrupt();
  };

  const handleSendNudge = (e: React.FormEvent) => {
    e.preventDefault();
    const text = nudgeInput.trim();
    if (!text) return;
    setNudgeInput('');

    if (coachStreamBufRef.current.trim()) {
      appendEntry('coach', coachStreamBufRef.current);
      coachStreamBufRef.current = '';
    }

    if (activeEngine === 'gemini_live') {
      setUserLiveText(text);
      appendEntry('user', text);
    }
    clientRef.current?.sendTextNudge(text);
  };

  const endCall = async () => {
    if (endingRef.current) return;
    endingRef.current = true;

    try {
      if (userStreamBufRef.current.trim()) {
        appendEntry('user', userStreamBufRef.current);
        userStreamBufRef.current = '';
      }
      if (coachStreamBufRef.current.trim()) {
        appendEntry('coach', coachStreamBufRef.current);
        coachStreamBufRef.current = '';
      }

      clientRef.current?.disconnect();
      clientRef.current = null;
      const duration = Math.max(5, elapsedRef.current);
      const turns = [...transcriptRef.current];
      const hasUserTurns = turns.some((t) => t.role === 'user');

      if (!hasUserTurns) {
        setInCall(false);
        setStatus('idle');
        setInfoToast(
          isJa
            ? '発言がなかったため、通話は保存せずに終了しました。'
            : 'No speech detected — call ended without saving.'
        );
        window.setTimeout(() => setInfoToast(null), 4000);
        return;
      }

      setFinishing(true);
      const report = await api.finishConversation({
        language,
        session_type: 'call',
        title: `${isJa ? 'ライブ通話' : 'Live Call'} · ${selectedCoach.id} — ${selectedScenario}`,
        duration_sec: duration,
        transcript_turns: turns.map((t) => ({ role: t.role, text: t.text })),
      });
      setInCall(false);
      setStatus('idle');
      onCallFinished(report);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? '通話レポートの生成に失敗しました。'
            : 'Failed to generate call report.'
      );
      setInCall(false);
      setStatus('idle');
    } finally {
      setFinishing(false);
      endingRef.current = false;
    }
  };

  const turnCount = transcript.filter((t) => t.role === 'user').length;
  const lineCountLabel = isJa
    ? `会話ログ（${transcript.length} 行）`
    : `Transcript (${transcript.length} ${transcript.length === 1 ? 'line' : 'lines'})`;

  const statusMeta: Record<VoiceCallStatus, { label: string; dotClass: string }> = {
    idle: { label: isJa ? '待機中' : 'Ready', dotClass: 'bg-zinc-400' },
    connecting: { label: isJa ? '接続中' : 'Connecting', dotClass: 'bg-[#ff9f0a]' },
    listening: { label: isJa ? 'リスニング' : 'Listening', dotClass: 'bg-[#30d158]' },
    thinking: { label: isJa ? '思考中' : 'Thinking', dotClass: 'bg-[#4da3ff]' },
    speaking: { label: isJa ? 'コーチ発話中' : 'Speaking', dotClass: 'bg-[#ff9f0a]' },
    error: { label: isJa ? '接続エラー' : 'Disconnected', dotClass: 'bg-[#ff453a]' },
  };

  // =========================================================================
  // PRE-CALL LOBBY — Opaque Apple Graphite Cards + Liquid Glass Controls
  // =========================================================================
  if (!inCall) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 pb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {isJa ? (
                <>
                  いつでもコーチと <span className="text-[#4da3ff]">ライブ通話</span>
                </>
              ) : (
                <>
                  Call your coach <span className="text-[#4da3ff]">anytime</span>
                </>
              )}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {isJa
                ? 'リアルタイム音声・割り込み対応・通話後の詳細スピーチレポート付き。'
                : 'Real-time voice conversation with live captions, barge-in, and post-call reports.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenHistory}
            className="press-tactile inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[#161618] px-4 py-2 text-sm font-medium text-white hover:bg-[#1f1f22]"
          >
            <History className="h-4 w-4 text-[#4da3ff]" />
            {isJa ? '通話履歴' : 'Call History'}
          </button>
        </div>

        {infoToast && (
          <div className="flex items-center gap-2 rounded-xl border border-[#4da3ff]/30 bg-[#0a84ff]/12 px-4 py-2.5 text-xs text-white">
            <Info className="h-4 w-4 shrink-0 text-[#4da3ff]" />
            {infoToast}
          </div>
        )}

        {/* Language-matched Coach Selector */}
        <section>
          <h2 className="mb-2.5 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            {isJa ? 'コーチを選択' : 'Choose Your Coach'}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {availableCoaches.map((coach) => {
              const selected = coach.id === selectedCoach.id;
              return (
                <button
                  key={coach.id}
                  type="button"
                  onClick={() => setSelectedCoachId(coach.id)}
                  className={`press-tactile hover-lift flex flex-col items-start gap-2.5 rounded-2xl border p-3.5 text-left sm:flex-row sm:items-center sm:gap-4 sm:p-4 ${
                    selected
                      ? 'border-[#0974df] bg-[#0a84ff]/14 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.16)]'
                      : 'border-[var(--border-hairline)] bg-[#161618]'
                  }`}
                >
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full ring-2 ring-white/15 sm:h-16 sm:w-16">
                    <img
                      src={coach.avatar}
                      alt={coach.name}
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white sm:text-base">{coach.name}</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {isJa ? coach.roleJa : coach.roleEn}
                    </div>
                    <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-[#4da3ff]">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      <span className="truncate">{isJa ? coach.tagJa : coach.tagEn}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Scenario Chips + Controls Bento */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="surface-card rounded-2xl p-5 lg:col-span-7">
            <h2 className="mb-3 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              {isJa ? '会話トピック' : 'Conversation Topic'}
            </h2>
            <div className="flex flex-wrap gap-2">
              {scenarios.map((sc) => {
                const active = selectedScenario === sc;
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setSelectedScenario(sc)}
                    className={`press-tactile rounded-full border px-3.5 py-1.5 text-xs font-medium ${
                      active
                        ? 'border-[#4da3ff]/60 bg-[#0a84ff]/18 text-white'
                        : 'border-[var(--border-hairline)] bg-[#111113] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    {sc}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Pace — Liquid Glass Segmented Control */}
              <div>
                <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                  {isJa ? '話すスピード' : 'Speaking Pace'}
                </div>
                <div className="liquid-glass grid grid-cols-3 rounded-full p-1">
                  {(
                    [
                      { id: 'slow', label: isJa ? 'ゆっくり' : 'Slow' },
                      { id: 'natural', label: isJa ? '自然' : 'Natural' },
                      { id: 'fast', label: isJa ? '速め' : 'Fast' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPace(p.id)}
                      className={`relative rounded-full py-1.5 text-xs font-medium transition-colors ${
                        pace === p.id ? 'text-white' : 'text-[var(--text-muted)] hover:text-white'
                      }`}
                    >
                      {pace === p.id && (
                        <motion.span
                          layoutId="call-pace-pill"
                          transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                          className="liquid-glass-pill absolute inset-0 rounded-full"
                        />
                      )}
                      <span className="relative z-10">{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Feedback Style — Liquid Glass Segmented Control */}
              <div>
                <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                  {isJa ? 'コーチング形式' : 'Coaching Style'}
                </div>
                <div className="liquid-glass grid grid-cols-2 rounded-full p-1">
                  {(
                    [
                      { id: 'natural', label: isJa ? '自然な会話' : 'Natural Flow' },
                      { id: 'gentle', label: isJa ? 'やさしく添削' : 'Gentle Fixes' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCoachingMode(m.id)}
                      className={`relative rounded-full py-1.5 text-xs font-medium transition-colors ${
                        coachingMode === m.id
                          ? 'text-white'
                          : 'text-[var(--text-muted)] hover:text-white'
                      }`}
                    >
                      {coachingMode === m.id && (
                        <motion.span
                          layoutId="call-style-pill"
                          transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                          className="liquid-glass-pill absolute inset-0 rounded-full"
                        />
                      )}
                      <span className="relative z-10">{m.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Engine + Apple Cobalt Start CTA */}
          <div className="surface-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-5">
            <div>
              <h2 className="mb-3 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                {isJa ? '音声エンジン' : 'Voice Engine'}
              </h2>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setEngineMode('gemini_live')}
                  className={`press-tactile flex items-center justify-between rounded-xl border p-3 text-left ${
                    engineMode === 'gemini_live'
                      ? 'border-[#30d158]/55 bg-[#30d158]/10'
                      : 'border-[var(--border-hairline)] bg-[#111113]'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      {isJa ? 'Gemini ライブ音声' : 'Gemini Live Audio'}
                      {health?.gemini_configured && (
                        <span className="rounded-full bg-[#30d158]/20 px-2 py-0.5 text-[10px] font-semibold text-[#30d158]">
                          LIVE
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {health?.gemini_configured
                        ? isJa
                          ? '超低遅延 24kHz ネイティブ音声・割り込み対応'
                          : 'Low-latency 24kHz native audio & barge-in'
                        : isJa
                          ? 'APIキー未設定（自動でハイブリッドに切替）'
                          : 'Requires Gemini API key (auto-falls back to Hybrid)'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setEngineMode('hybrid_local')}
                  className={`press-tactile flex items-center justify-between rounded-xl border p-3 text-left ${
                    engineMode === 'hybrid_local'
                      ? 'border-[#0974df] bg-[#0a84ff]/14'
                      : 'border-[var(--border-hairline)] bg-[#111113]'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {isJa ? 'ハイブリッド音声' : 'Hybrid Local Voice'}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {isJa
                        ? 'ブラウザ音声認識 + Edge Neural TTS'
                        : 'Browser Speech Recognition + Edge Neural TTS'}
                    </div>
                  </div>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={startCall}
              className="press-tactile mt-5 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-full bg-[#0974df] px-6 py-3.5 text-base font-semibold text-white shadow-[0_10px_28px_-8px_rgba(9,116,223,0.55)] hover:bg-[#0066cc]"
            >
              <Phone className="h-5 w-5" />
              {isJa
                ? `${selectedCoach.id} と通話を始める`
                : `Start Call with ${selectedCoach.id}`}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-[#ff453a]/35 bg-[#ff453a]/12 px-4 py-3 text-sm text-red-100">
            {errorMsg}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ACTIVE CALL SCREEN — iPhone FaceTime Audio / Siri Liquid Glass Flagship
  // =========================================================================
  const statusInfo = statusMeta[status];

  return (
    <div className="relative mx-auto flex h-[calc(100dvh-5rem)] max-h-[840px] w-full max-w-3xl flex-col justify-between overflow-hidden px-1 py-1 sm:px-3 lg:h-[calc(100dvh-3.5rem)]">
      {/* Finishing Overlay */}
      <AnimatePresence>
        {finishing && (
          <motion.div
            {...backdropFade}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/88 backdrop-blur-md"
          >
            <Loader2 className="h-10 w-10 animate-spin text-[#4da3ff]" />
            <p className="mt-4 text-lg font-semibold text-white">
              {isJa ? '通話を分析しています…' : 'Analyzing your live call…'}
            </p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {isJa
                ? 'スコア・文法添削・語彙アップグレードを作成中です。'
                : 'Generating full Speech Report, Band estimate & grammar fixes.'}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Call Bar (Single-row compact on 390px) */}
      <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#30d158]/40 bg-[#30d158]/14 px-2.5 py-1 text-xs font-semibold text-[#30d158] tabular-nums sm:px-3 sm:text-sm">
            <span className="h-2 w-2 rounded-full bg-[#30d158]" />
            {formatTimer(elapsedSec)}
          </div>
          <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[#161618] px-2.5 py-1 text-[11px] font-medium text-white sm:text-xs">
            <span className={`h-2 w-2 shrink-0 rounded-full ${statusInfo.dotClass}`} />
            <span className="truncate">{statusInfo.label}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-full border border-[var(--border-hairline)] bg-[#161618] px-2 py-1 text-[10px] font-semibold text-[#4da3ff] uppercase">
            {activeEngine === 'gemini_live' ? 'LIVE' : isJa ? 'ローカル' : 'HYBRID'}
          </span>
          <span className="rounded-full border border-[var(--border-hairline)] bg-[#161618] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
            {turnCount} {isJa ? '往復' : turnCount === 1 ? 'turn' : 'turns'}
          </span>
        </div>
      </div>

      {/* Notices */}
      {fallbackNotice && (
        <div className="mb-1.5 shrink-0 rounded-xl border border-[#ff9f0a]/30 bg-[#ff9f0a]/12 px-3 py-1.5 text-[11px] text-amber-100">
          {fallbackNotice}
        </div>
      )}

      {errorMsg && (
        <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ff453a]/35 bg-[#ff453a]/12 px-3 py-2 text-xs text-red-100">
          <span className="flex-1">{errorMsg}</span>
          {activeEngine === 'gemini_live' && (
            <button
              type="button"
              onClick={switchToHybridMidCall}
              className="press-tactile inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#0974df] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0066cc]"
            >
              <ArrowRightLeft className="h-3 w-3" />
              {isJa ? 'ハイブリッドに切替' : 'Switch to Hybrid'}
            </button>
          )}
        </div>
      )}

      {/* Centerpiece: Luminous Apple Liquid Orb (Cobalt / Mint / Warm Amber) + Dual-Track Waveform */}
      <div className="flex shrink-0 flex-col items-center py-1 sm:py-2">
        <div className="relative flex h-28 w-28 items-center justify-center sm:h-40 sm:w-40">
          {/* Fluid radial glow driven by ref */}
          <div
            ref={orbAuraRef}
            className="pointer-events-none absolute -inset-5 rounded-full will-change-transform"
            style={{
              background:
                status === 'speaking'
                  ? 'radial-gradient(circle, rgba(255,159,10,0.38) 0%, rgba(10,132,255,0.22) 48%, transparent 72%)'
                  : 'radial-gradient(circle, rgba(10,132,255,0.44) 0%, rgba(50,215,200,0.22) 48%, transparent 72%)',
              opacity: 0.45,
            }}
          />
          {/* Spinning luminous Cobalt/Mint/Amber conic ring */}
          <div
            ref={orbRingRef}
            className="pointer-events-none absolute inset-1 rounded-full p-[3px] will-change-transform sm:inset-2"
            style={{
              background:
                status === 'speaking'
                  ? 'conic-gradient(from 0deg, #ff9f0a, #ffd60a, #32d7c8, #0a84ff, #ff9f0a)'
                  : 'conic-gradient(from 0deg, #0a84ff, #32d7c8, #64d2ff, #0974df, #30d158, #0a84ff)',
            }}
          >
            <div className="h-full w-full rounded-full bg-[#0a0a0c]" />
          </div>
          {/* Coach Avatar */}
          <div className="relative z-10 h-20 w-20 overflow-hidden rounded-full ring-2 ring-white/20 sm:h-28 sm:w-28">
            <img
              src={selectedCoach.avatar}
              alt={selectedCoach.name}
              className="h-full w-full object-cover object-top"
            />
          </div>
        </div>

        <div className="mt-1 text-center">
          <div className="text-sm font-semibold text-white sm:text-base">{selectedCoach.name}</div>
          <div className="line-clamp-1 max-w-xs text-[11px] text-[var(--text-secondary)]">
            {selectedScenario}
          </div>
        </div>

        {/* Dual-Track Mirrored Waveform — User silver-white, Coach Cobalt #4da3ff */}
        <div className="mt-2 w-full max-w-xs px-2 sm:max-w-sm" aria-hidden="true">
          <div className="flex h-5 items-end justify-center gap-1 sm:h-6">
            {Array.from({ length: WAVE_BARS }).map((_, i) => (
              <span
                key={`u-${i}`}
                ref={(el) => {
                  userBarRefs.current[i] = el;
                }}
                className="w-1 origin-bottom rounded-full bg-white/65 will-change-transform"
                style={{ height: '100%', transform: 'scaleY(0.1)' }}
              />
            ))}
          </div>
          <div className="my-1 border-t border-dashed border-white/15" />
          <div className="flex h-5 items-start justify-center gap-1 sm:h-6">
            {Array.from({ length: WAVE_BARS }).map((_, i) => (
              <span
                key={`a-${i}`}
                ref={(el) => {
                  aiBarRefs.current[i] = el;
                }}
                className="w-1 origin-top rounded-full bg-[#4da3ff] will-change-transform"
                style={{ height: '100%', transform: 'scaleY(0.1)' }}
              />
            ))}
          </div>
          <div className="mt-0.5 flex justify-between text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            <span>{isJa ? 'あなた' : 'YOU'}</span>
            <span>{isJa ? `コーチ · ${selectedCoach.id}` : `COACH · ${selectedCoach.id}`}</span>
          </div>
        </div>
      </div>

      {/* Scrollable Middle Area: Coach Speech + Compact User Line + Deep Sapphire Coach Tip */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto py-1 pb-2 pr-0.5">
        {showCaptions && (
          <>
            {/* Coach Live Speech Card (Warm Amber) */}
            <div className="rounded-2xl border border-[#ff9f0a]/30 bg-[#ff9f0a]/10 px-3.5 py-2.5">
              <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-[#ffb340] uppercase">
                <Volume2 className="h-3 w-3" />
                {selectedCoach.id}
              </div>
              <p className="text-xs leading-relaxed text-amber-50 sm:text-sm">
                {coachLiveText ||
                  (status === 'connecting'
                    ? isJa
                      ? `${selectedCoach.id} に接続しています…`
                      : `Connecting to ${selectedCoach.id}…`
                    : isJa
                      ? `${selectedCoach.id} の準備ができました。気軽に話しかけてください！`
                      : `${selectedCoach.id} is ready — say hello whenever you're comfortable!`)}
              </p>
            </div>

            {/* Compact YOU Transcript Strip */}
            {userLiveText && (
              <div className="flex items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[#161618] px-3 py-1.5 text-xs">
                <span className="shrink-0 font-semibold text-white/70 uppercase">
                  {isJa ? 'あなた' : 'You'}
                </span>
                <p className="min-w-0 flex-1 text-white">{userLiveText}</p>
              </div>
            )}

            {/* Dedicated Always-Visible Coach Tip / Real-time Hint (Deep Sapphire/Graphite) */}
            {(liveHint || coachTip) && (
              <div className="rounded-2xl border border-[#4da3ff]/25 bg-[#0a84ff]/10 px-3.5 py-2.5">
                <div className="mb-0.5 inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-[#4da3ff] uppercase">
                  <Wand2 className="h-3 w-3" />
                  {coachTip
                    ? isJa
                      ? 'コーチのワンポイント'
                      : 'Coach Tip'
                    : isJa
                      ? 'リアルタイムヒント'
                      : 'Real-time Hint'}
                </div>
                {coachTip && (
                  <p className="text-xs font-medium leading-relaxed text-[#32d7c8] sm:text-sm">
                    {coachTip}
                  </p>
                )}
                {liveHint && (
                  <p
                    className={
                      coachTip
                        ? 'mt-1 text-[11px] text-white/85'
                        : 'text-xs leading-relaxed text-white/95 sm:text-sm'
                    }
                  >
                    {liveHint.hint}
                  </p>
                )}
                {!coachTip && liveHint?.translation && (
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    {liveHint.translation}
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {/* Collapsible Full Transcript Drawer */}
        <div className="surface-card rounded-2xl">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="flex min-h-[38px] w-full items-center justify-between px-3.5 py-2 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white"
          >
            <span>{lineCountLabel}</span>
            {drawerOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <AnimatePresence initial={false}>
            {drawerOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: MOTION.durations.quick, ease: MOTION.ease }}
                className="border-t border-[var(--border-hairline)]"
              >
                <div
                  ref={transcriptScrollRef}
                  className="flex max-h-36 flex-col gap-2 overflow-y-auto px-3 pb-4 pt-3"
                >
                  {transcript.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      {isJa ? '会話が始まるとログが表示されます。' : 'Transcript appears as you talk.'}
                    </p>
                  ) : (
                    transcript.map((item) => (
                      <div key={item.id} className="text-xs">
                        <span
                          className={`mr-2 font-semibold ${
                            item.role === 'coach' ? 'text-[#ffb340]' : 'text-[#4da3ff]'
                          }`}
                        >
                          {item.role === 'coach' ? selectedCoach.id : isJa ? 'あなた' : 'You'}
                        </span>
                        <span className="text-[var(--text-muted)] tabular-nums">{item.time}</span>
                        <p className="mt-0.5 text-white">{item.text}</p>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Bottom Composer + VoiceBeam + Floating Liquid Glass Call Dock */}
      <div className="shrink-0 space-y-2.5 pt-2">
        <form onSubmit={handleSendNudge} className="flex items-center gap-2">
          <input
            type="text"
            value={nudgeInput}
            onChange={(e) => setNudgeInput(e.target.value)}
            maxLength={400}
            placeholder={
              isJa
                ? 'マイクが使えない時はここに入力して送信…'
                : 'Type a quick reply without mic…'
            }
            className="flex-1 rounded-full border border-[var(--border-hairline)] bg-[#161618] px-4 py-2 text-xs text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={!nudgeInput.trim()}
            aria-label={isJa ? 'テキストを送信' : 'Send text reply'}
            className="press-tactile inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0974df] text-white hover:bg-[#0066cc] disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>

        {/* Ref-driven VoiceBeam (Cobalt -> Mint) */}
        <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
          <div
            ref={beamRef}
            className="mx-auto h-full w-full origin-center rounded-full bg-gradient-to-r from-[#0a84ff] via-[#32d7c8] to-[#0a84ff] will-change-transform"
            style={{ transform: 'scaleX(0.08)', opacity: 0.4 }}
          />
        </div>

        {/* Floating iOS 26 Liquid Glass Call Dock */}
        <div className="flex justify-center pb-0.5">
          <div className="liquid-glass-clear flex items-center gap-2.5 rounded-full px-3 py-2 sm:gap-3.5 sm:px-4">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={
                muted
                  ? isJa
                    ? 'ミュート解除'
                    : 'Unmute microphone'
                  : isJa
                    ? 'ミュート'
                    : 'Mute microphone'
              }
              className={`press-tactile flex h-12 w-12 items-center justify-center rounded-full border ${
                muted
                  ? 'border-[#ff453a]/60 bg-[#ff453a]/25 text-white'
                  : 'border-white/15 bg-white/10 text-white hover:bg-white/18'
              }`}
            >
              {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={handleInterrupt}
              aria-label={isJa ? 'コーチに割り込む' : 'Interrupt coach'}
              title={isJa ? 'コーチの発話を止めて話す' : 'Interrupt coach (barge-in)'}
              className="press-tactile flex h-12 items-center gap-2 rounded-full border border-[#4da3ff]/40 bg-[#0a84ff]/20 px-4 text-xs font-semibold text-white hover:bg-[#0a84ff]/30 sm:px-5 sm:text-sm"
            >
              <Hand className="h-4 w-4 text-[#4da3ff]" />
              {isJa ? '割り込み' : 'Interrupt'}
            </button>

            <button
              type="button"
              onClick={() => setShowCaptions((v) => !v)}
              aria-label={isJa ? '字幕切替' : 'Toggle live captions'}
              className={`press-tactile flex h-12 w-12 items-center justify-center rounded-full border ${
                showCaptions
                  ? 'border-[#4da3ff]/45 bg-[#0a84ff]/22 text-[#4da3ff]'
                  : 'border-white/15 bg-white/10 text-[var(--text-secondary)] hover:bg-white/16'
              }`}
            >
              <Captions className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={endCall}
              aria-label={isJa ? '通話を終了' : 'End call'}
              className="press-tactile flex h-12 w-12 items-center justify-center rounded-full bg-[#ff453a] text-white shadow-[0_6px_18px_rgba(255,69,58,0.4)] hover:bg-[#e53935]"
            >
              <PhoneOff className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
