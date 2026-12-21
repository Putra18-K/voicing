import type {
  AnalyticsResponse,
  ConversationTurnResponse,
  CurriculumResponse,
  DictionaryWord,
  HealthStatus,
  Language,
  SpeechReport,
  UserProfile,
} from './types';

const API_BASE = '';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    const raw = await res.text().catch(() => res.statusText);
    let msg = raw || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.detail === 'string') msg = parsed.detail;
      else if (Array.isArray(parsed?.detail) && parsed.detail[0]?.msg) msg = parsed.detail[0].msg;
    } catch {
      // keep raw text
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<HealthStatus>('/api/health'),

  getProfile: (lang?: Language) => req<UserProfile>(`/api/profile${lang ? `?lang=${lang}` : ''}`),

  updateProfile: (patch: Partial<UserProfile> & { gemini_api_key?: string; lang?: Language }) =>
    req<UserProfile>('/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  getCurriculum: (lang: Language) => req<CurriculumResponse>(`/api/curriculum?lang=${lang}`),

  completeLesson: (lessonId: string, score: number, language: Language) =>
    req<{ ok: boolean; xp: number; streak_days: number }>(`/api/lessons/${encodeURIComponent(lessonId)}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score, language }),
    }),

  evaluateSpeech: async (params: {
    audio?: Blob | null;
    prompt: string;
    language: Language;
    durationSec: number;
    transcriptHint?: string;
    sessionType?: 'magic60' | 'call' | 'roleplay' | 'mocktest';
  }) => {
    const fd = new FormData();
    if (params.audio && params.audio.size > 0) {
      fd.append('audio', params.audio, 'speech.webm');
    }
    fd.append('prompt', params.prompt);
    fd.append('language', params.language);
    fd.append('duration_sec', String(Math.max(1, Math.round(params.durationSec))));
    fd.append('transcript_hint', params.transcriptHint || '');
    fd.append('session_type', params.sessionType || 'magic60');
    return req<SpeechReport>('/api/evaluate-speech', { method: 'POST', body: fd });
  },

  checkPronunciation: async (params: {
    audio?: Blob | null;
    targetWord: string;
    targetSentence: string;
    language: Language;
    transcriptHint?: string;
  }) => {
    const fd = new FormData();
    if (params.audio && params.audio.size > 0) {
      fd.append('audio', params.audio, 'drill.webm');
    }
    fd.append('target_word', params.targetWord);
    fd.append('target_sentence', params.targetSentence);
    fd.append('language', params.language);
    fd.append('transcript_hint', params.transcriptHint || '');
    return req<{
      score: number;
      heard_text: string;
      status: 'great' | 'good' | 'needs_practice';
      feedback: string;
      phoneme_tip: string;
    }>('/api/pronunciation-check', { method: 'POST', body: fd });
  },

  conversationTurn: (payload: {
    language: Language;
    scenario_id?: string;
    custom_scenario?: string;
    coach_name?: string;
    history: { role: 'coach' | 'user'; text: string }[];
    user_text: string;
  }) =>
    req<ConversationTurnResponse>('/api/conversation/turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  finishConversation: (payload: {
    language: Language;
    session_type: 'call' | 'roleplay';
    title: string;
    duration_sec: number;
    transcript_turns: { role: 'coach' | 'user'; text: string }[];
  }) =>
    req<SpeechReport>('/api/conversation/finish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  evaluateMockTest: (payload: {
    language: Language;
    test_id: string;
    test_title: string;
    duration_sec: number;
    answers: { part_number: number; question: string; answer: string }[];
  }) =>
    req<SpeechReport>('/api/mock-test/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getDictionary: (lang?: Language) =>
    req<DictionaryWord[]>(`/api/dictionary${lang ? `?lang=${lang}` : ''}`),

  addDictionaryWord: (payload: {
    language: Language;
    word: string;
    phonetic?: string;
    reading?: string;
    meaning?: string;
    example?: string;
    upgraded_from?: string;
  }) =>
    req<DictionaryWord>('/api/dictionary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  toggleWordMastered: (id: string, mastered: boolean) =>
    req<DictionaryWord>(`/api/dictionary/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mastered }),
    }),

  deleteDictionaryWord: (id: string) =>
    req<{ ok: boolean }>(`/api/dictionary/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getSessions: (lang?: Language) =>
    req<SpeechReport[]>(`/api/sessions${lang ? `?lang=${lang}` : ''}`),

  getSession: (id: string) => req<SpeechReport>(`/api/sessions/${encodeURIComponent(id)}`),

  getAnalytics: (lang: Language) => req<AnalyticsResponse>(`/api/analytics?lang=${lang}`),

  exportAllData: () => req<Record<string, unknown>>('/api/export'),

  fetchTtsBlob: async (text: string, language: Language, voice?: string, rate?: string): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language, voice, rate }),
    });
    if (!res.ok) throw new Error('TTS failed');
    return res.blob();
  },
};
