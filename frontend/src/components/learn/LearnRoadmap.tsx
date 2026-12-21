import React from 'react';
import { motion } from 'framer-motion';
import {
  Flame,
  Timer,
  Play,
  CheckCircle2,
  BookOpen,
  Mic,
  SpellCheck,
  MessageSquare,
  ChevronRight,
  Zap,
  Clock,
} from 'lucide-react';
import type { Language, LearningUnit, UnitLesson, UserProfile } from '../../lib/types';
import { riseItem, staggerContainer } from '../../lib/motion';

interface LearnRoadmapProps {
  units: LearningUnit[];
  profile: UserProfile;
  language: Language;
  onStartLesson: (lesson: UnitLesson) => void;
  onStartRoleplay: (scenarioId: string) => void;
  onQuickMagic60: () => void;
}

const LESSON_ICON: Record<UnitLesson['type'], React.ComponentType<{ className?: string }>> = {
  intro: Play,
  reading: BookOpen,
  pronunciation: Mic,
  grammar: SpellCheck,
  roleplay: MessageSquare,
};

const LESSON_LABEL_EN: Record<UnitLesson['type'], string> = {
  intro: 'Intro Module',
  reading: 'Reading',
  pronunciation: 'Pronunciation',
  grammar: 'Grammar',
  roleplay: 'Roleplay',
};

const LESSON_LABEL_JA: Record<UnitLesson['type'], string> = {
  intro: '導入モジュール',
  reading: 'リーディング練習',
  pronunciation: '発音・アクセント練習',
  grammar: '文法クイズ',
  roleplay: 'ロールプレイ',
};

export const LearnRoadmap: React.FC<LearnRoadmapProps> = ({
  units,
  profile,
  language,
  onStartLesson,
  onStartRoleplay,
  onQuickMagic60,
}) => {
  const isJa = language === 'ja';
  const lessonLabel = isJa ? LESSON_LABEL_JA : LESSON_LABEL_EN;

  const track = profile.tracks?.[language];
  const rawTarget = track?.target_level || profile.target_level;
  const displayTargetLevel = isJa
    ? rawTarget && rawTarget.toUpperCase().includes('JLPT')
      ? rawTarget
      : 'JLPT N3'
    : rawTarget && !rawTarget.toUpperCase().includes('JLPT')
    ? rawTarget
    : 'Band 7.5';

  // Use the active language track's own today_minutes & daily_goal_minutes
  const dailyGoal = Math.max(5, track?.daily_goal_minutes || profile.daily_goal_minutes || 10);
  const completedTodayMins = Math.min(
    Math.round(track?.today_minutes ?? profile.today_minutes ?? 0),
    dailyGoal
  );
  const activeStreak = track?.streak_days ?? profile.streak_days;
  const goalPct = Math.min(100, Math.round((completedTodayMins / dailyGoal) * 100));
  const filledSegments = Math.max(
    completedTodayMins > 0 ? 1 : 0,
    Math.min(4, Math.round((completedTodayMins / dailyGoal) * 4))
  );

  const totalLessons = units.reduce((acc, u) => acc + u.lessons.length, 0);
  const completedLessons = units.reduce(
    (acc, u) => acc + u.lessons.filter((l) => l.completed).length,
    0
  );

  const handleLessonClick = (lesson: UnitLesson) => {
    if (lesson.type === 'roleplay' && lesson.scenario_id) {
      onStartRoleplay(lesson.scenario_id);
      return;
    }
    onStartLesson(lesson);
  };

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-7"
    >
      {/* Top Greeting Header (no eyebrow kicker, no duplicate mobile streak or competing violet CTA) */}
      <motion.section
        variants={riseItem}
        className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4"
      >
        <div>
          <h1 className="text-[26px] sm:text-[32px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
            {isJa ? (
              <>
                こんにちは、<span className="whitespace-nowrap">{profile.name}さん！</span>
              </>
            ) : (
              <>Hey {profile.name}!</>
            )}
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1">
            <span className="text-[var(--text-primary)] font-semibold tabular-nums">
              {completedLessons}/{totalLessons}
            </span>{' '}
            {isJa ? 'レッスン完了 · 目標 ' : 'lessons completed · Target '}
            <span className="text-[var(--text-primary)] font-semibold">
              {displayTargetLevel}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Hidden on <sm because mobile header already shows the streak flame */}
          <div className="hidden sm:inline-flex items-center gap-1.5 min-h-[40px] rounded-full bg-[#ff9f0a]/16 border border-[#ffb340]/35 px-3.5 text-[13.5px] font-bold text-[#ffb340] tabular-nums">
            <Flame className="w-4 h-4 fill-amber-500/20" />
            <span>{activeStreak}</span>
            <span className="text-[11px] font-semibold text-amber-200/85">
              {isJa ? '日連続' : 'day streak'}
            </span>
          </div>

          {/* Secondary outlined 60s Magic shortcut (keeps hero Start Lesson as single primary Cobalt CTA) */}
          <button
            type="button"
            onClick={onQuickMagic60}
            className="inline-flex items-center gap-2 min-h-[40px] rounded-full bg-[#161618] hover:bg-[#1f1f22] border border-white/[0.14] px-4 text-[13.5px] font-semibold text-white cursor-pointer press-tactile"
          >
            <Timer className="w-4 h-4 text-[#4da3ff]" />
            <span>{isJa ? '60秒スピーチ' : 'Start 60s Magic'}</span>
          </button>
        </div>
      </motion.section>

      {/* Daily Goal 4-Segment Progress Card */}
      <motion.section
        variants={riseItem}
        className="surface-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              {isJa ? '今日の目標' : 'Daily Speaking Goal'}
            </span>
            <span className="rounded-full bg-white/[0.07] border border-[var(--border-hairline)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
              {completedTodayMins}/{dailyGoal} {isJa ? '分' : 'min'}
            </span>
          </div>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
            {completedTodayMins >= dailyGoal
              ? isJa
                ? '今日の目標を達成しました！ボーナスXPが有効です。'
                : 'Goal hit for today — bonus XP active on every drill.'
              : isJa
              ? `今日のストリーク達成まであと ${dailyGoal - completedTodayMins} 分`
              : `${dailyGoal - completedTodayMins} min left today to lock in your streak.`}
          </p>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-[250px] shrink-0">
          <div className="grid grid-cols-4 gap-1.5 flex-1">
            {[0, 1, 2, 3].map((seg) => (
              <div
                key={seg}
                className={`h-2 rounded-full ${
                  seg < filledSegments
                    ? 'bg-gradient-to-r from-[#0974df] to-[#32d7c8]'
                    : 'bg-white/[0.1]'
                }`}
              />
            ))}
          </div>
          <span className="text-[13px] font-bold tabular-nums text-[var(--text-primary)] w-10 text-right">
            {goalPct}%
          </span>
        </div>
      </motion.section>

      {/* Vertical Numbered Unit Spine */}
      <div className="relative space-y-8">
        {units.map((unit, unitIdx) => {
          const introLesson = unit.lessons.find((l) => l.type === 'intro') || unit.lessons[0];
          const stepLessons = unit.lessons.filter((l) => l.id !== introLesson?.id);
          const unitDone = unit.lessons.filter((l) => l.completed).length;
          const allUnitDone = unit.lessons.length > 0 && unitDone === unit.lessons.length;
          const fallbackAvatar = isJa ? '/assets/coach-yuki.jpg' : '/assets/coach-sarah.jpg';
          const coachPhoto = unit.coach_avatar || fallbackAvatar;
          const isLastUnit = unitIdx === units.length - 1;

          return (
            <motion.section
              key={unit.id}
              variants={riseItem}
              className="relative grid grid-cols-[40px_1fr] sm:grid-cols-[52px_1fr] gap-3 sm:gap-5"
            >
              {/* Spine Column */}
              <div className="relative flex flex-col items-center">
                <div
                  className={`relative z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center font-bold text-[15px] tabular-nums border-2 ${
                    allUnitDone
                      ? 'bg-[#30d158]/16 border-[#30d158] text-[#30d158]'
                      : unitIdx === 0 || unitDone > 0
                      ? 'bg-[#0a84ff]/16 border-[#4da3ff] text-white'
                      : 'bg-[#161618] border-white/[0.16] text-[var(--text-secondary)]'
                  }`}
                >
                  {allUnitDone ? <CheckCircle2 className="w-5 h-5" /> : unit.number}
                </div>
                {!isLastUnit && (
                  <div className="w-[2px] flex-1 mt-2 -mb-8 bg-gradient-to-b from-[var(--border-strong)] via-[var(--border-hairline)] to-transparent" />
                )}
              </div>

              {/* Unit Content Column */}
              <div className="min-w-0 space-y-3.5 pb-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pt-1.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[12px] font-bold text-[var(--text-muted)] tabular-nums shrink-0">
                      Unit {unit.number}
                    </span>
                    <span className="h-3.5 w-px bg-[var(--border-strong)]" />
                    <h2 className="text-[18px] sm:text-[20px] font-bold tracking-[-0.015em] text-[var(--text-primary)] truncate">
                      {unit.title}
                    </h2>
                  </div>
                  <span className="text-[12px] font-semibold text-[var(--text-muted)] tabular-nums">
                    {unitDone}/{unit.lessons.length} {isJa ? '完了' : 'done'}
                  </span>
                </div>

                {/* Hero Introductory Module Card — Opaque Apple Graphite */}
                {introLesson && (
                  <div className="relative rounded-[24px] overflow-hidden border border-white/[0.12] bg-[#161618] shadow-[0_12px_32px_-16px_rgba(0,0,0,0.8)] group">
                    <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] lg:grid-cols-[260px_1fr]">
                      <div className="relative h-36 sm:h-44 md:h-full md:min-h-[192px] overflow-hidden bg-[#111113]">
                        <img
                          src={coachPhoto}
                          alt={unit.coach_name}
                          className="w-full h-full object-cover object-[center_20%] hover-zoom-img"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#161618]/90 via-[#161618]/15 to-transparent md:bg-gradient-to-r md:from-transparent md:via-[#161618]/20 md:to-[#161618]" />
                        <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#30d158]" />
                          <span>{unit.coach_name}</span>
                        </div>
                      </div>

                      <div className="relative p-4 sm:p-6 flex flex-col justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#0a84ff]/16 border border-[#4da3ff]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#4da3ff]">
                              <Play className="w-3 h-3 fill-current" />
                              {lessonLabel[introLesson.type]}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] tabular-nums">
                              <Clock className="w-3 h-3" />
                              {introLesson.duration_min} {isJa ? '分' : 'min'}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[12px] text-[#ffb340] tabular-nums font-semibold">
                              <Zap className="w-3 h-3" />+{introLesson.xp_reward} XP
                            </span>
                            {introLesson.completed && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#30d158]/16 text-[#30d158] px-2 py-0.5 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                {isJa ? '完了' : 'Done'}
                              </span>
                            )}
                          </div>
                          <h3 className="text-[19px] sm:text-[21px] font-bold tracking-[-0.015em] text-white leading-snug">
                            {introLesson.title}
                          </h3>
                          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1 leading-relaxed max-w-[56ch]">
                            {introLesson.subtitle || unit.subtitle}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleLessonClick(introLesson)}
                            className={`inline-flex items-center justify-center gap-2 min-h-[42px] rounded-full px-6 py-2 text-[14px] font-semibold cursor-pointer press-tactile ${
                              unitIdx === 0 && !introLesson.completed
                                ? 'bg-[#0974df] hover:bg-[#0066cc] text-white shadow-[0_8px_20px_-8px_rgba(9,116,223,0.65)]'
                                : 'bg-[#0a84ff]/16 hover:bg-[#0974df] border border-[#4da3ff]/35 text-white'
                            }`}
                          >
                            <Play className="w-4 h-4 fill-current" />
                            <span>
                              {introLesson.completed
                                ? isJa
                                  ? '復習する'
                                  : 'Review Lesson'
                                : isJa
                                ? 'レッスンを始める'
                                : 'Start Lesson'}
                            </span>
                          </button>
                          {introLesson.best_score !== undefined && introLesson.best_score > 0 && (
                            <span className="text-[12.5px] font-semibold text-[#30d158] tabular-nums">
                              {isJa
                                ? `最高: ${introLesson.best_score}%`
                                : `Best: ${introLesson.best_score}%`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Connected Lesson Step Rows — Opaque Apple Graphite */}
                {stepLessons.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {stepLessons.map((lesson) => {
                      const Icon = LESSON_ICON[lesson.type] || BookOpen;
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => handleLessonClick(lesson)}
                          className="surface-card hover-lift press-tactile rounded-[20px] p-3.5 sm:p-4 flex items-center gap-3 text-left cursor-pointer group"
                        >
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                              lesson.completed
                                ? 'bg-[#30d158]/15 border-[#30d158]/35 text-[#30d158]'
                                : lesson.type === 'grammar'
                                ? 'bg-[#0a84ff]/15 border-[#4da3ff]/30 text-[#4da3ff]'
                                : lesson.type === 'pronunciation'
                                ? 'bg-[#ff9f0a]/15 border-[#ffb340]/30 text-[#ffb340]'
                                : 'bg-white/[0.05] border-white/[0.1] text-[var(--text-secondary)]'
                            }`}
                          >
                            {lesson.completed ? (
                              <CheckCircle2 className="w-5 h-5" />
                            ) : (
                              <Icon className="w-[18px] h-[18px]" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="text-[11px] font-medium text-[var(--text-muted)] leading-none mb-1">
                              {lessonLabel[lesson.type]}
                            </div>
                            <div className="text-[13.5px] font-semibold text-white truncate">
                              {lesson.title}
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                              <span>
                                {lesson.duration_min} {isJa ? '分' : 'min'}
                              </span>
                              <span className="text-[#ffb340] font-semibold">
                                +{lesson.xp_reward} XP
                              </span>
                              {lesson.best_score !== undefined && lesson.best_score > 0 && (
                                <span className="rounded-full bg-[#30d158]/15 text-[#30d158] px-1.5 py-0.5 text-[10.5px] font-bold">
                                  {lesson.best_score}%
                                </span>
                              )}
                            </div>
                          </div>

                          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-white shrink-0 transition-colors" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.section>
          );
        })}
      </div>
    </motion.div>
  );
};
