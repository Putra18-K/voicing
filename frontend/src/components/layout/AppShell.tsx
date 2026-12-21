import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Compass,
  Phone,
  User,
  Flame,
  Zap,
  Timer,
  Radio,
  Cpu,
} from 'lucide-react';
import type { HealthStatus, Language, MainTab, UserProfile } from '../../lib/types';
import { MOTION } from '../../lib/motion';
import { VoicingLogo } from './VoicingLogo';

interface AppShellProps {
  activeTab: MainTab;
  onTabChange: (t: MainTab) => void;
  language: Language;
  onLanguageChange: (l: Language) => void;
  profile: UserProfile;
  health: HealthStatus | null;
  onQuickMagic60: () => void;
  hideMobileNav?: boolean;
  inLiveCall?: boolean;
  isOnMagic60?: boolean;
  scrollResetKey?: string;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  id: MainTab;
  label: string;
  labelJa: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'learn', label: 'Learn', labelJa: '学ぶ', icon: BookOpen },
  { id: 'practice', label: 'Practice', labelJa: '練習', icon: Compass },
  { id: 'call', label: 'Call', labelJa: '通話', icon: Phone },
  { id: 'profile', label: 'Profile', labelJa: 'プロフィール', icon: User },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeTab,
  onTabChange,
  language,
  onLanguageChange,
  profile,
  health,
  onQuickMagic60,
  hideMobileNav = false,
  inLiveCall = false,
  isOnMagic60 = false,
  scrollResetKey,
  children,
}) => {
  const mainRef = useRef<HTMLElement>(null);
  const isJa = language === 'ja';
  const isLiveGemini = profile.voice_engine === 'gemini_live' && Boolean(health?.gemini_configured);
  const engineOnline = Boolean(health && health.status === 'ok');

  const enTrack = profile.tracks?.en;
  const jaTrack = profile.tracks?.ja;
  const activeXp = profile.tracks ? profile.tracks[language].xp : profile.xp;
  const activeStreak = profile.tracks ? profile.tracks[language].streak_days : profile.streak_days;

  useEffect(() => {
    if (scrollResetKey === undefined) return;
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [scrollResetKey]);

  const lockHint = isJa
    ? '言語を切り替えるには通話を終了してください'
    : 'End call to switch language';

  const renderLangSwitch = (compact = false) => (
    <div
      className={`relative grid grid-cols-2 rounded-full p-0.5 shrink-0 ${
        compact
          ? 'bg-white/[0.06] border border-white/[0.12] min-w-[128px] min-h-[38px]'
          : 'bg-white/[0.06] border border-white/[0.12] w-full min-h-[40px]'
      } ${inLiveCall ? 'opacity-50' : ''}`}
      role="group"
      aria-label={isJa ? '学習言語' : 'Target language'}
      title={inLiveCall ? lockHint : undefined}
    >
      {(['en', 'ja'] as const).map((lang) => {
        const active = language === lang;
        return (
          <button
            key={lang}
            type="button"
            disabled={inLiveCall}
            onClick={() => onLanguageChange(lang)}
            className={`relative z-10 flex items-center justify-center rounded-full whitespace-nowrap shrink-0 font-semibold transition-colors ${
              compact ? 'px-3 py-1 text-[12px]' : 'px-2.5 py-1.5 text-[12px]'
            } ${inLiveCall ? 'cursor-not-allowed' : 'cursor-pointer'} ${
              active ? 'text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={compact ? 'lang-pill-mobile' : 'lang-pill'}
                transition={MOTION.springPop}
                className="liquid-glass-pill absolute inset-0 -z-10 rounded-full"
              />
            )}
            <span>{lang === 'en' ? 'EN' : '日本語'}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-black text-white flex flex-col lg:flex-row apple-studio-bg">
      {/* Desktop Floating iOS 26 Liquid Glass Sidebar Rail */}
      <div className="hidden lg:block w-[264px] shrink-0 h-screen sticky top-0 p-3.5 select-none z-20">
        <aside className="liquid-glass h-full rounded-[28px] px-3.5 py-5 flex flex-col">
          <div className="px-2 mb-7">
            <VoicingLogo size={34} showWordmark showBadge />
          </div>

          <nav className="flex flex-col gap-1" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-[14px] font-medium cursor-pointer press-tactile ${
                    active
                      ? 'text-white'
                      : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                      className="liquid-glass-pill absolute inset-0 rounded-2xl"
                    />
                  )}
                  <Icon
                    className={`relative z-10 w-[18px] h-[18px] shrink-0 ${
                      active ? 'text-[#4da3ff]' : 'text-[var(--text-muted)]'
                    }`}
                  />
                  <span className="relative z-10 whitespace-nowrap font-semibold">
                    {isJa ? item.labelJa : item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Primary Cobalt Quick 60s Magic CTA (quiet glass when already on Magic60) */}
          <button
            type="button"
            onClick={onQuickMagic60}
            className={`mt-5 w-full flex items-center justify-center gap-2 rounded-full font-semibold text-[13.5px] min-h-[42px] px-4 cursor-pointer press-tactile ${
              isOnMagic60
                ? 'bg-white/[0.06] border border-white/[0.12] text-[var(--text-secondary)] hover:text-white'
                : 'bg-[#0974df] hover:bg-[#0066cc] text-white shadow-[0_6px_18px_-6px_rgba(9,116,223,0.55)]'
            }`}
          >
            <Timer className="w-4 h-4" />
            <span>{isJa ? '60秒スピーチ' : '60s Magic'}</span>
          </button>

          {/* Bottom Utility Stack */}
          <div className="mt-auto flex flex-col gap-3 pt-4 border-t border-white/[0.1]">
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] px-1 mb-1.5">
                {isJa ? '学習言語トラック' : 'Language Track'}
              </p>
              {renderLangSwitch(false)}
              {/* Parallel independent EN / JA XP mini-readouts */}
              {enTrack && jaTrack && (
                <div className="mt-2 grid grid-cols-2 gap-1.5 px-1 text-[10.5px] tabular-nums">
                  <div
                    className={`flex items-center justify-between rounded-lg px-2 py-1 ${
                      language === 'en'
                        ? 'bg-[#0a84ff]/14 text-[#4da3ff] font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span>EN</span>
                    <span>{enTrack.xp} XP</span>
                  </div>
                  <div
                    className={`flex items-center justify-between rounded-lg px-2 py-1 ${
                      language === 'ja'
                        ? 'bg-[#0a84ff]/14 text-[#4da3ff] font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span>JA</span>
                    <span>{jaTrack.xp} XP</span>
                  </div>
                </div>
              )}
            </div>

            {/* Active Track Compact Streak & XP */}
            <div className="rounded-2xl bg-white/[0.05] border border-white/[0.09] p-3 grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#ff9f0a]/15 flex items-center justify-center shrink-0">
                  <Flame className="w-4 h-4 text-[#ffb340]" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-bold leading-tight tabular-nums text-white">
                    {activeStreak}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    {isJa ? '連続日' : 'Streak'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#0a84ff]/16 flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4 text-[#4da3ff]" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-bold leading-tight tabular-nums text-white">
                    {activeXp}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">XP</div>
                </div>
              </div>
            </div>

            {/* Voice Engine Status Pill */}
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px]">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  engineOnline
                    ? isLiveGemini
                      ? 'bg-[#30d158]'
                      : 'bg-[#32d7c8]'
                    : 'bg-[#ffb340]'
                }`}
              />
              {isLiveGemini ? (
                <Radio className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
              )}
              <span className="text-[var(--text-secondary)] truncate font-medium">
                {engineOnline
                  ? isLiveGemini
                    ? 'Gemini Live'
                    : isJa
                    ? 'ハイブリッド'
                    : 'Hybrid Local'
                  : isJa
                  ? '接続中…'
                  : 'Connecting…'}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile / Tablet Sticky Floating Liquid Glass Top Header */}
      <div className="lg:hidden sticky top-0 z-30 px-3 pt-2.5 pb-1">
        <header className="liquid-glass rounded-full flex items-center justify-between pl-2.5 pr-2 py-1.5">
          <VoicingLogo size={28} showWordmark />
          <div className="flex items-center gap-2">
            {renderLangSwitch(true)}
            <div className="inline-flex items-center gap-1 min-h-[38px] rounded-full bg-[#ff9f0a]/16 border border-[#ffb340]/30 px-3 text-[12.5px] font-bold text-[#ffb340] tabular-nums">
              <Flame className="w-3.5 h-3.5" />
              <span>{activeStreak}</span>
            </div>
          </div>
        </header>
      </div>

      {/* Content Layer Workspace (Opaque Neutral Graphite cards live on top of subtle studio canvas) */}
      <main
        ref={mainRef}
        className={`flex-1 min-w-0 min-h-[calc(100dvh-70px)] lg:min-h-screen ${
          hideMobileNav ? 'pb-4' : 'pb-28'
        } lg:pb-10 overflow-x-clip`}
      >
        <div className="mx-auto w-full max-w-[1140px] px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
          {children}
        </div>
      </main>

      {/* Mobile iPhone iOS 26 Floating Liquid Glass Pill Tab Bar + Scroll Edge Fade */}
      {!hideMobileNav && (
        <>
          <div
            className="lg:hidden fixed bottom-0 inset-x-0 h-24 pointer-events-none z-20 scroll-edge-bottom"
            aria-hidden="true"
          />
          <nav
            className="lg:hidden fixed bottom-3 left-1/2 -translate-x-1/2 w-[min(92vw,376px)] z-30 liquid-glass rounded-full px-1.5 py-1.5 mb-[env(safe-area-inset-bottom)]"
            aria-label="Mobile navigation"
          >
            <div className="grid grid-cols-4 gap-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTabChange(item.id)}
                    className={`relative z-10 flex flex-col items-center justify-center gap-0.5 min-h-[48px] py-1 rounded-full cursor-pointer press-tactile ${
                      active ? 'text-white' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="mobile-nav-pill"
                        transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                        className="liquid-glass-pill absolute inset-0 -z-10 rounded-full"
                      />
                    )}
                    <Icon
                      className={`w-[19px] h-[19px] ${
                        active ? 'text-[#4da3ff]' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    <span className="text-[10.5px] font-semibold whitespace-nowrap leading-none">
                      {isJa ? item.labelJa : item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}
    </div>
  );
};
