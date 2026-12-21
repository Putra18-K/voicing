import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Bar,
  BarChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Award,
  BookOpen,
  Check,
  Clock,
  Download,
  Flame,
  History,
  KeyRound,
  Loader2,
  Mic,
  Phone,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react';
import { api } from '../../lib/api';
import { MOTION } from '../../lib/motion';
import type {
  AnalyticsResponse,
  HealthStatus,
  Language,
  LanguageTrackProgress,
  SpeechReport,
  UserProfile,
  VoiceEngineMode,
} from '../../lib/types';

interface ProfileViewProps {
  profile: UserProfile;
  language: Language;
  health: HealthStatus | null;
  onProfileUpdated: (p: UserProfile) => void;
  onOpenReport: (r: SpeechReport) => void;
  onReplayOnboarding: () => void;
  onSwitchLanguage?: (lang: Language) => void;
}

// Monochromatic Apple Cobalt heatmap intensity ramp
const HEAT_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-white/[0.06] hover:bg-white/12',
  1: 'bg-[#0a84ff]/25 hover:bg-[#0a84ff]/35',
  2: 'bg-[#0a84ff]/45 hover:bg-[#0a84ff]/55',
  3: 'bg-[#0a84ff]/70 hover:bg-[#0a84ff]/82',
  4: 'bg-[#0a84ff] hover:bg-[#4da3ff]',
};

const AXIS_LABELS_JA: Record<string, string> = {
  Pronunciation: '発音',
  Fluency: '流暢さ',
  Grammar: '文法',
  Vocabulary: '語彙',
  Content: '内容',
};

const TARGET_LEVELS_EN = ['Band 6.0', 'Band 6.5', 'Band 7.0', 'Band 7.5', 'Band 8.0', 'Band 8.5'];
const TARGET_LEVELS_JA = ['JLPT N5', 'JLPT N4', 'JLPT N3', 'JLPT N2', 'JLPT N1'];

function getScoreBadgeClasses(score: number): string {
  if (score >= 80) return 'border-[#30d158]/35 bg-[#30d158]/14 text-[#30d158]';
  if (score >= 60) return 'border-[#ff9f0a]/35 bg-[#ff9f0a]/14 text-[#ffb340]';
  return 'border-[#ff453a]/35 bg-[#ff453a]/14 text-[#ff6961]';
}

function formatHistoryTimestamp(iso: string, isJa: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(isJa ? 'ja-JP' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  language,
  health,
  onProfileUpdated,
  onOpenReport,
  onReplayOnboarding,
  onSwitchLanguage,
}) => {
  const isJa = language === 'ja';
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [sessions, setSessions] = useState<SpeechReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAxis, setSelectedAxis] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<{
    date: string;
    minutes: number;
  } | null>(null);
  const [trendMode, setTrendMode] = useState<'score' | 'minutes'>('score');

  const [historyQuery, setHistoryQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(10);

  const activeTrack: LanguageTrackProgress | undefined = profile.tracks?.[language];
  const initialTargetLevel =
    activeTrack?.target_level ||
    (isJa
      ? /JLPT|N[1-5]/i.test(profile.target_level)
        ? profile.target_level
        : 'JLPT N3'
      : /Band/i.test(profile.target_level)
        ? profile.target_level
        : 'Band 7.5');

  const [name, setName] = useState(profile.name);
  const [nativeLanguage, setNativeLanguage] = useState(
    profile.native_language === 'Indonesian' ? 'Bahasa Indonesia' : profile.native_language
  );
  const [dailyGoal, setDailyGoal] = useState(
    activeTrack?.daily_goal_minutes ?? profile.daily_goal_minutes
  );
  const [targetLevel, setTargetLevel] = useState(initialTargetLevel);
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineMode>(profile.voice_engine);
  const [customApiKey, setCustomApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [removingKey, setRemovingKey] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const savingRef = useRef(false);

  useEffect(() => {
    setName(profile.name);
    setNativeLanguage(
      profile.native_language === 'Indonesian' ? 'Bahasa Indonesia' : profile.native_language
    );
    const tr = profile.tracks?.[language];
    setDailyGoal(tr?.daily_goal_minutes ?? profile.daily_goal_minutes);
    setTargetLevel(
      tr?.target_level ||
        (language === 'ja'
          ? /JLPT|N[1-5]/i.test(profile.target_level)
            ? profile.target_level
            : 'JLPT N3'
          : /Band/i.test(profile.target_level)
            ? profile.target_level
            : 'Band 7.5')
    );
    setVoiceEngine(profile.voice_engine);
  }, [profile, language]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [a, s] = await Promise.all([api.getAnalytics(language), api.getSessions(language)]);
      setAnalytics(a);
      setSessions(s);
    } catch {
      // keep existing UI gracefully
    } finally {
      setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    loadData();
    setVisibleCount(10);
    setHistoryQuery('');
  }, [loadData]);

  const sessionCount = analytics?.total_sessions ?? sessions.length;
  const hasRealSessions = sessionCount > 0;

  const radarData = useMemo(() => {
    if (!hasRealSessions || !analytics?.radar?.length) return [];
    return analytics.radar.map((item) => ({
      ...item,
      displayMetric: isJa ? AXIS_LABELS_JA[item.metric] || item.metric : item.metric,
    }));
  }, [analytics, hasRealSessions, isJa]);

  const trendData = useMemo(() => analytics?.trend || [], [analytics]);
  const hasTrendActivity = useMemo(
    () => trendData.some((d) => d.score > 0 || d.minutes > 0),
    [trendData]
  );

  const sessionTypeLabels: Record<SpeechReport['session_type'], string> = {
    magic60: isJa ? '60秒スピーチ' : '60s Magic',
    call: isJa ? 'ライブ通話' : 'Live Call',
    roleplay: isJa ? 'ロールプレイ' : 'Roleplay',
    mocktest: isJa ? '模擬試験' : 'Mock Test',
  };

  const filteredSessions = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.prompt.toLowerCase().includes(q) ||
        sessionTypeLabels[s.session_type].toLowerCase().includes(q)
    );
  }, [sessions, historyQuery, sessionTypeLabels]);

  const displayedSessions = filteredSessions.slice(0, visibleCount);

  const estimatedLevelLabel = useMemo(() => {
    if (!hasRealSessions) return '—';
    if (isJa) return analytics?.current_jlpt || '—';
    const band = analytics?.current_band ?? 0;
    return band > 0 ? band.toFixed(1) : '—';
  }, [analytics, hasRealSessions, isJa]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSavedNotice(null);
    setSettingsError(null);
    try {
      const patch: Partial<UserProfile> & { gemini_api_key?: string; lang?: Language } = {
        lang: language,
        name: name.trim() || profile.name,
        native_language: nativeLanguage,
        daily_goal_minutes: dailyGoal,
        target_level: targetLevel,
        voice_engine: voiceEngine,
      };
      if (customApiKey.trim()) {
        patch.gemini_api_key = customApiKey.trim();
      }
      const updated = await api.updateProfile(patch);
      setCustomApiKey('');
      onProfileUpdated(updated);
      setSavedNotice(isJa ? '設定を保存しました！' : 'Settings saved!');
      window.setTimeout(() => setSavedNotice(null), 2800);
    } catch (err) {
      setSettingsError(
        err instanceof Error
          ? err.message
          : isJa
            ? '設定の保存に失敗しました。'
            : 'Failed to save settings. Please try again.'
      );
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  const handleRemoveSavedKey = async () => {
    if (removingKey || savingRef.current) return;
    setRemovingKey(true);
    setSettingsError(null);
    setSavedNotice(null);
    try {
      const updated = await api.updateProfile({ gemini_api_key: '', lang: language });
      setCustomApiKey('');
      onProfileUpdated(updated);
      setSavedNotice(isJa ? '保存済みAPIキーを削除しました。' : 'Saved API key removed.');
      window.setTimeout(() => setSavedNotice(null), 2800);
    } catch (err) {
      setSettingsError(
        err instanceof Error
          ? err.message
          : isJa
            ? 'APIキーの削除に失敗しました。'
            : 'Failed to remove API key.'
      );
    } finally {
      setRemovingKey(false);
    }
  };

  const handleExportJson = async () => {
    if (exporting) return;
    setExporting(true);
    setSettingsError(null);
    try {
      let payload: Record<string, unknown>;
      try {
        payload = await api.exportAllData();
      } catch {
        payload = {
          exported_at: new Date().toISOString(),
          language,
          profile,
          analytics,
          sessions,
        };
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `voicing-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setSettingsError(
        err instanceof Error
          ? err.message
          : isJa
            ? 'エクスポートに失敗しました。'
            : 'Export failed.'
      );
    } finally {
      setExporting(false);
    }
  };

  const enTrack = profile.tracks?.en;
  const jaTrack = profile.tracks?.ja;
  const targetOptions = isJa ? TARGET_LEVELS_JA : TARGET_LEVELS_EN;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 pb-6">
      {/* Hero Summary Card */}
      <div className="surface-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#0974df] text-xl font-bold text-white shadow-sm sm:h-16 sm:w-16 sm:text-2xl">
              {(profile.name || 'S').slice(0, 1).toUpperCase()}
            </div>
            <div>
              <h1 className="text-xl font-bold text-white sm:text-2xl">{profile.name}</h1>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                {isJa ? '目標' : 'Target'}:{' '}
                <span className="font-semibold text-[#32d7c8]">{targetLevel}</span> ·{' '}
                {isJa ? '日本語トラック (JLPT)' : 'English Track (IELTS)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#ff9f0a]/35 bg-[#ff9f0a]/12 px-3.5 py-1.5 text-xs font-semibold text-[#ffb340] tabular-nums">
              <Flame className="h-4 w-4" />
              {isJa
                ? `${analytics?.streak_days ?? activeTrack?.streak_days ?? profile.streak_days}日連続`
                : `${analytics?.streak_days ?? activeTrack?.streak_days ?? profile.streak_days} day streak`}
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#4da3ff]/35 bg-[#0a84ff]/14 px-3.5 py-1.5 text-xs font-semibold text-[#4da3ff] tabular-nums">
              <Zap className="h-4 w-4" />
              {analytics?.xp ?? activeTrack?.xp ?? profile.xp} XP
            </div>
          </div>
        </div>

        {/* Clean divider-separated KPI strip */}
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--border-hairline)] pt-5 sm:grid-cols-4">
          <div>
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-[var(--text-muted)]">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#4da3ff]" />
              {isJa ? '累計発話 (分)' : 'Minutes'}
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {analytics?.total_minutes ?? activeTrack?.total_minutes ?? profile.total_minutes}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-[var(--text-muted)]">
              <Mic className="h-3.5 w-3.5 shrink-0 text-[#30d158]" />
              {isJa ? 'セッション数' : 'Sessions'}
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">{sessionCount}</div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-[var(--text-muted)]">
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#32d7c8]" />
              {isJa ? '保存した単語' : 'Words Saved'}
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {analytics?.words_saved ?? activeTrack?.words_saved ?? 0}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-[var(--text-muted)]">
              <Award className="h-3.5 w-3.5 shrink-0 text-[#32d7c8]" />
              {isJa ? '推定 JLPT' : 'Est. Band'}
            </div>
            <div className="mt-1 text-2xl font-bold text-[#32d7c8] tabular-nums">
              {estimatedLevelLabel}
            </div>
          </div>
        </div>
      </div>

      {/* Parallel Language Tracks Card (Apple Health / Fitness+ Style) */}
      {(enTrack || jaTrack) && (
        <section aria-label={isJa ? '並列学習トラック' : 'Parallel Language Tracks'}>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              {isJa ? '並列学習トラック（独立進捗）' : 'Parallel Language Tracks'}
            </h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              {isJa ? 'タップして切替' : 'Tap to switch track'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                {
                  lang: 'en' as Language,
                  title: 'English Track',
                  subtitle: 'IELTS · Daily Fluency',
                  badge: 'EN',
                  track: enTrack,
                  avatar: '/assets/coach-sarah.jpg',
                },
                {
                  lang: 'ja' as Language,
                  title: '日本語トラック',
                  subtitle: 'JLPT · ビジネス日本語',
                  badge: 'JA',
                  track: jaTrack,
                  avatar: '/assets/coach-yuki.jpg',
                },
              ] as const
            ).map(({ lang, title, subtitle, badge, track, avatar }) => {
              if (!track) return null;
              const isCurrent = language === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onSwitchLanguage?.(lang)}
                  className={`press-tactile hover-lift flex flex-col gap-3.5 rounded-2xl border p-4 text-left ${
                    isCurrent
                      ? 'border-[#0974df] bg-[#161618] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12)] ring-1 ring-[#0974df]/45'
                      : 'border-[var(--border-hairline)] bg-[#161618]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <img
                        src={avatar}
                        alt={title}
                        className="h-10 w-10 shrink-0 rounded-full object-cover object-top ring-1 ring-white/15"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-white">{title}</span>
                          <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {badge}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">{subtitle}</div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                        isCurrent
                          ? 'bg-[#0a84ff]/18 text-[#4da3ff]'
                          : 'bg-white/[0.06] text-[var(--text-secondary)]'
                      }`}
                    >
                      {track.target_level}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-2 border-t border-[var(--border-hairline)] pt-3 text-center">
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">XP</div>
                      <div className="mt-0.5 text-xs font-bold text-white tabular-nums">
                        {track.xp}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {isJa ? '連続' : 'Streak'}
                      </div>
                      <div className="mt-0.5 text-xs font-bold text-[#ffb340] tabular-nums">
                        {track.streak_days}d
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {isJa ? '分数' : 'Min'}
                      </div>
                      <div className="mt-0.5 text-xs font-bold text-white tabular-nums">
                        {Math.round(track.total_minutes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {isJa ? 'レッスン' : 'Lessons'}
                      </div>
                      <div className="mt-0.5 text-xs font-bold text-[#32d7c8] tabular-nums">
                        {track.lessons_completed}/20
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {isJa ? '単語' : 'Words'}
                      </div>
                      <div className="mt-0.5 text-xs font-bold text-[#4da3ff] tabular-nums">
                        {track.words_saved}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Analytics Bento: 5-Axis Radar + Trend Bar Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 5-Axis Speaking Radar Card */}
        <div className="surface-card flex flex-col justify-between rounded-3xl p-5 lg:col-span-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">
                  {isJa ? '5軸スピーキングレーダー' : '5-Axis Speaking Radar'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isJa
                    ? '最新セッション vs 過去7日間平均'
                    : 'Latest session vs 7-day rolling average'}
                </p>
              </div>
              {hasRealSessions && (
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#0a84ff]" />
                    {isJa ? '最新' : 'Latest'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full border border-dashed border-[#32d7c8]" />
                    {isJa ? '7日平均' : '7-day Avg'}
                  </span>
                </div>
              )}
            </div>

            {!hasRealSessions ? (
              <div className="mt-4 flex min-h-[250px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[#111113] p-6 text-center">
                <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0a84ff]/15 text-[#4da3ff]">
                  <Mic className="h-6 w-6" />
                </div>
                <p className="mt-3 max-w-xs text-sm font-semibold text-white">
                  {isJa ? 'まだ分析データがありません' : 'Unlock your 5-Axis Speaking Radar'}
                </p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--text-secondary)]">
                  {isJa
                    ? '最初の「60秒スピーチ」または「ライブ通話」を完了すると、5つの能力バランスが表示されます。'
                    : 'Complete your first 60s Magic speech or Live Call to unlock real scores across all 5 axes.'}
                </p>
              </div>
            ) : (
              <div className="mt-2 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="rgba(255,255,255,0.09)" />
                    <PolarAngleAxis
                      dataKey="displayMetric"
                      tick={{ fill: '#b4b4c8', fontSize: 11 }}
                    />
                    <Radar
                      name={isJa ? '7日平均' : '7-Day Avg'}
                      dataKey="average"
                      stroke="#32d7c8"
                      strokeDasharray="4 4"
                      fill="#32d7c8"
                      fillOpacity={0.08}
                      animationDuration={280}
                    />
                    <Radar
                      name={isJa ? '最新' : 'Latest'}
                      dataKey="latest"
                      stroke="#4da3ff"
                      fill="#0a84ff"
                      fillOpacity={0.32}
                      animationDuration={280}
                    />
                    <Tooltip
                      contentStyle={{
                        background: '#1f1f22',
                        border: '1px solid rgba(255,255,255,0.14)',
                        borderRadius: 12,
                        color: '#ffffff',
                        fontSize: 12,
                      }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {hasRealSessions && (
            <div className="mt-3">
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {radarData.map((axis) => {
                  const active = selectedAxis === axis.metric;
                  return (
                    <button
                      key={axis.metric}
                      type="button"
                      onClick={() => setSelectedAxis(active ? null : axis.metric)}
                      className={`press-tactile min-h-[46px] rounded-xl border px-2 py-2 text-center ${
                        active
                          ? 'border-[#0974df] bg-[#0a84ff]/16'
                          : 'border-[var(--border-hairline)] bg-[#111113] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="text-[10px] leading-tight font-medium text-[var(--text-secondary)]">
                        {axis.displayMetric}
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                        {Math.round(axis.latest)}%
                      </div>
                    </button>
                  );
                })}
              </div>
              {selectedAxis && (
                <p className="mt-2.5 text-xs text-[#4da3ff]">
                  {isJa ? AXIS_LABELS_JA[selectedAxis] || selectedAxis : selectedAxis}:{' '}
                  {isJa ? '最新' : 'latest'}{' '}
                  <span className="font-semibold tabular-nums">
                    {radarData.find((d) => d.metric === selectedAxis)?.latest}%
                  </span>{' '}
                  vs {isJa ? '7日平均' : '7-day avg'}{' '}
                  <span className="font-semibold tabular-nums">
                    {radarData.find((d) => d.metric === selectedAxis)?.average}%
                  </span>
                </p>
              )}
            </div>
          )}
        </div>

        {/* Trend Bar Chart + Monochromatic Cobalt Heatmap */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          <div className="surface-card rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">
                  {isJa ? '学習トレンド' : 'Practice Trend'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {trendMode === 'score'
                    ? isJa
                      ? '日別の平均スコア (%)'
                      : 'Daily average score (%)'
                    : isJa
                      ? '日別のスピーキング時間 (分)'
                      : 'Daily speaking minutes'}
                </p>
              </div>
              <div className="liquid-glass inline-flex rounded-full p-1">
                {(['score', 'minutes'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTrendMode(m)}
                    className={`relative min-h-[30px] rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      trendMode === m ? 'text-white' : 'text-[var(--text-muted)] hover:text-white'
                    }`}
                  >
                    {trendMode === m && (
                      <motion.span
                        layoutId="profile-trend-pill"
                        transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                        className="liquid-glass-pill absolute inset-0 rounded-full"
                      />
                    )}
                    <span className="relative z-10">
                      {m === 'score' ? (isJa ? 'スコア' : 'Score') : isJa ? '分数' : 'Minutes'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {!hasTrendActivity ? (
              <div className="mt-3 flex h-40 items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[#111113] px-4 text-center text-xs text-[var(--text-muted)]">
                {isJa
                  ? '練習を記録すると日別グラフがここに表示されます。'
                  : 'Your daily score and speaking time chart will appear after your first session.'}
              </div>
            ) : (
              <div className="mt-3 h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendData} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#b4b4c8', fontSize: 11 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#9898a6', fontSize: 10 }}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      contentStyle={{
                        background: '#1f1f22',
                        border: '1px solid rgba(255,255,255,0.14)',
                        borderRadius: 12,
                        color: '#ffffff',
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey={trendMode}
                      fill={trendMode === 'score' ? '#0a84ff' : '#32d7c8'}
                      radius={[6, 6, 2, 2]}
                      animationDuration={280}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* 30-Day Activity Heatmap (Monochromatic Apple Cobalt Ramp) */}
          <div className="surface-card rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">
                {isJa ? '30日間 学習ヒートマップ' : '30-Day Consistency Heatmap'}
              </h2>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {selectedCell
                  ? `${selectedCell.date}: ${selectedCell.minutes}${isJa ? '分' : ' min'}`
                  : isJa
                    ? '少 → 多'
                    : 'Less → More'}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-10 gap-1.5">
              {(analytics?.heatmap?.length
                ? analytics.heatmap
                : Array.from({ length: 30 }, (_, i) => ({
                    date: `Day ${i + 1}`,
                    day: i + 1,
                    minutes: 0,
                    level: 0 as 0,
                  }))
              ).map((cell) => {
                const isSelected = selectedCell?.date === cell.date;
                return (
                  <button
                    key={cell.date}
                    type="button"
                    aria-label={`${cell.date}: ${cell.minutes} ${isJa ? '分' : 'minutes'}`}
                    onClick={() =>
                      setSelectedCell(isSelected ? null : { date: cell.date, minutes: cell.minutes })
                    }
                    onMouseEnter={() =>
                      setSelectedCell({ date: cell.date, minutes: cell.minutes })
                    }
                    className={`aspect-square rounded-md border transition-transform active:scale-95 ${
                      isSelected ? 'border-white/75 ring-1 ring-white/40' : 'border-white/5'
                    } ${HEAT_COLORS[cell.level]}`}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Speech & Call History Feed */}
      <div className="surface-card rounded-3xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#4da3ff]" />
            <h2 className="text-base font-bold text-white">
              {isJa ? 'スピーチ & 通話履歴' : 'Speech & Call History'}
            </h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              ({filteredSessions.length})
            </span>
          </div>

          {sessions.length > 0 && (
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => {
                  setHistoryQuery(e.target.value);
                  setVisibleCount(10);
                }}
                placeholder={isJa ? '履歴を検索…' : 'Filter history…'}
                className="w-full rounded-full border border-[var(--border-hairline)] bg-[#111113] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
              />
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-[var(--text-secondary)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#4da3ff]" />
            {isJa ? '履歴を読み込み中…' : 'Loading history…'}
          </div>
        ) : displayedSessions.length === 0 ? (
          <p className="rounded-2xl bg-[#111113] p-6 text-center text-sm text-[var(--text-secondary)]">
            {sessions.length === 0
              ? isJa
                ? 'まだ完了したセッションはありません。60秒スピーチ、ライブ通話、または模擬試験を始めましょう！'
                : 'No completed sessions yet. Record a 60s Magic speech, finish a Live Call, or take a Mock Test!'
              : isJa
                ? '検索条件に一致する履歴が見つかりません。'
                : 'No history items match your search.'}
          </p>
        ) : (
          <>
            <div className="divide-y divide-[var(--border-hairline)]">
              {displayedSessions.map((s) => {
                const ts = formatHistoryTimestamp(s.created_at, isJa);
                const badgeClass = getScoreBadgeClasses(s.overall_score);
                return (
                  <button
                    key={s.session_id}
                    type="button"
                    onClick={() => onOpenReport(s)}
                    className="press-tactile flex w-full items-center justify-between gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0a84ff]/14 text-[#4da3ff]">
                        {s.session_type === 'call' ? (
                          <Phone className="h-4 w-4" />
                        ) : s.session_type === 'mocktest' ? (
                          <Award className="h-4 w-4" />
                        ) : (
                          <Mic className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-white">{s.prompt}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                          <span>{sessionTypeLabels[s.session_type]}</span>
                          <span>·</span>
                          <span className="tabular-nums">{s.duration_sec}s</span>
                          <span>·</span>
                          <span className="tabular-nums">
                            {s.jlpt_level
                              ? `JLPT ${s.jlpt_level}`
                              : `Band ${s.band_score.toFixed(1)}`}
                          </span>
                          {ts && (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">{ts}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold tabular-nums ${badgeClass}`}
                    >
                      {s.overall_score}%
                    </div>
                  </button>
                );
              })}
            </div>

            {filteredSessions.length > visibleCount && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 10)}
                  className="press-tactile min-h-[38px] rounded-full border border-[var(--border-strong)] bg-[#111113] px-5 py-2 text-xs font-semibold text-white hover:bg-white/10"
                >
                  {isJa
                    ? `もっと見る（残り ${filteredSessions.length - visibleCount} 件）`
                    : `Show more (${filteredSessions.length - visibleCount} remaining)`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Achievements Grid */}
      <div className="surface-card rounded-3xl p-5">
        <div className="mb-4 flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#ffb340]" />
          <h2 className="text-base font-bold text-white">{isJa ? '実績バッジ' : 'Achievements'}</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(analytics?.achievements || []).map((ach) => {
            const pct = Math.min(100, Math.round((ach.progress / Math.max(1, ach.target)) * 100));
            return (
              <div
                key={ach.id}
                className={`rounded-2xl border p-4 ${
                  ach.unlocked
                    ? 'border-[#ff9f0a]/40 bg-[#ff9f0a]/10'
                    : 'border-[var(--border-hairline)] bg-[#111113]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-semibold text-white">{ach.title}</div>
                  {ach.unlocked && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ff9f0a]/20 px-2 py-0.5 text-[10px] font-semibold text-[#ffb340]">
                      <Sparkles className="h-3 w-3" />
                      {isJa ? '達成' : 'Unlocked'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{ach.description}</p>
                <div className="mt-3 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className={`h-full origin-left rounded-full ${
                        ach.unlocked ? 'bg-[#ff9f0a]' : 'bg-[#0a84ff]'
                      }`}
                      style={{ transform: `scaleX(${pct / 100})` }}
                    />
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {ach.progress}/{ach.target}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Settings Card (per-language Target Level + Daily Goal saved with lang!) */}
      <form onSubmit={handleSaveSettings} className="surface-card space-y-5 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#4da3ff]" />
            <h2 className="text-base font-bold text-white">
              {isJa ? 'スタジオ設定' : 'Studio Settings'}
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onReplayOnboarding}
              className="press-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[#111113] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {isJa ? '初期設定を再表示' : 'Replay Onboarding'}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportJson}
              className="press-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[#111113] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-white disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {isJa ? '全データを出力 (JSON)' : 'Export My Data (JSON)'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="settings-display-name"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {isJa ? '表示名' : 'Display Name'}
            </label>
            <input
              id="settings-display-name"
              type="text"
              maxLength={50}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] px-3.5 py-2.5 text-sm text-white focus:border-[#0974df] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="settings-native-lang"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {isJa ? '母語（翻訳言語）' : 'Native Language'}
            </label>
            <select
              id="settings-native-lang"
              value={nativeLanguage}
              onChange={(e) => setNativeLanguage(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] px-3.5 py-2.5 text-sm text-white focus:border-[#0974df] focus:outline-none"
            >
              <option value="Bahasa Indonesia">Bahasa Indonesia</option>
              <option value="English">English</option>
              <option value="Japanese">日本語 (Japanese)</option>
              <option value="Spanish">Español</option>
              <option value="Hindi">हिन्दी</option>
              <option value="Korean">한국어</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-target-level"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {isJa ? '目標レベル（日本語トラック）' : 'Target Level (English Track)'}
            </label>
            <select
              id="settings-target-level"
              value={targetLevel}
              onChange={(e) => setTargetLevel(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] px-3.5 py-2.5 text-sm text-white focus:border-[#0974df] focus:outline-none"
            >
              {targetOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-daily-goal"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {isJa ? '1日の目標（分・日本語）' : 'Daily Goal (minutes · EN)'}
            </label>
            <select
              id="settings-daily-goal"
              value={dailyGoal}
              onChange={(e) => setDailyGoal(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] px-3.5 py-2.5 text-sm text-white focus:border-[#0974df] focus:outline-none"
            >
              <option value={5}>{isJa ? '5分 / 日（気軽）' : '5 min / day (Casual)'}</option>
              <option value={10}>{isJa ? '10分 / 日（標準）' : '10 min / day (Steady)'}</option>
              <option value={15}>{isJa ? '15分 / 日（集中）' : '15 min / day (Focused)'}</option>
              <option value={30}>{isJa ? '30分 / 日（本格）' : '30 min / day (Intensive)'}</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="settings-voice-engine"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {isJa ? '既定の音声エンジン' : 'Default Voice Engine'}
            </label>
            <select
              id="settings-voice-engine"
              value={voiceEngine}
              onChange={(e) => setVoiceEngine(e.target.value as VoiceEngineMode)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] px-3.5 py-2.5 text-sm text-white focus:border-[#0974df] focus:outline-none"
            >
              <option value="gemini_live">
                {isJa ? 'Gemini ライブ音声' : 'Gemini Live Native Audio'}{' '}
                {health?.gemini_configured
                  ? isJa
                    ? '(利用可能)'
                    : '(Ready)'
                  : isJa
                    ? '(キー未設定)'
                    : '(Needs Key)'}
              </option>
              <option value="hybrid_local">
                {isJa
                  ? 'ハイブリッド音声 (音声認識 + Edge-TTS)'
                  : 'Hybrid Local Voice (SpeechRecognition + Edge-TTS)'}
              </option>
            </select>
          </div>
        </div>

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="settings-api-key"
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#ffb340]" />
              {isJa
                ? 'カスタム Gemini API キー（任意・ローカル SQLite に保存）'
                : 'Custom Gemini API Key (optional, stored locally in SQLite)'}
            </label>
            {profile.has_custom_api_key && (
              <button
                type="button"
                disabled={removingKey}
                onClick={handleRemoveSavedKey}
                className="press-tactile inline-flex items-center gap-1 rounded-full border border-[#ff453a]/35 bg-[#ff453a]/12 px-2.5 py-1 text-[11px] font-semibold text-red-100 hover:bg-[#ff453a]/20 disabled:opacity-50"
              >
                {removingKey ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                {isJa ? '保存済みキーを削除' : 'Remove Saved Key'}
              </button>
            )}
          </div>
          <input
            id="settings-api-key"
            type="password"
            value={customApiKey}
            onChange={(e) => setCustomApiKey(e.target.value)}
            placeholder={
              profile.has_custom_api_key
                ? isJa
                  ? '••••••••••••••••（保存済み・更新する場合のみ入力）'
                  : '•••••••••••••••• (Saved locally — enter new key to replace)'
                : health?.gemini_configured
                  ? isJa
                    ? 'サーバー環境の GEMINI_API_KEY を使用中（任意で上書き）'
                    : 'Using server environment GEMINI_API_KEY (optional override)'
                  : isJa
                    ? 'AIza... キーを入力してライブ音声とAI添削を有効化'
                    : 'Paste AIza... key to unlock Gemini Live & multimodal grading'
            }
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#111113] px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
          />
        </div>

        {settingsError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#ff453a]/35 bg-[#ff453a]/12 px-3.5 py-2.5 text-xs text-red-100"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff6961]" />
            <span>{settingsError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="press-tactile inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#0974df] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0066cc] disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isJa ? '設定を保存' : 'Save Settings'}
          </button>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#30d158]">
              <Check className="h-4 w-4" />
              {savedNotice}
            </span>
          )}
        </div>
      </form>
    </div>
  );
};
