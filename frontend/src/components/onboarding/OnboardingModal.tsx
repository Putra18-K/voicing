import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, X, Sparkles } from 'lucide-react';
import type { Language, UserProfile } from '../../lib/types';
import { api } from '../../lib/api';
import { MOTION, backdropFade, modalSurface } from '../../lib/motion';

interface OnboardingModalProps {
  profile: UserProfile;
  onComplete: (updated: UserProfile) => void;
  onSkip: () => void;
}

interface ChatBubble {
  id: string;
  from: 'coach' | 'user';
  text: string;
}

const NATIVE_LANGUAGES = ['Bahasa Indonesia', 'English', 'Japanese', 'Other'];

const GOALS = [
  { id: 'IELTS / JLPT Exam', desc: 'Target band or level score with mock tests' },
  { id: 'Career & Meetings', desc: 'Sound crisp in standups and interviews' },
  { id: 'Daily Fluency', desc: 'Speak naturally with fewer pauses & fillers' },
  { id: 'Travel & Social', desc: 'Real-world roleplays and casual chat' },
];

const EN_LEVELS = ['Band 6.0', 'Band 6.5', 'Band 7.0', 'Band 7.5', 'Band 8.0', 'Band 8.5'];
const JA_LEVELS = ['JLPT N5', 'JLPT N4', 'JLPT N3', 'JLPT N2', 'JLPT N1'];
const DAILY_MINUTES = [5, 10, 15, 20];

const INITIAL_HISTORY: ChatBubble[] = [
  {
    id: 'intro-welcome',
    from: 'coach',
    text: "Hey there! Let's get to know each other and build your personal speaking plan.",
  },
  {
    id: 'intro-q0',
    from: 'coach',
    text: 'Which language do you want to speak more fluently?',
  },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  profile,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState(0);
  const [targetLanguage, setTargetLanguage] = useState<Language>(profile.target_language || 'en');
  const [nativeLanguage, setNativeLanguage] = useState(profile.native_language || 'Bahasa Indonesia');
  const [name, setName] = useState(profile.name && profile.name !== 'Learner' ? profile.name : '');
  const [nameError, setNameError] = useState('');
  const [goal, setGoal] = useState(profile.goal || 'Daily Fluency');
  const [targetLevel, setTargetLevel] = useState(
    profile.target_level || (profile.target_language === 'ja' ? 'JLPT N3' : 'Band 7.5')
  );
  const [dailyMinutes, setDailyMinutes] = useState(profile.daily_goal_minutes || 10);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [history, setHistory] = useState<ChatBubble[]>(INITIAL_HISTORY);

  const scrollRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);

  const coachAvatar = targetLanguage === 'ja' ? '/assets/coach-yuki.jpg' : '/assets/coach-sarah-3d.jpg';
  const coachName = targetLanguage === 'ja' ? 'Yuki' : 'Sarah';
  const progressPct = [15, 34, 54, 76, 94, 100][Math.min(step, 5)];
  const isIndo = nativeLanguage === 'Bahasa Indonesia';

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [history, step]);

  const handleSkipClick = useCallback(async () => {
    try {
      await api.updateProfile({ onboarding_completed: true });
    } catch {
      // Allow skipping even if API is momentarily unavailable
    }
    onSkip();
  }, [onSkip]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void handleSkipClick();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSkipClick]);

  const appendAnswerAndNext = (userAnswer: string, nextCoachPrompt: string) => {
    setHistory((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, from: 'user', text: userAnswer },
      { id: `c-${Date.now() + 1}`, from: 'coach', text: nextCoachPrompt },
    ]);
  };

  const handleBack = () => {
    if (step <= 0 || saving) return;
    setNameError('');
    setSaveError('');
    setHistory((prev) => (prev.length >= 2 ? prev.slice(0, prev.length - 2) : prev));
    setStep((s) => Math.max(0, s - 1));
  };

  const handleSelectTargetLang = (lang: Language) => {
    setTargetLanguage(lang);
    setTargetLevel(lang === 'ja' ? 'JLPT N3' : 'Band 7.5');
    appendAnswerAndNext(
      lang === 'ja' ? '日本語 (Japanese)' : 'English',
      lang === 'ja'
        ? "Awesome choice! I'm Yuki. What's your native language?"
        : "Great choice! I'm Sarah. What's your native language?"
    );
    setStep(1);
  };

  const handleSelectNative = (lang: string) => {
    setNativeLanguage(lang);
    const nextText =
      lang === 'Bahasa Indonesia'
        ? 'Mantap! Aku akan menyertakan penjelasan dalam Bahasa Indonesia agar lebih mudah dipahami. What should I call you?'
        : lang === 'Japanese'
        ? 'いいですね！わかりやすい解説をつけますね。お名前を教えていただけますか？'
        : 'Got it! What should I call you?';
    appendAnswerAndNext(lang, nextText);
    setStep(2);
  };

  const handleSubmitName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      setNameError(
        isIndo ? 'Masukkan nama panggilanmu dulu ya.' : 'Please enter a name to continue.'
      );
      return;
    }
    setNameError('');
    setName(cleaned);
    appendAnswerAndNext(
      cleaned,
      isIndo
        ? `Senang berkenalan, ${cleaned}! Apa tujuan utamamu berlatih speaking?`
        : `Nice to meet you, ${cleaned}! What's your main speaking goal?`
    );
    setStep(3);
  };

  const handleSelectGoal = (g: string) => {
    setGoal(g);
    const isExam = g === 'IELTS / JLPT Exam';
    const levelLabel =
      targetLanguage === 'ja'
        ? isExam
          ? 'target JLPT level'
          : 'comfortable Japanese level'
        : isExam
        ? 'target IELTS band'
        : 'target English fluency level';
    appendAnswerAndNext(
      g,
      isIndo
        ? `Oke! Pilih ${levelLabel} dan durasi latihan harianmu.`
        : `Pick your ${levelLabel} and daily practice time.`
    );
    setStep(4);
  };

  const handleFinish = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      // Pass lang: targetLanguage so onboarding initializes that language's independent track
      const updated = await api.updateProfile({
        lang: targetLanguage,
        name: name.trim() || 'Learner',
        native_language: nativeLanguage,
        target_language: targetLanguage,
        goal,
        target_level: targetLevel,
        daily_goal_minutes: dailyMinutes,
        onboarding_completed: true,
      });
      setStep(5);
      onComplete(updated);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : isIndo
          ? 'Gagal menyimpan pengaturan. Coba lagi sebentar lagi.'
          : 'Could not save your setup. Please check the server and retry.'
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const levelOptions = targetLanguage === 'ja' ? JA_LEVELS : EN_LEVELS;

  return (
    <motion.div
      variants={backdropFade}
      initial="initial"
      animate="animate"
      exit="exit"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Onboarding setup"
    >
      <motion.div
        variants={modalSurface}
        initial="initial"
        animate="animate"
        exit="exit"
        className="liquid-glass w-full max-w-[540px] max-h-[92dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] overflow-hidden"
      >
        {/* Top Progress Header */}
        <div className="px-5 pt-4 pb-3 border-b border-white/[0.1]">
          <div className="flex items-center justify-between gap-3 mb-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {step > 0 && step < 5 && (
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="Go back"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] cursor-pointer press-tactile shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <img
                src={coachAvatar}
                alt={coachName}
                className="w-8 h-8 rounded-full object-cover object-top ring-1 ring-white/20 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-white leading-tight truncate">
                  {coachName} · AI Speaking Coach
                </div>
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {progressPct}% completed
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSkipClick()}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] cursor-pointer press-tactile shrink-0"
            >
              <span>Skip setup</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
            <motion.div
              initial={false}
              animate={{ scaleX: progressPct / 100 }}
              transition={{ duration: MOTION.durations.calm, ease: MOTION.ease }}
              className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#0974df] to-[#32d7c8]"
            />
          </div>
        </div>

        {/* Scrollable Chat Thread */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-3.5">
          {history.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: MOTION.ease }}
              className={`flex items-end gap-2.5 ${
                msg.from === 'user' ? 'justify-end' : 'justify-start'
              }`}
            >
              {msg.from === 'coach' && (
                <img
                  src={coachAvatar}
                  alt={coachName}
                  className="w-7 h-7 rounded-full object-cover object-top shrink-0 border border-white/15"
                />
              )}
              <div
                className={`max-w-[84%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed ${
                  msg.from === 'user'
                    ? 'bg-[#0974df] text-white rounded-br-sm font-medium'
                    : 'bg-[#1c1c1e] text-white border border-white/[0.09] rounded-bl-sm'
                }`}
              >
                {msg.text}
              </div>
            </motion.div>
          ))}
        </div>

        {/* Interactive Reply Area */}
        <div className="border-t border-white/[0.1] bg-[#111113]/80 p-4 sm:p-5">
          {step === 0 && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleSelectTargetLang('en')}
                className="bg-[#161618] border border-white/[0.1] hover:border-[#4da3ff]/60 rounded-2xl p-4 text-left cursor-pointer press-tactile"
              >
                <div className="text-[16px] font-bold text-white">English</div>
                <div className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                  IELTS & Daily · Sarah
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTargetLang('ja')}
                className="bg-[#161618] border border-white/[0.1] hover:border-[#32d7c8]/60 rounded-2xl p-4 text-left cursor-pointer press-tactile"
              >
                <div className="text-[16px] font-bold text-white">日本語</div>
                <div className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                  JLPT & Daily · Yuki
                </div>
              </button>
            </div>
          )}

          {step === 1 && (
            <div className="grid grid-cols-2 gap-2.5">
              {NATIVE_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => handleSelectNative(lang)}
                  className="bg-[#161618] border border-white/[0.1] hover:border-[#4da3ff]/60 rounded-xl px-4 py-3 text-[13.5px] font-semibold text-white text-left flex items-center justify-between cursor-pointer press-tactile"
                >
                  <span>{lang}</span>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              ))}
            </div>
          )}

          {step === 2 && (
            <form onSubmit={handleSubmitName} className="space-y-2">
              <div className="flex gap-2.5">
                <input
                  type="text"
                  autoFocus
                  maxLength={50}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError('');
                  }}
                  placeholder={isIndo ? 'Masukkan nama panggilanmu…' : 'Enter your first name…'}
                  className="flex-1 rounded-xl bg-[#161618] border border-white/[0.16] px-4 py-3 text-[14px] text-white placeholder:text-[var(--text-muted)] focus:border-[#4da3ff] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0974df] hover:bg-[#0066cc] px-5 py-3 text-[14px] font-semibold text-white cursor-pointer press-tactile"
                >
                  <span>Next</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              {nameError && (
                <p className="text-[12.5px] text-[#ffb340] px-1">{nameError}</p>
              )}
            </form>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {GOALS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleSelectGoal(g.id)}
                  className="bg-[#161618] border border-white/[0.1] hover:border-[#4da3ff]/60 rounded-xl px-3.5 py-3 text-left cursor-pointer press-tactile"
                >
                  <div className="text-[13.5px] font-semibold text-white">{g.id}</div>
                  <div className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {g.desc}
                  </div>
                </button>
              ))}
            </div>
          )}

          {step >= 4 && (
            <div className="space-y-4">
              <div>
                <div className="text-[12px] font-semibold text-[var(--text-secondary)] mb-2">
                  {targetLanguage === 'ja' ? 'Target JLPT Level' : 'Target Level / Band'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {levelOptions.map((lvl) => {
                    const active = targetLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setTargetLevel(lvl)}
                        className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold tabular-nums cursor-pointer press-tactile ${
                          active
                            ? 'bg-[#0974df] text-white border border-transparent'
                            : 'bg-[#161618] text-[var(--text-secondary)] border border-white/[0.1] hover:border-white/[0.2]'
                        }`}
                      >
                        {lvl}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[12px] font-semibold text-[var(--text-secondary)] mb-2">
                  {isIndo ? 'Target Latihan Harian' : 'Daily Speaking Goal'}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {DAILY_MINUTES.map((mins) => {
                    const active = dailyMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDailyMinutes(mins)}
                        className={`rounded-xl py-2.5 text-[13px] font-bold tabular-nums cursor-pointer press-tactile ${
                          active
                            ? 'bg-[#30d158]/16 text-[#30d158] border border-[#30d158]/50'
                            : 'bg-[#161618] text-[var(--text-secondary)] border border-white/[0.1] hover:border-white/[0.2]'
                        }`}
                      >
                        {mins} min
                      </button>
                    );
                  })}
                </div>
              </div>

              {saveError && (
                <p className="rounded-xl bg-[#ff453a]/16 border border-[#ff453a]/40 px-3 py-2 text-[12.5px] text-[#ff6961]">
                  {saveError}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleFinish()}
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0974df] hover:bg-[#0066cc] disabled:opacity-60 py-3 px-5 text-[14.5px] font-semibold text-white cursor-pointer press-tactile"
              >
                {saving ? (
                  <span>Building your roadmap…</span>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{isIndo ? 'Mulai Rencana Belajarku' : 'Start My Plan'}</span>
                    <Check className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
