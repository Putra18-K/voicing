import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookMarked, Flame, GraduationCap, MessageSquare, Timer } from 'lucide-react';
import { api } from './lib/api';
import { MOTION } from './lib/motion';
import type {
  CurriculumResponse,
  HealthStatus,
  Language,
  MainTab,
  PracticeSubTab,
  RoleplayScenario,
  SpeechReport,
  UnitLesson,
  UserProfile,
} from './lib/types';
import { AppShell } from './components/layout/AppShell';
import { OnboardingModal } from './components/onboarding/OnboardingModal';
import { LearnRoadmap } from './components/learn/LearnRoadmap';
import { LessonModal } from './components/learn/LessonModal';
import { Magic60View } from './components/speech/Magic60View';
import { SpeechReportView } from './components/speech/SpeechReportView';
import { LiveCallView } from './components/call/LiveCallView';
import { RoleplayHub } from './components/conversation/RoleplayHub';
import { ConversationView } from './components/conversation/ConversationView';
import { MockTestView } from './components/mocktest/MockTestView';
import { DictionaryView } from './components/dictionary/DictionaryView';
import { ProfileView } from './components/profile/ProfileView';

type ActiveScenario =
  | RoleplayScenario
  | {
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

const PRACTICE_TABS: {
  id: PracticeSubTab;
  label: string;
  labelJa: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'magic60', label: '60s Magic', labelJa: '60秒スピーチ', icon: Timer },
  { id: 'roleplays', label: 'Role-plays', labelJa: 'ロールプレイ', icon: MessageSquare },
  { id: 'mocktest', label: 'Mock Test', labelJa: '模擬試験', icon: GraduationCap },
  { id: 'dictionary', label: 'Dictionary', labelJa: 'マイ辞書', icon: BookMarked },
];

const FALLBACK_PROFILE: UserProfile = {
  name: 'Learner',
  native_language: 'Bahasa Indonesia',
  target_language: 'en',
  goal: 'Daily Fluency',
  target_level: 'Band 7.5',
  daily_goal_minutes: 15,
  voice_engine: 'gemini_live',
  preferred_coach_en: 'Sarah',
  preferred_coach_ja: 'Yuki',
  onboarding_completed: true,
  streak_days: 0,
  xp: 0,
  total_minutes: 0,
  today_minutes: 0,
  has_custom_api_key: false,
};

export default function App() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [language, setLanguage] = useState<Language>('en');
  const [activeTab, setActiveTab] = useState<MainTab>('learn');
  const [practiceTab, setPracticeTab] = useState<PracticeSubTab>('magic60');
  const [curriculum, setCurriculum] = useState<CurriculumResponse | null>(null);
  const [speechCount, setSpeechCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [inLiveCall, setInLiveCall] = useState(false);

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [activeLesson, setActiveLesson] = useState<UnitLesson | null>(null);
  const [activeReport, setActiveReport] = useState<SpeechReport | null>(null);
  const [activeScenario, setActiveScenario] = useState<ActiveScenario | null>(null);

  const loadCurriculum = useCallback(async (lang: Language) => {
    try {
      const [curr, sessions] = await Promise.all([
        api.getCurriculum(lang),
        api.getSessions(lang).catch(() => [] as SpeechReport[]),
      ]);
      setCurriculum(curr);
      setSpeechCount(sessions.length);
    } catch (err) {
      console.error('Failed to load curriculum:', err);
    }
  }, []);

  const refreshProfile = useCallback(async (langOverride?: Language) => {
    try {
      const p = await api.getProfile(langOverride ?? language);
      setProfile(p);
      return p;
    } catch {
      return null;
    }
  }, [language]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [p, h] = await Promise.all([
          api.getProfile(),
          api.health().catch(() => null),
        ]);
        if (cancelled) return;
        const initLang: Language = p.target_language === 'ja' ? 'ja' : 'en';
        setProfile(p);
        setHealth(h);
        setLanguage(initLang);
        setShowOnboarding(!p.onboarding_completed);
        await loadCurriculum(initLang);
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : 'Unable to connect to Voicing backend');
          setProfile(FALLBACK_PROFILE);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadCurriculum]);

  const handleLanguageChange = useCallback(
    async (nextLang: Language) => {
      if (nextLang === language || inLiveCall) return;
      setLanguage(nextLang);
      setActiveReport(null);
      setActiveScenario(null);
      setActiveLesson(null);
      try {
        const [updated] = await Promise.all([
          api.updateProfile({ target_language: nextLang, lang: nextLang }),
          loadCurriculum(nextLang),
        ]);
        setProfile(updated);
      } catch {
        await loadCurriculum(nextLang);
      }
    },
    [language, inLiveCall, loadCurriculum]
  );

  const handleTabChange = useCallback(
    (tab: MainTab) => {
      setActiveReport(null);
      setActiveScenario(null);
      if (tab !== 'call') setInLiveCall(false);
      setActiveTab(tab);
      if (tab === 'profile' || tab === 'learn') {
        void refreshProfile(language);
      }
    },
    [language, refreshProfile]
  );

  const handleQuickMagic60 = useCallback(() => {
    setActiveReport(null);
    setActiveScenario(null);
    setInLiveCall(false);
    setActiveTab('practice');
    setPracticeTab('magic60');
  }, []);

  const handleStartRoleplayById = useCallback(
    (scenarioId: string) => {
      const found = curriculum?.scenarios.find((s) => s.id === scenarioId);
      setActiveLesson(null);
      setActiveReport(null);
      setInLiveCall(false);
      setActiveTab('practice');
      setPracticeTab('roleplays');
      if (found) {
        setActiveScenario(found);
      }
    },
    [curriculum]
  );

  const handleStartCustomRoleplay = useCallback(
    (customPrompt: string, title: string) => {
      const isJa = language === 'ja';
      const nativeLang = profile?.native_language || 'Bahasa Indonesia';
      const showIndo = nativeLang.toLowerCase().includes('indonesia');
      setActiveScenario({
        id: `custom-${Date.now()}`,
        title: title.trim() || (isJa ? 'カスタム会話' : 'Custom Roleplay'),
        subtitle: customPrompt.trim(),
        coach_name: isJa ? 'Yuki' : 'Sarah',
        opening_line: isJa
          ? `こんにちは！今日は「${title.trim() || 'カスタムシナリオ'}」の練習をしましょう。準備ができたら、まず一言話してみてください！`
          : `Hi there! Let's jump right into "${title.trim() || 'your custom scenario'}". Whenever you're ready, kick us off!`,
        opening_translation: isJa
          ? showIndo
            ? `Halo! Yuk latihan "${title.trim() || 'skenario kustom'}" hari ini. Kalau sudah siap, mulai dengan kalimat pertamamu ya!`
            : `Hi! Let's practice "${title.trim() || 'your custom scenario'}" today. Ready? Start us off with your first line!`
          : showIndo
            ? `Halo! Mari langsung mulai skenario "${title.trim() || 'skenario kustom'}". Silakan mulai duluan kapan pun kamu siap!`
            : '',
        suggested_hints: isJa
          ? ['こんにちは、今日はよろしくお願いします。', 'すみません、少し教えていただけますか？']
          : ['Hi! Thanks for taking the time to meet with me today.', "I'd love to walk through the details together."],
        target_turns: 4,
        custom_scenario: customPrompt.trim(),
      });
    },
    [language, profile?.native_language]
  );

  const handleLessonCompleted = useCallback(
    async (score: number) => {
      if (!activeLesson) return;
      try {
        await api.completeLesson(activeLesson.id, score, language);
      } catch (err) {
        console.error('Failed to persist lesson completion:', err);
      }
      await Promise.all([refreshProfile(language), loadCurriculum(language)]);
    },
    [activeLesson, language, refreshProfile, loadCurriculum]
  );

  const handleReportReady = useCallback(
    async (report: SpeechReport) => {
      setActiveScenario(null);
      setInLiveCall(false);
      setActiveReport(report);
      setSpeechCount((c) => c + 1);
      await refreshProfile(report.language || language);
    },
    [language, refreshProfile]
  );

  const scrollResetKey = `${activeTab}-${practiceTab}-${activeReport?.session_id ?? ''}-${activeScenario?.id ?? ''}-${language}-${inLiveCall ? 'live' : 'idle'}`;

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4">
          <div className="liquid-glass h-12 w-12 rounded-2xl flex items-center justify-center">
            <Flame className="h-6 w-6 text-[#4da3ff] animate-pulse" />
          </div>
          <p className="text-sm text-[var(--text-secondary)]">Loading Voicing...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={handleTabChange}
        language={language}
        onLanguageChange={handleLanguageChange}
        profile={profile}
        health={health}
        onQuickMagic60={handleQuickMagic60}
        hideMobileNav={inLiveCall}
        inLiveCall={inLiveCall}
        isOnMagic60={activeTab === 'practice' && practiceTab === 'magic60' && !activeReport && !activeScenario}
        scrollResetKey={scrollResetKey}
      >
        {bootError && (
          <div className="mb-4 rounded-2xl border border-amber-500/30 bg-amber-500/12 px-4 py-3 text-sm text-amber-200 flex items-center justify-between gap-3">
            <span>Backend connection notice: {bootError}. Start the FastAPI server on port 8787.</span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="press-tactile rounded-xl bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30"
            >
              Retry
            </button>
          </div>
        )}

        {activeReport ? (
          <motion.div
            key={`report-${activeReport.session_id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: MOTION.durations.quick, ease: MOTION.ease }}
          >
            <SpeechReportView
              report={activeReport}
              onBack={() => setActiveReport(null)}
              onSavedWord={() => void refreshProfile(language)}
            />
          </motion.div>
        ) : activeScenario ? (
          <motion.div
            key={`conv-${activeScenario.id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: MOTION.durations.quick, ease: MOTION.ease }}
          >
            <ConversationView
              scenario={activeScenario}
              language={language}
              onBack={() => setActiveScenario(null)}
              onCompleteReport={handleReportReady}
            />
          </motion.div>
        ) : (
          <motion.div
            key={`${activeTab}-${language}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durations.quick, ease: MOTION.ease }}
          >
            {activeTab === 'learn' && (
              <LearnRoadmap
                units={curriculum?.units ?? []}
                profile={profile}
                language={language}
                onStartLesson={(lesson) => {
                  if (lesson.type === 'roleplay' && lesson.scenario_id) {
                    handleStartRoleplayById(lesson.scenario_id);
                  } else {
                    setActiveLesson(lesson);
                  }
                }}
                onStartRoleplay={handleStartRoleplayById}
                onQuickMagic60={handleQuickMagic60}
              />
            )}

            {activeTab === 'practice' && (
              <div className="space-y-4 sm:space-y-5">
                {/* Apple iOS 26 Liquid Glass Segmented Switcher */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h1 className="text-2xl font-bold tracking-[-0.025em] text-white shrink-0">
                    {language === 'ja' ? 'スピーキング練習' : 'Practice'}
                  </h1>

                  <div
                    role="tablist"
                    aria-label={language === 'ja' ? '練習モード' : 'Practice modes'}
                    className="liquid-glass scroll-fade-x flex items-center gap-1 overflow-x-auto rounded-full p-1 pr-6 sm:pr-1"
                  >
                    {PRACTICE_TABS.map((t) => {
                      const Icon = t.icon;
                      const active = practiceTab === t.id;
                      return (
                        <button
                          key={t.id}
                          role="tab"
                          type="button"
                          aria-selected={active}
                          onClick={() => setPracticeTab(t.id)}
                          className={`press-tactile relative flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs sm:text-sm font-medium ${
                            active ? 'text-white' : 'text-[var(--text-secondary)] hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="practice-subtab"
                              transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                              className="liquid-glass-pill absolute inset-0 rounded-full"
                            />
                          )}
                          <Icon
                            className={`relative z-10 h-4 w-4 shrink-0 ${
                              active ? 'text-[#4da3ff]' : 'text-current'
                            }`}
                          />
                          <span className="relative z-10">
                            {language === 'ja' ? t.labelJa : t.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {practiceTab === 'magic60' && (
                  <Magic60View
                    prompts={curriculum?.prompts ?? []}
                    language={language}
                    speechCount={speechCount}
                    onReportReady={handleReportReady}
                    onOpenHistory={() => handleTabChange('profile')}
                  />
                )}

                {practiceTab === 'roleplays' && (
                  <RoleplayHub
                    scenarios={curriculum?.scenarios ?? []}
                    language={language}
                    onSelectScenario={(s) => setActiveScenario(s)}
                    onStartCustom={handleStartCustomRoleplay}
                  />
                )}

                {practiceTab === 'mocktest' && (
                  <MockTestView
                    mockTests={curriculum?.mock_tests ?? []}
                    language={language}
                    onReportReady={handleReportReady}
                  />
                )}

                {practiceTab === 'dictionary' && <DictionaryView language={language} />}
              </div>
            )}

            {activeTab === 'call' && (
              <LiveCallView
                language={language}
                profile={profile}
                health={health}
                onCallFinished={handleReportReady}
                onOpenHistory={() => handleTabChange('profile')}
                onActiveCallChange={setInLiveCall}
              />
            )}

            {activeTab === 'profile' && (
              <ProfileView
                profile={profile}
                language={language}
                health={health}
                onProfileUpdated={(updated) => {
                  setProfile(updated);
                  if (updated.target_language !== language) {
                    void handleLanguageChange(updated.target_language);
                  }
                }}
                onOpenReport={(report) => setActiveReport(report)}
                onReplayOnboarding={() => setShowOnboarding(true)}
                onSwitchLanguage={handleLanguageChange}
              />
            )}
          </motion.div>
        )}
      </AppShell>

      <AnimatePresence>
        {activeLesson && (
          <LessonModal
            lesson={activeLesson}
            language={language}
            onClose={() => setActiveLesson(null)}
            onCompleted={handleLessonCompleted}
            onLaunchRoleplay={handleStartRoleplayById}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showOnboarding && (
          <OnboardingModal
            profile={profile}
            onComplete={async (updated) => {
              setProfile(updated);
              setShowOnboarding(false);
              if (updated.target_language !== language) {
                setLanguage(updated.target_language);
                await loadCurriculum(updated.target_language);
              }
            }}
            onSkip={async () => {
              setShowOnboarding(false);
              try {
                const updated = await api.updateProfile({ onboarding_completed: true, lang: language });
                setProfile(updated);
              } catch {
                // ignore
              }
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}
