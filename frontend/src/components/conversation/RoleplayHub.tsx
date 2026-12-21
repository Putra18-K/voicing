import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Briefcase,
  Coffee,
  Film,
  GraduationCap,
  Heart,
  Home,
  MessageSquare,
  MessageSquarePlus,
  Plane,
  Search,
  ShoppingBag,
  Sparkles,
  Train,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { backdropFade, modalSurface, MOTION } from '../../lib/motion';
import type { Language, RoleplayScenario } from '../../lib/types';

interface RoleplayHubProps {
  scenarios: RoleplayScenario[];
  language: Language;
  onSelectScenario: (s: RoleplayScenario) => void;
  onStartCustom: (customPrompt: string, title: string) => void;
}

type FilterTab = 'all' | 'roleplay' | 'theme';

const DIFFICULTY_STYLES: Record<RoleplayScenario['difficulty'], string> = {
  Beginner: 'border-[#30d158]/35 bg-[#30d158]/12 text-[#30d158]',
  Intermediate: 'border-[#ff9f0a]/35 bg-[#ff9f0a]/12 text-[#ffb340]',
  Advanced: 'border-[#4da3ff]/35 bg-[#0a84ff]/14 text-[#4da3ff]',
};

const DIFFICULTY_LABELS_JA: Record<RoleplayScenario['difficulty'], string> = {
  Beginner: '初級',
  Intermediate: '中級',
  Advanced: '上級',
};

function getCoachAvatar(coachName: string, language: Language): string {
  const lower = coachName.toLowerCase();
  if (lower.includes('kenji')) return '/assets/coach-kenji.jpg';
  if (lower.includes('emma')) return '/assets/coach-emma.jpg';
  if (lower.includes('yuki') || language === 'ja') return '/assets/coach-yuki.jpg';
  return '/assets/coach-sarah.jpg';
}

function getScenarioTheme(scenario: RoleplayScenario): {
  icon: React.FC<{ className?: string }>;
  tint: string;
} {
  const text = `${scenario.id} ${scenario.title} ${scenario.subtitle}`.toLowerCase();
  if (/coffee|cafe|カフェ/.test(text))
    return { icon: Coffee, tint: 'bg-[#ff9f0a]/14 text-[#ffb340] border-[#ff9f0a]/25' };
  if (/job|interview|standup|feedback|work|coworker|elevator|面接|ビジネス|会議|仕事/.test(text))
    return { icon: Briefcase, tint: 'bg-[#0a84ff]/14 text-[#4da3ff] border-[#4da3ff]/25' };
  if (/airport|flight|travel|hotel|空港|旅行|ホテル/.test(text))
    return { icon: Plane, tint: 'bg-sky-500/14 text-sky-300 border-sky-400/25' };
  if (/shinkansen|train|station|新幹線|駅|電車/.test(text))
    return { icon: Train, tint: 'bg-[#32d7c8]/14 text-[#32d7c8] border-[#32d7c8]/25' };
  if (/izakaya|restaurant|meal|food|dining|order|居酒屋|レストラン|食事|注文/.test(text))
    return { icon: Utensils, tint: 'bg-orange-500/14 text-orange-300 border-orange-400/25' };
  if (/konbini|shop|checkout|buy|コンビニ|買い物|会計/.test(text))
    return { icon: ShoppingBag, tint: 'bg-rose-500/14 text-rose-300 border-rose-400/25' };
  if (/home|apartment|rent|hometown|アパート|部屋|地元|ふるさと/.test(text))
    return { icon: Home, tint: 'bg-[#30d158]/14 text-[#30d158] border-[#30d158]/25' };
  if (/movie|film|music|hobby|hobbies|映画|趣味/.test(text))
    return { icon: Film, tint: 'bg-sky-500/14 text-sky-200 border-sky-400/25' };
  if (/jlpt|ielts|exam|study|試験/.test(text))
    return { icon: GraduationCap, tint: 'bg-[#32d7c8]/14 text-[#32d7c8] border-[#32d7c8]/25' };
  if (/health|doctor|friend|family|病院|健康|家族/.test(text))
    return { icon: Heart, tint: 'bg-[#ff453a]/14 text-[#ff6961] border-[#ff453a]/25' };
  return { icon: MessageSquare, tint: 'bg-[#0a84ff]/14 text-[#4da3ff] border-[#4da3ff]/25' };
}

export const RoleplayHub: React.FC<RoleplayHubProps> = ({
  scenarios,
  language,
  onSelectScenario,
  onStartCustom,
}) => {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const isJa = language === 'ja';

  useEffect(() => {
    if (!showCustomModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCustomModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCustomModal]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scenarios.filter((s) => {
      if (filter !== 'all' && s.category !== filter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.coach_role.toLowerCase().includes(q)
      );
    });
  }, [scenarios, filter, query]);

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = customTitle.trim();
    const prompt = customPrompt.trim();
    if (!title || !prompt) return;
    setShowCustomModal(false);
    setCustomTitle('');
    setCustomPrompt('');
    onStartCustom(prompt, title);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            {isJa ? (
              <>
                実践トピック &amp; <span className="text-[#4da3ff]">ロールプレイ</span>
              </>
            ) : (
              <>
                Spoken practice on <span className="text-[#4da3ff]">real topics</span>
              </>
            )}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {isJa
              ? '日本語のテーマ・東京ロールプレイがすべて無料で使い放題です。'
              : 'Every theme and real-life roleplay unlocked locally — zero paywalls.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCustomModal(true)}
          className="press-tactile inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#0974df] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0066cc]"
        >
          <MessageSquarePlus className="h-4 w-4" />
          {isJa ? 'カスタム作成' : 'Custom Roleplay'}
        </button>
      </div>

      {/* Liquid Glass Filter Segmented Pill & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="liquid-glass inline-flex rounded-full p-1">
          {(
            [
              { id: 'all', label: `${isJa ? 'すべて' : 'All'} (${scenarios.length})` },
              {
                id: 'roleplay',
                label: `${isJa ? 'ロールプレイ' : 'Role-plays'} (${scenarios.filter((s) => s.category === 'roleplay').length})`,
              },
              {
                id: 'theme',
                label: `${isJa ? 'テーマ' : 'Themes'} (${scenarios.filter((s) => s.category === 'theme').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`relative min-h-[34px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                filter === tab.id ? 'text-white' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              {filter === tab.id && (
                <motion.span
                  layoutId="roleplay-filter-pill"
                  transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                  className="liquid-glass-pill absolute inset-0 rounded-full"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isJa ? 'シナリオを検索…' : 'Search scenarios…'}
            className="w-full rounded-full border border-[var(--border-hairline)] bg-[#161618] py-2 pl-9 pr-4 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
          />
        </div>
      </div>

      {/* Opaque Graphite Scenarios Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((scenario) => {
          const avatar = getCoachAvatar(scenario.coach_name, scenario.language);
          const theme = getScenarioTheme(scenario);
          const Icon = theme.icon;
          return (
            <button
              key={scenario.id}
              type="button"
              onClick={() => onSelectScenario(scenario)}
              className="surface-card hover-lift press-tactile group flex flex-col justify-between rounded-2xl p-4 text-left"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${theme.tint}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="text-[11px] font-semibold tracking-wide text-[#4da3ff] uppercase">
                        {scenario.category === 'roleplay'
                          ? isJa
                            ? 'ロールプレイ'
                            : 'Role-play'
                          : isJa
                            ? 'テーマ'
                            : 'Theme'}
                      </span>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <img
                          src={avatar}
                          alt={scenario.coach_name}
                          className="h-4 w-4 rounded-full object-cover object-top ring-1 ring-white/15"
                        />
                        <span>{scenario.coach_name}</span>
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${DIFFICULTY_STYLES[scenario.difficulty]}`}
                  >
                    {isJa ? DIFFICULTY_LABELS_JA[scenario.difficulty] : scenario.difficulty}
                  </span>
                </div>

                <h3 className="mt-3 text-base font-semibold text-white">{scenario.title}</h3>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {scenario.subtitle}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[var(--border-hairline)] pt-3">
                <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] text-[var(--text-muted)] tabular-nums">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {scenario.target_turns} {isJa ? 'ターン' : 'turns'} · {scenario.coach_role}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#4da3ff] transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="surface-card flex flex-col items-center gap-3 rounded-2xl p-8 text-center">
          <Sparkles className="h-6 w-6 text-[#4da3ff]" />
          <p className="text-sm text-[var(--text-secondary)]">
            {isJa
              ? `「${query}」に一致するシナリオが見つかりません。オリジナル作成を試してみましょう。`
              : `No scenarios matched “${query}”. Try creating a custom roleplay!`}
          </p>
          <button
            type="button"
            onClick={() => setShowCustomModal(true)}
            className="press-tactile rounded-full bg-[#0974df] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0066cc]"
          >
            {isJa ? 'カスタム作成を開く' : 'Create Custom Roleplay'}
          </button>
        </div>
      )}

      {/* Custom Roleplay Liquid Glass Modal Sheet */}
      <AnimatePresence>
        {showCustomModal && (
          <motion.div
            {...backdropFade}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            onClick={() => setShowCustomModal(false)}
          >
            <motion.form
              {...modalSurface}
              role="dialog"
              aria-modal="true"
              aria-labelledby="custom-roleplay-title"
              onSubmit={handleCustomSubmit}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass w-full max-w-md rounded-3xl p-6"
            >
              <div className="flex items-center justify-between">
                <h3 id="custom-roleplay-title" className="text-lg font-bold text-white">
                  {isJa ? 'カスタムロールプレイを作成' : 'Create Custom Roleplay'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowCustomModal(false)}
                  className="press-tactile inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-white/10 hover:text-white"
                  aria-label={isJa ? '閉じる' : 'Close modal'}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {isJa
                  ? 'AIコーチが設定した役柄になりきり、文法・発音・語彙のヒントをリアルタイムで返します。'
                  : 'Your AI coach stays in character and gives inline grammar, pronunciation & vocabulary tips.'}
              </p>

              <div className="mt-4 flex flex-col gap-3">
                <div>
                  <label
                    htmlFor="custom-roleplay-name"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {isJa ? 'シナリオ名' : 'Scenario Title'}
                  </label>
                  <input
                    id="custom-roleplay-name"
                    type="text"
                    required
                    maxLength={80}
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder={
                      isJa
                        ? '例: 渋谷でアパートを借りる'
                        : 'e.g. Negotiating a Remote Work Offer'
                    }
                    className="w-full rounded-xl border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="custom-roleplay-prompt"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    {isJa ? 'シチュエーション・コーチの役柄' : 'Roleplay Prompt & Coach Role'}
                  </label>
                  <textarea
                    id="custom-roleplay-prompt"
                    required
                    rows={4}
                    maxLength={500}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder={
                      isJa
                        ? 'あなたは渋谷の親切な不動産スタッフです。私が予算12万円以内の1LDKを探すのを手伝ってください…'
                        : 'You are a hiring manager at a design studio interviewing me for a senior product role…'
                    }
                    className="w-full rounded-xl border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomModal(false)}
                  className="press-tactile min-h-[40px] rounded-full border border-white/16 px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-white"
                >
                  {isJa ? 'キャンセル' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="press-tactile min-h-[40px] rounded-full bg-[#0974df] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0066cc]"
                >
                  {isJa ? '会話を始める' : 'Start Conversation'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
