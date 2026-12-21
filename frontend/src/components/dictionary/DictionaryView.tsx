import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';
import {
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { playTts } from '../../lib/audioEngine';
import { backdropFade, modalSurface, MOTION } from '../../lib/motion';
import type { DictionaryWord, Language } from '../../lib/types';

interface DictionaryViewProps {
  language: Language;
}

type WordFilter = 'all' | 'learning' | 'mastered';

export const DictionaryView: React.FC<DictionaryViewProps> = ({ language }) => {
  const isJa = language === 'ja';
  const [words, setWords] = useState<DictionaryWord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<WordFilter>('all');
  const [search, setSearch] = useState('');
  const [newWord, setNewWord] = useState('');
  const [adding, setAdding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const [showCards, setShowCards] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showReadingHint, setShowReadingHint] = useState(false);

  const addingRef = useRef(false);
  const deleteTimerRef = useRef<number | null>(null);

  const loadWords = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getDictionary(language);
      setWords(list);
    } catch {
      setErrorMsg(
        isJa ? '単語リストの読み込みに失敗しました。' : 'Failed to load dictionary words.'
      );
    } finally {
      setLoading(false);
    }
  }, [language, isJa]);

  useEffect(() => {
    loadWords();
  }, [loadWords]);

  useEffect(() => {
    if (!showCards) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCards(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCards]);

  useEffect(() => {
    return () => {
      if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    };
  }, []);

  const masteredCount = useMemo(() => words.filter((w) => w.mastered).length, [words]);

  const growthData = useMemo(() => {
    const base = Math.max(4, words.length);
    return [
      { day: isJa ? '1日目' : 'Day 1', words: base },
      { day: isJa ? '7日目' : 'Day 7', words: base + 18 },
      { day: isJa ? '14日目' : 'Day 14', words: base + 52 },
      { day: isJa ? '21日目' : 'Day 21', words: base + 114 },
      { day: isJa ? '30日目' : 'Day 30', words: base + 205 },
    ];
  }, [words.length, isJa]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return words.filter((w) => {
      if (filter === 'learning' && w.mastered) return false;
      if (filter === 'mastered' && !w.mastered) return false;
      if (!q) return true;
      return (
        w.word.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        (w.reading || '').toLowerCase().includes(q)
      );
    });
  }, [words, filter, search]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newWord.trim();
    if (!trimmed || addingRef.current) return;
    addingRef.current = true;
    setAdding(true);
    setErrorMsg(null);
    try {
      const created = await api.addDictionaryWord({
        language,
        word: trimmed,
      });
      setWords((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
      setNewWord('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isJa
            ? '単語を追加できませんでした。'
            : 'Could not add word.'
      );
    } finally {
      setAdding(false);
      addingRef.current = false;
    }
  };

  const setWordMastered = async (word: DictionaryWord, nextVal: boolean) => {
    if (word.mastered === nextVal) return;
    setWords((prev) => prev.map((w) => (w.id === word.id ? { ...w, mastered: nextVal } : w)));
    try {
      await api.toggleWordMastered(word.id, nextVal);
    } catch {
      setWords((prev) =>
        prev.map((w) => (w.id === word.id ? { ...w, mastered: word.mastered } : w))
      );
    }
  };

  const handleDeleteClick = async (id: string) => {
    if (pendingDeleteId !== id) {
      setPendingDeleteId(id);
      if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = window.setTimeout(() => setPendingDeleteId(null), 3200);
      return;
    }

    setPendingDeleteId(null);
    const prev = words;
    setWords((list) => list.filter((w) => w.id !== id));
    try {
      await api.deleteDictionaryWord(id);
    } catch {
      setWords(prev);
      setErrorMsg(isJa ? '削除に失敗しました。' : 'Failed to delete word.');
    }
  };

  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringProgress = Math.min(1, words.length / 50);

  const activeCard = words[cardIndex] || null;
  const cleanReading = (w: DictionaryWord) => {
    if (!w.reading) return '';
    if (w.reading.trim() === w.word.trim()) return '';
    if (w.phonetic && w.reading.trim() === w.phonetic.trim()) return '';
    return w.reading.trim();
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Hero Card — Opaque Apple Graphite + Cobalt Growth Curve */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="surface-card relative overflow-hidden rounded-3xl p-6 lg:col-span-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0a84ff]/16 px-3 py-1 text-[11px] font-semibold text-[#4da3ff]">
            <Sparkles className="h-3.5 w-3.5" />
            {isJa ? '30日間で' : 'In 30 days'}
          </span>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-white">
            {isJa ? (
              <>
                30日間で <span className="text-[#4da3ff]">200語以上</span> をマスターしよう！
              </>
            ) : (
              <>
                Imagine mastering <span className="text-[#4da3ff]">200+ words</span> in just 30
                days!
              </>
            )}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {isJa
              ? 'スピーチレポートの言い換え表現を保存するか、単語を追加すると AI がふりがな・意味・例文を自動生成します。'
              : 'Save upgrades from your speech reports or add any custom word — Gemini auto-fills IPA / Furigana, meaning & examples.'}
          </p>

          <div className="mt-4 h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={growthData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <defs>
                  <linearGradient id="dictCobaltGlow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0a84ff" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#0a84ff" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#b4b4c8', fontSize: 11 }}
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
                <Area
                  type="monotone"
                  dataKey="words"
                  stroke="#4da3ff"
                  strokeWidth={2.5}
                  fill="url(#dictCobaltGlow)"
                  animationDuration={280}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Saved Count Ring + Flashcards CTA */}
        <div className="surface-card flex flex-col items-center justify-between rounded-3xl p-6 text-center lg:col-span-4">
          <div className="relative h-24 w-24">
            <svg width="96" height="96" viewBox="0 0 96 96" className="-rotate-90">
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.09)"
                strokeWidth="8"
              />
              <motion.circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke="#0a84ff"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                initial={{ strokeDashoffset: ringCircumference }}
                animate={{ strokeDashoffset: ringCircumference * (1 - ringProgress) }}
                transition={{ duration: 0.6, ease: MOTION.ease }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold text-white tabular-nums">{words.length}</span>
            </div>
          </div>

          <div className="mt-2">
            <div className="text-sm font-semibold text-white">
              {isJa ? '保存した単語' : 'Words saved'}
            </div>
            <div className="text-xs text-[var(--text-secondary)] tabular-nums">
              {isJa
                ? `${masteredCount} 習得済み · ${Math.max(0, words.length - masteredCount)} 学習中`
                : `${masteredCount} mastered · ${Math.max(0, words.length - masteredCount)} learning`}
            </div>
          </div>

          <button
            type="button"
            disabled={words.length === 0}
            onClick={() => {
              setCardIndex(0);
              setFlipped(false);
              setShowReadingHint(false);
              setShowCards(true);
            }}
            className="press-tactile mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#0974df] py-2.5 text-sm font-semibold text-white hover:bg-[#0066cc] disabled:opacity-40"
          >
            <BookOpen className="h-4 w-4" />
            {isJa ? '単語カードで復習' : 'Practice Flashcards'}
          </button>
        </div>
      </div>

      {/* Add Word Bar */}
      <form
        onSubmit={handleAdd}
        className="surface-card flex flex-col gap-2 rounded-2xl p-3 sm:flex-row"
      >
        <input
          type="text"
          maxLength={80}
          value={newWord}
          onChange={(e) => setNewWord(e.target.value)}
          placeholder={
            isJa
              ? '日本語の単語を追加 (例: 絶品, 頑張る, 丁寧)…'
              : 'Add an English word to auto-enrich (e.g. articulate, resilient)…'
          }
          className="flex-1 rounded-xl bg-[#111113] px-3.5 py-2.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#0974df]"
        />
        <button
          type="submit"
          disabled={!newWord.trim() || adding}
          className="press-tactile inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-[#0974df] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0066cc] disabled:opacity-50"
        >
          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {adding ? (isJa ? '生成中…' : 'Enriching…') : isJa ? '単語を追加' : 'Add Word'}
        </button>
      </form>

      {errorMsg && (
        <div className="rounded-xl border border-[#ff453a]/30 bg-[#ff453a]/12 px-4 py-2 text-xs text-red-100">
          {errorMsg}
        </div>
      )}

      {/* Liquid Glass Filter Segmented Pill + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="liquid-glass inline-flex rounded-full p-1">
          {(
            [
              { id: 'all', label: isJa ? 'すべて' : 'All' },
              { id: 'learning', label: isJa ? '学習中' : 'Learning' },
              { id: 'mastered', label: isJa ? '習得済み' : 'Mastered' },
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
                  layoutId="dict-filter-pill"
                  transition={{ duration: MOTION.durations.standard, ease: MOTION.ease }}
                  className="liquid-glass-pill absolute inset-0 rounded-full"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isJa ? '保存した単語を検索…' : 'Search saved words…'}
            className="w-full rounded-full border border-[var(--border-hairline)] bg-[#161618] py-2 pl-9 pr-4 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[#0974df] focus:outline-none"
          />
        </div>
      </div>

      {/* Words Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-sm text-[var(--text-secondary)]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#4da3ff]" />
          {isJa ? '単語帳を読み込み中…' : 'Loading vocabulary…'}
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-card rounded-2xl p-8 text-center text-sm text-[var(--text-secondary)]">
          {isJa
            ? '該当する単語がありません。上の入力欄から追加するか、スピーチレポートから保存しましょう。'
            : 'No words found. Add your first word above or save upgrades from a Speech Report!'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const reading = cleanReading(item);
            const confirmingDel = pendingDeleteId === item.id;
            return (
              <div
                key={item.id}
                className="surface-card hover-lift flex flex-col justify-between rounded-2xl p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <h3 className="break-words text-lg font-bold text-white">{item.word}</h3>
                        {reading && (
                          <span className="break-words text-xs font-medium text-[#4da3ff]">
                            {reading}
                          </span>
                        )}
                      </div>
                      {item.phonetic && (
                        <div className="mt-0.5 break-words font-mono text-xs text-[var(--text-muted)]">
                          {item.phonetic}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => playTts(item.word, language)}
                      aria-label={
                        isJa ? `${item.word} の発音を再生` : `Play pronunciation for ${item.word}`
                      }
                      className="press-tactile inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white hover:bg-[#0a84ff]/25"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="mt-2 break-words text-sm text-white">{item.meaning}</p>
                  {item.example && (
                    <p className="mt-1.5 break-words rounded-xl bg-[#111113] px-3 py-2 text-xs text-[var(--text-secondary)]">
                      &ldquo;{item.example}&rdquo;
                    </p>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[var(--border-hairline)] pt-2.5">
                  <button
                    type="button"
                    onClick={() => setWordMastered(item, !item.mastered)}
                    className={`press-tactile inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${
                      item.mastered
                        ? 'bg-[#30d158]/16 text-[#30d158]'
                        : 'bg-white/[0.06] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {item.mastered
                      ? isJa
                        ? '習得済み'
                        : 'Mastered'
                      : isJa
                        ? '習得にする'
                        : 'Mark mastered'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteClick(item.id)}
                    aria-label={
                      confirmingDel
                        ? isJa
                          ? 'もう一度押して削除'
                          : 'Tap again to confirm delete'
                        : isJa
                          ? `${item.word} を削除`
                          : `Delete ${item.word}`
                    }
                    className={`press-tactile inline-flex min-h-[32px] items-center gap-1 rounded-full px-2 text-[11px] font-semibold ${
                      confirmingDel
                        ? 'bg-[#ff453a]/20 text-red-100'
                        : 'text-[var(--text-muted)] hover:bg-[#ff453a]/15 hover:text-[#ff6961]'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {confirmingDel && <span>{isJa ? '削除?' : 'Confirm?'}</span>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Flashcards Liquid Glass Modal (3D rotateY flip) */}
      <AnimatePresence>
        {showCards && activeCard && (
          <motion.div
            {...backdropFade}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setShowCards(false)}
          >
            <motion.div
              {...modalSurface}
              role="dialog"
              aria-modal="true"
              aria-label={isJa ? '単語カード練習' : 'Flashcard Practice'}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass w-full max-w-md rounded-3xl p-6"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#4da3ff] uppercase tabular-nums">
                  {isJa
                    ? `単語カード ${cardIndex + 1} / ${words.length}`
                    : `Flashcard ${cardIndex + 1} / ${words.length}`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCards(false)}
                  aria-label={isJa ? '閉じる' : 'Close flashcards'}
                  className="press-tactile inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 [perspective:1000px]">
                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="relative h-[220px] w-full text-center [transform-style:preserve-3d]"
                  style={{
                    transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                    transition: 'transform 260ms var(--ease-out)',
                  }}
                >
                  {/* Front */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-[#4da3ff]/30 bg-black/45 p-6 [backface-visibility:hidden]">
                    <span className="break-words text-3xl font-bold text-white">
                      {activeCard.word}
                    </span>
                    {showReadingHint && cleanReading(activeCard) && (
                      <span className="mt-2 text-sm text-[#4da3ff]">
                        {cleanReading(activeCard)}
                      </span>
                    )}
                    <span className="mt-4 inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                      <RotateCw className="h-3 w-3" />
                      {isJa ? 'タップして意味を表示' : 'Tap card to reveal meaning'}
                    </span>
                  </div>

                  {/* Back */}
                  <div
                    className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-[#30d158]/35 bg-black/45 p-6 [backface-visibility:hidden]"
                    style={{ transform: 'rotateY(180deg)' }}
                  >
                    {cleanReading(activeCard) && (
                      <span className="mb-1 text-xs font-medium text-[#4da3ff]">
                        {cleanReading(activeCard)}
                      </span>
                    )}
                    <span className="break-words text-lg font-semibold text-[#30d158]">
                      {activeCard.meaning}
                    </span>
                    {activeCard.phonetic && (
                      <span className="mt-1 font-mono text-xs text-[var(--text-muted)]">
                        {activeCard.phonetic}
                      </span>
                    )}
                    {activeCard.example && (
                      <p className="mt-3 break-words text-xs text-[var(--text-secondary)]">
                        &ldquo;{activeCard.example}&rdquo;
                      </p>
                    )}
                  </div>
                </button>
              </div>

              {cleanReading(activeCard) && !flipped && (
                <div className="mt-2.5 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowReadingHint((v) => !v)}
                    className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white"
                  >
                    {showReadingHint ? (
                      <>
                        <EyeOff className="h-3 w-3" />
                        {isJa ? 'ふりがなを隠す' : 'Hide Reading'}
                      </>
                    ) : (
                      <>
                        <Eye className="h-3 w-3" />
                        {isJa ? 'ふりがなを表示' : 'Show Reading'}
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => playTts(activeCard.word, language)}
                  className="press-tactile inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/16 bg-white/8 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/14"
                >
                  <Volume2 className="h-4 w-4" />
                  {isJa ? '再生' : 'Listen'}
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWordMastered(activeCard, false);
                      setFlipped(false);
                      setShowReadingHint(false);
                      setCardIndex((i) => (i + 1) % words.length);
                    }}
                    className="press-tactile min-h-[38px] rounded-full border border-[#ff9f0a]/35 bg-[#ff9f0a]/14 px-3.5 py-2 text-xs font-semibold text-[#ffb340] hover:bg-[#ff9f0a]/22"
                  >
                    {isJa ? 'もう少し' : 'Keep Practicing'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWordMastered(activeCard, true);
                      setFlipped(false);
                      setShowReadingHint(false);
                      setCardIndex((i) => (i + 1) % words.length);
                    }}
                    className="press-tactile min-h-[38px] rounded-full bg-[#30d158]/20 px-3.5 py-2 text-xs font-semibold text-[#30d158] hover:bg-[#30d158]/28"
                  >
                    {isJa ? '覚えた！' : 'Mastered'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
