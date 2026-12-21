export type Language = 'en' | 'ja';
export type MainTab = 'learn' | 'practice' | 'call' | 'profile';
export type PracticeSubTab = 'magic60' | 'roleplays' | 'mocktest' | 'dictionary';
export type VoiceEngineMode = 'gemini_live' | 'hybrid_local';

export interface LanguageTrackProgress {
  language: Language;
  goal: string;
  target_level: string;
  daily_goal_minutes: number;
  preferred_coach: string;
  streak_days: number;
  xp: number;
  total_minutes: number;
  today_minutes: number;
  lessons_completed: number;
  sessions_count: number;
  words_saved: number;
}

export interface UserProfile {
  name: string;
  native_language: string;
  target_language: Language;
  goal: string;
  target_level: string;
  daily_goal_minutes: number;
  voice_engine: VoiceEngineMode;
  preferred_coach_en: string;
  preferred_coach_ja: string;
  onboarding_completed: boolean;
  streak_days: number;
  xp: number;
  total_minutes: number;
  today_minutes?: number;
  has_custom_api_key: boolean;
  tracks?: {
    en: LanguageTrackProgress;
    ja: LanguageTrackProgress;
  };
}

export interface HealthStatus {
  status: string;
  gemini_configured: boolean;
  live_model: string;
  eval_model: string;
  edge_tts_ready: boolean;
  engine_modes: VoiceEngineMode[];
}

export interface GrammarQuestion {
  id: string;
  prompt_before: string;
  prompt_after: string;
  options: string[];
  correct_index: number;
  explanation: string;
  translation?: string;
}

export interface PronunciationWord {
  word: string;
  phonetic: string;
  reading?: string;
  sentence: string;
  tip: string;
  score?: number;
}

export interface UnitLesson {
  id: string;
  unit_id: string;
  type: 'intro' | 'reading' | 'pronunciation' | 'grammar' | 'roleplay';
  title: string;
  subtitle: string;
  duration_min: number;
  xp_reward: number;
  completed: boolean;
  best_score?: number;
  script_text?: string;
  translation?: string;
  questions?: GrammarQuestion[];
  pronunciation_words?: PronunciationWord[];
  scenario_id?: string;
}

export interface LearningUnit {
  id: string;
  number: number;
  language: Language;
  title: string;
  subtitle: string;
  coach_name: string;
  coach_avatar: string;
  lessons: UnitLesson[];
}

export interface MagicPrompt {
  id: string;
  category: string;
  prompt: string;
  translation: string;
  reading?: string;
  sample_points: string[];
}

export interface RoleplayScenario {
  id: string;
  language: Language;
  category: 'theme' | 'roleplay';
  title: string;
  subtitle: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  coach_name: string;
  coach_role: string;
  opening_line: string;
  opening_translation: string;
  suggested_hints: string[];
  target_turns: number;
}

export interface MockTestPart {
  part_number: 1 | 2 | 3;
  title: string;
  instructions: string;
  prep_seconds: number;
  speak_seconds: number;
  cue_card_title?: string;
  cue_card_bullets?: string[];
  questions: { text: string; translation?: string }[];
}

export interface MockTest {
  id: string;
  language: Language;
  title: string;
  exam_type: 'IELTS' | 'JLPT';
  subtitle: string;
  duration_label: string;
  parts: MockTestPart[];
}

export interface CurriculumResponse {
  language: Language;
  units: LearningUnit[];
  prompts: MagicPrompt[];
  scenarios: RoleplayScenario[];
  mock_tests: MockTest[];
}

export interface GrammarIssue {
  original: string;
  corrected: string;
  explanation: string;
  highlight_wrong?: string[];
  highlight_right?: string[];
}

export interface VocabUpgrade {
  original: string;
  upgraded: string;
  phonetic?: string;
  meaning: string;
  example: string;
}

export interface PronunciationIssue {
  word: string;
  phonetic: string;
  score: number;
  tip: string;
  sentence: string;
}

export interface EmotionSegment {
  start_sec: number;
  end_sec: number;
  sentiment: 'positive' | 'neutral' | 'negative';
}

export interface SentimentalWord {
  word: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  count: number;
}

export interface SpeechReport {
  session_id: string;
  speech_number: number;
  session_type: 'magic60' | 'call' | 'roleplay' | 'mocktest';
  language: Language;
  prompt: string;
  created_at: string;
  duration_sec: number;
  audio_url?: string | null;
  input_mode?: 'audio' | 'text';
  engine?: 'gemini' | 'local';
  transcript: string;
  overall_score: number; // 0-100
  overall_label: 'Strong' | 'Good' | 'Needs Work' | 'Excellent';
  band_score: number; // 3.0 - 9.0
  jlpt_level?: string | null; // N5 - N1 for JA
  cefr_level: string;
  scores: {
    vocabulary: number;
    pronunciation: number;
    fluency: number;
    grammar: number;
    content: number;
    emotion: number;
  };
  fluency_details: {
    wpm: number;
    ideal_wpm_range: string;
    filler_count: number;
    filler_words: string[];
    awkward_pauses: number;
    summary: string;
  };
  pronunciation_details: {
    band_boost_tip: string;
    flagged_words: PronunciationIssue[];
    summary: string;
  };
  grammar_details: {
    issues: GrammarIssue[];
    summary: string;
  };
  vocabulary_details: {
    unique_words: number;
    upgrades: VocabUpgrade[];
    summary: string;
  };
  content_details: {
    relevance: string;
    model_answer: string;
    model_answer_translation?: string;
    tips: string[];
  };
  emotion_details: {
    primary_emotion: string;
    timeline: EmotionSegment[];
    sentimental_words: SentimentalWord[];
  };
  xp_earned: number;
}

export interface ConversationFeedback {
  grammar?: GrammarIssue | null;
  pronunciation_tip?: string | null;
  vocab_upgrade?: VocabUpgrade | null;
  score: number;
}

export interface ConversationMessage {
  id: string;
  role: 'coach' | 'user';
  text: string;
  translation?: string;
  reading?: string;
  feedback?: ConversationFeedback | null;
  timestamp: string;
}

export interface ConversationTurnResponse {
  coach_reply: string;
  coach_translation: string;
  coach_reading?: string;
  user_feedback: ConversationFeedback;
  next_hint: string;
  next_hint_translation: string;
  stars_earned: number;
}

export interface DictionaryWord {
  id: string;
  language: Language;
  word: string;
  phonetic: string;
  reading?: string;
  meaning: string;
  example: string;
  upgraded_from?: string;
  mastered: boolean;
  created_at: string;
}

export interface AnalyticsResponse {
  language: Language;
  streak_days: number;
  xp: number;
  total_sessions: number;
  total_minutes: number;
  words_saved: number;
  current_band: number;
  current_jlpt: string;
  radar: {
    metric: string;
    latest: number;
    average: number;
  }[];
  heatmap: {
    date: string;
    day: number;
    minutes: number;
    level: 0 | 1 | 2 | 3 | 4;
  }[];
  trend: {
    label: string;
    score: number;
    minutes: number;
  }[];
  achievements: {
    id: string;
    title: string;
    description: string;
    unlocked: boolean;
    progress: number;
    target: number;
  }[];
}
