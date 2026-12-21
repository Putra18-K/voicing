"""SQLite persistence layer for Voicing with parallel EN & JA tracks."""
from __future__ import annotations

import json
import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "voicing.db"
UPLOADS_DIR = BASE_DIR / "uploads"
TTS_CACHE_DIR = BASE_DIR / "cache" / "tts"

UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_TRACKS: dict[str, dict[str, Any]] = {
    "en": {
        "goal": "IELTS Exam",
        "target_level": "Band 7.5",
        "daily_goal_minutes": 15,
        "preferred_coach": "sarah",
    },
    "ja": {
        "goal": "JLPT & Business Japanese",
        "target_level": "JLPT N3",
        "daily_goal_minutes": 15,
        "preferred_coach": "yuki",
    },
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _today_str() -> str:
    return date.today().isoformat()


def _norm_lang(lang: str | None) -> str:
    return "ja" if lang == "ja" else "en"


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    # Short-lived sqlite3 connections with WAL keep single-user localhost simple & lock-free
    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


STARTER_WORDS = [
    {
        "language": "en",
        "word": "articulate",
        "phonetic": "/ɑːrˈtɪk.jʊ.lət/",
        "reading": "",
        "meaning": "Able to express ideas clearly and fluently in speech.",
        "example": "She gave an articulate answer during the IELTS Part 3 discussion.",
        "upgraded_from": "good at speaking",
    },
    {
        "language": "en",
        "word": "captivating",
        "phonetic": "/ˈkæp.tɪ.veɪ.tɪŋ/",
        "reading": "",
        "meaning": "Holding someone's attention completely because it is fascinating.",
        "example": "We watched a captivating documentary about deep-sea exploration.",
        "upgraded_from": "very interesting",
    },
    {
        "language": "en",
        "word": "resilient",
        "phonetic": "/rɪˈzɪl.jənt/",
        "reading": "",
        "meaning": "Able to recover quickly from setbacks or difficult challenges.",
        "example": "Working across time zones made our engineering team more resilient.",
        "upgraded_from": "strong after problems",
    },
    {
        "language": "en",
        "word": "unravel",
        "phonetic": "/ʌnˈræv.əl/",
        "reading": "",
        "meaning": "To solve, explain, or gradually make clear something complex.",
        "example": "Asking one focused question helped us unravel the root cause.",
        "upgraded_from": "figure out",
    },
    {
        "language": "ja",
        "word": "絶品",
        "phonetic": "ぜっぴん [0]",
        "reading": "zeppin",
        "meaning": "Luar biasa lezat / kualitas terbaik (exquisite).",
        "example": "このラーメン屋さんのスープは本当に絶品ですね。",
        "upgraded_from": "とても美味しい",
    },
    {
        "language": "ja",
        "word": "工夫する",
        "phonetic": "くふうする [0]",
        "reading": "kufuu suru",
        "meaning": "Mencari cara kreatif untuk memperbaiki sesuatu (to devise a clever method).",
        "example": "毎日少しずつ勉強を続けるように工夫しています。",
        "upgraded_from": "気をつける",
    },
    {
        "language": "ja",
        "word": "差し支えなければ",
        "phonetic": "さしつかえなければ",
        "reading": "sashitsukae nakereba",
        "meaning": "Jika tidak keberatan / tidak merepotkan (Keigo sopan).",
        "example": "差し支えなければ、もう一度お名前を教えていただけますか。",
        "upgraded_from": "よかったら",
    },
    {
        "language": "ja",
        "word": "やりがい",
        "phonetic": "やりがい [0]",
        "reading": "yarigai",
        "meaning": "Rasa puas dan bermakna saat mengerjakan sesuatu (sense of fulfillment).",
        "example": "お客様の反応を直接見られるので、やりがいを感じます。",
        "upgraded_from": "楽しいこと",
    },
]


def init_db() -> None:
    with get_conn() as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS profile (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                name TEXT NOT NULL DEFAULT 'Learner',
                native_language TEXT NOT NULL DEFAULT 'Bahasa Indonesia',
                target_language TEXT NOT NULL DEFAULT 'en',
                goal TEXT NOT NULL DEFAULT 'IELTS Exam',
                target_level TEXT NOT NULL DEFAULT 'Band 7.5',
                daily_goal_minutes INTEGER NOT NULL DEFAULT 15,
                voice_engine TEXT NOT NULL DEFAULT 'gemini_live',
                preferred_coach_en TEXT NOT NULL DEFAULT 'sarah',
                preferred_coach_ja TEXT NOT NULL DEFAULT 'yuki',
                onboarding_completed INTEGER NOT NULL DEFAULT 0,
                streak_days INTEGER NOT NULL DEFAULT 0,
                last_active_date TEXT,
                xp INTEGER NOT NULL DEFAULT 0,
                total_minutes REAL NOT NULL DEFAULT 0.0
            );

            CREATE TABLE IF NOT EXISTS language_tracks (
                language TEXT PRIMARY KEY,
                goal TEXT NOT NULL DEFAULT 'IELTS Exam',
                target_level TEXT NOT NULL DEFAULT 'Band 7.5',
                daily_goal_minutes INTEGER NOT NULL DEFAULT 15,
                preferred_coach TEXT NOT NULL DEFAULT 'sarah',
                streak_days INTEGER NOT NULL DEFAULT 0,
                last_active_date TEXT,
                xp INTEGER NOT NULL DEFAULT 0,
                total_minutes REAL NOT NULL DEFAULT 0.0
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                speech_number INTEGER NOT NULL,
                session_type TEXT NOT NULL,
                language TEXT NOT NULL,
                prompt TEXT NOT NULL,
                duration_sec INTEGER NOT NULL,
                audio_filename TEXT,
                overall_score INTEGER NOT NULL,
                band_score REAL NOT NULL,
                jlpt_level TEXT,
                report_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS lesson_progress (
                lesson_id TEXT PRIMARY KEY,
                language TEXT NOT NULL,
                completed INTEGER NOT NULL DEFAULT 1,
                best_score INTEGER NOT NULL DEFAULT 0,
                completed_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS dictionary_words (
                id TEXT PRIMARY KEY,
                language TEXT NOT NULL,
                word TEXT NOT NULL,
                phonetic TEXT NOT NULL DEFAULT '',
                reading TEXT NOT NULL DEFAULT '',
                meaning TEXT NOT NULL DEFAULT '',
                example TEXT NOT NULL DEFAULT '',
                upgraded_from TEXT NOT NULL DEFAULT '',
                mastered INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )

        # Ensure daily_activity uses composite PRIMARY KEY (activity_date, language)
        da_cols = [r[1] for r in conn.execute("PRAGMA table_info(daily_activity)").fetchall()]
        if not da_cols:
            conn.execute(
                """
                CREATE TABLE daily_activity (
                    activity_date TEXT NOT NULL,
                    language TEXT NOT NULL DEFAULT 'en',
                    minutes REAL NOT NULL DEFAULT 0.0,
                    sessions_count INTEGER NOT NULL DEFAULT 0,
                    xp_earned INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (activity_date, language)
                )
                """
            )
        elif "language" not in da_cols:
            conn.execute("DROP TABLE daily_activity")
            conn.execute(
                """
                CREATE TABLE daily_activity (
                    activity_date TEXT NOT NULL,
                    language TEXT NOT NULL DEFAULT 'en',
                    minutes REAL NOT NULL DEFAULT 0.0,
                    sessions_count INTEGER NOT NULL DEFAULT 0,
                    xp_earned INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (activity_date, language)
                )
                """
            )

        # Ensure default profile row exists
        row = conn.execute("SELECT id FROM profile WHERE id = 1").fetchone()
        if row is None:
            conn.execute(
                """
                INSERT INTO profile (
                    id, name, native_language, target_language, goal,
                    target_level, daily_goal_minutes, voice_engine,
                    preferred_coach_en, preferred_coach_ja,
                    onboarding_completed, streak_days, last_active_date, xp, total_minutes
                ) VALUES (1, 'Learner', 'Bahasa Indonesia', 'en', 'IELTS Exam',
                          'Band 7.5', 15, 'gemini_live', 'sarah', 'yuki',
                          0, 0, NULL, 0, 0.0)
                """
            )

        # Ensure independent parallel EN & JA language_tracks exist
        for lang_code, defaults in DEFAULT_TRACKS.items():
            exists = conn.execute(
                "SELECT language FROM language_tracks WHERE language = ?", (lang_code,)
            ).fetchone()
            if exists is None:
                # Recompute any pre-existing per-language activity accurately
                act = conn.execute(
                    "SELECT COALESCE(SUM(minutes), 0.0) AS mins, COALESCE(SUM(xp_earned), 0) AS xp, "
                    "MAX(activity_date) AS last_dt, COUNT(DISTINCT activity_date) AS active_days "
                    "FROM daily_activity WHERE language = ? AND (minutes > 0 OR xp_earned > 0)",
                    (lang_code,),
                ).fetchone()
                mins = float(act["mins"] or 0.0) if act else 0.0
                xp = int(act["xp"] or 0) if act else 0
                last_dt = act["last_dt"] if act and act["last_dt"] else None
                streak = 1 if last_dt else 0
                conn.execute(
                    """
                    INSERT INTO language_tracks (
                        language, goal, target_level, daily_goal_minutes,
                        preferred_coach, streak_days, last_active_date, xp, total_minutes
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        lang_code,
                        defaults["goal"],
                        defaults["target_level"],
                        defaults["daily_goal_minutes"],
                        defaults["preferred_coach"],
                        streak,
                        last_dt,
                        xp,
                        mins,
                    ),
                )

        # Seed starter dictionary words once
        count = conn.execute("SELECT COUNT(*) FROM dictionary_words").fetchone()[0]
        if count == 0:
            now = _now_iso()
            for item in STARTER_WORDS:
                conn.execute(
                    """
                    INSERT INTO dictionary_words
                    (id, language, word, phonetic, reading, meaning, example, upgraded_from, mastered, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (
                        str(uuid.uuid4()),
                        item["language"],
                        item["word"],
                        item["phonetic"],
                        item["reading"],
                        item["meaning"],
                        item["example"],
                        item["upgraded_from"],
                        now,
                    ),
                )


def _compute_track_summary(conn: sqlite3.Connection, lang_code: str) -> dict[str, Any]:
    tr = conn.execute("SELECT * FROM language_tracks WHERE language = ?", (lang_code,)).fetchone()
    if tr is None:
        d = DEFAULT_TRACKS[lang_code]
        tr_dict = {
            "goal": d["goal"],
            "target_level": d["target_level"],
            "daily_goal_minutes": d["daily_goal_minutes"],
            "preferred_coach": d["preferred_coach"],
            "streak_days": 0,
            "xp": 0,
            "total_minutes": 0.0,
        }
    else:
        tr_dict = dict(tr)

    today_row = conn.execute(
        "SELECT COALESCE(SUM(minutes), 0.0) AS mins FROM daily_activity WHERE activity_date = ? AND language = ?",
        (_today_str(), lang_code),
    ).fetchone()
    lessons_cnt = conn.execute(
        "SELECT COUNT(*) FROM lesson_progress WHERE language = ? AND completed = 1", (lang_code,)
    ).fetchone()[0]
    sessions_cnt = conn.execute(
        "SELECT COUNT(*) FROM sessions WHERE language = ?", (lang_code,)
    ).fetchone()[0]
    words_cnt = conn.execute(
        "SELECT COUNT(*) FROM dictionary_words WHERE language = ?", (lang_code,)
    ).fetchone()[0]

    return {
        "language": lang_code,
        "goal": tr_dict["goal"],
        "target_level": tr_dict["target_level"],
        "daily_goal_minutes": int(tr_dict["daily_goal_minutes"]),
        "preferred_coach": tr_dict["preferred_coach"],
        "streak_days": int(tr_dict["streak_days"]),
        "xp": int(tr_dict["xp"]),
        "total_minutes": round(float(tr_dict["total_minutes"]), 1),
        "today_minutes": round(float(today_row["mins"] or 0.0), 1) if today_row else 0.0,
        "lessons_completed": int(lessons_cnt),
        "sessions_count": int(sessions_cnt),
        "words_saved": int(words_cnt),
    }


def get_gemini_api_key() -> str | None:
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = 'gemini_api_key'").fetchone()
        if row and row["value"].strip():
            return row["value"].strip()
    env_key = os.environ.get("GEMINI_API_KEY", "").strip()
    return env_key or None


def has_custom_api_key() -> bool:
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = 'gemini_api_key'").fetchone()
        return bool(row and row["value"].strip())


def set_custom_api_key(api_key: str) -> None:
    with get_conn() as conn:
        if api_key.strip():
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('gemini_api_key', ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (api_key.strip(),),
            )
        else:
            conn.execute("DELETE FROM settings WHERE key = 'gemini_api_key'")


def get_profile(lang: str | None = None) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM profile WHERE id = 1").fetchone()
        if row is None:
            conn.close() if False else None
            init_db()
            return get_profile(lang)
        active_lang = _norm_lang(lang if lang in ("en", "ja") else row["target_language"])
        en_track = _compute_track_summary(conn, "en")
        ja_track = _compute_track_summary(conn, "ja")
        active_track = ja_track if active_lang == "ja" else en_track

    return {
        "name": row["name"],
        "native_language": row["native_language"],
        "target_language": row["target_language"],
        "goal": active_track["goal"],
        "target_level": active_track["target_level"],
        "daily_goal_minutes": active_track["daily_goal_minutes"],
        "voice_engine": row["voice_engine"],
        "preferred_coach_en": en_track["preferred_coach"],
        "preferred_coach_ja": ja_track["preferred_coach"],
        "onboarding_completed": bool(row["onboarding_completed"]),
        "streak_days": active_track["streak_days"],
        "xp": active_track["xp"],
        "total_minutes": active_track["total_minutes"],
        "today_minutes": active_track["today_minutes"],
        "has_custom_api_key": has_custom_api_key(),
        "tracks": {
            "en": en_track,
            "ja": ja_track,
        },
    }


def update_profile(patch: dict[str, Any]) -> dict[str, Any]:
    if "gemini_api_key" in patch and patch["gemini_api_key"] is not None:
        set_custom_api_key(str(patch["gemini_api_key"]))

    with get_conn() as conn:
        cur_row = conn.execute("SELECT target_language FROM profile WHERE id = 1").fetchone()
        current_target = _norm_lang(cur_row["target_language"] if cur_row else "en")

        # Update global identity columns on profile
        global_allowed = {
            "name",
            "native_language",
            "target_language",
            "voice_engine",
            "onboarding_completed",
        }
        g_updates: list[str] = []
        g_values: list[Any] = []
        for key, val in patch.items():
            if key not in global_allowed or val is None:
                continue
            if key == "onboarding_completed":
                val = 1 if val else 0
            g_updates.append(f"{key} = ?")
            g_values.append(val)

        if g_updates:
            g_values.append(1)
            conn.execute(f"UPDATE profile SET {', '.join(g_updates)} WHERE id = ?", g_values)

        # Determine which language track receives track-level settings (NEVER overwrite the other language!)
        requested_lang = patch.get("lang")
        track_lang = _norm_lang(
            requested_lang if requested_lang in ("en", "ja") else patch.get("target_language") or current_target
        )

        # Update per-language coach preferences independently
        if patch.get("preferred_coach_en"):
            conn.execute(
                "UPDATE language_tracks SET preferred_coach = ? WHERE language = 'en'",
                (str(patch["preferred_coach_en"]),),
            )
            conn.execute(
                "UPDATE profile SET preferred_coach_en = ? WHERE id = 1",
                (str(patch["preferred_coach_en"]),),
            )
        if patch.get("preferred_coach_ja"):
            conn.execute(
                "UPDATE language_tracks SET preferred_coach = ? WHERE language = 'ja'",
                (str(patch["preferred_coach_ja"]),),
            )
            conn.execute(
                "UPDATE profile SET preferred_coach_ja = ? WHERE id = 1",
                (str(patch["preferred_coach_ja"]),),
            )

        # Update goal / target_level / daily_goal_minutes ONLY on active track
        t_updates: list[str] = []
        t_values: list[Any] = []
        if patch.get("goal") is not None:
            t_updates.append("goal = ?")
            t_values.append(str(patch["goal"]))
        if patch.get("target_level") is not None:
            t_updates.append("target_level = ?")
            t_values.append(str(patch["target_level"]))
        if patch.get("daily_goal_minutes") is not None:
            clamped = max(5, min(180, int(patch["daily_goal_minutes"])))
            t_updates.append("daily_goal_minutes = ?")
            t_values.append(clamped)

        if t_updates:
            t_values.append(track_lang)
            conn.execute(
                f"UPDATE language_tracks SET {', '.join(t_updates)} WHERE language = ?",
                t_values,
            )

    return get_profile(track_lang if requested_lang in ("en", "ja") else None)


def _record_activity_in_conn(
    conn: sqlite3.Connection, language: str, minutes: float, xp_delta: int, count_session: bool = True
) -> tuple[int, int]:
    lang = _norm_lang(language)
    today = _today_str()
    yesterday = (date.today() - timedelta(days=1)).isoformat()

    tr = conn.execute(
        "SELECT streak_days, last_active_date, xp, total_minutes FROM language_tracks WHERE language = ?",
        (lang,),
    ).fetchone()
    if tr is None:
        d = DEFAULT_TRACKS[lang]
        conn.execute(
            "INSERT INTO language_tracks (language, goal, target_level, daily_goal_minutes, preferred_coach, streak_days, last_active_date, xp, total_minutes) "
            "VALUES (?, ?, ?, ?, ?, 0, NULL, 0, 0.0)",
            (lang, d["goal"], d["target_level"], d["daily_goal_minutes"], d["preferred_coach"]),
        )
        streak = 0
        last_date = None
        cur_xp = 0
        cur_min = 0.0
    else:
        streak = int(tr["streak_days"])
        last_date = tr["last_active_date"]
        cur_xp = int(tr["xp"])
        cur_min = float(tr["total_minutes"])

    has_real_work = minutes > 0 or xp_delta > 0 or count_session
    if has_real_work:
        if last_date == today:
            new_streak = max(1, streak)
        elif last_date == yesterday:
            new_streak = streak + 1
        else:
            new_streak = 1
        new_last_date = today
    else:
        new_streak = streak
        new_last_date = last_date

    new_xp = cur_xp + max(0, int(xp_delta))
    new_total_min = cur_min + max(0.0, float(minutes))

    conn.execute(
        "UPDATE language_tracks SET streak_days = ?, last_active_date = ?, xp = ?, total_minutes = ? WHERE language = ?",
        (new_streak, new_last_date, new_xp, new_total_min, lang),
    )

    if has_real_work:
        conn.execute(
            """
            INSERT INTO daily_activity (activity_date, language, minutes, sessions_count, xp_earned)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(activity_date, language) DO UPDATE SET
                minutes = minutes + excluded.minutes,
                sessions_count = sessions_count + excluded.sessions_count,
                xp_earned = xp_earned + excluded.xp_earned
            """,
            (today, lang, max(0.0, float(minutes)), 1 if count_session else 0, max(0, int(xp_delta))),
        )
    return new_xp, new_streak


def get_lesson_progress_map() -> dict[str, dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT lesson_id, completed, best_score FROM lesson_progress").fetchall()
    return {
        r["lesson_id"]: {"completed": bool(r["completed"]), "best_score": int(r["best_score"])}
        for r in rows
    }


def mark_lesson_complete(lesson_id: str, score: int, language: str, xp_reward: int = 35, duration_min: float = 3.0) -> dict[str, Any]:
    lang = _norm_lang(language)
    now = _now_iso()
    clean_score = max(0, min(100, int(score)))
    with get_conn() as conn:
        existing = conn.execute("SELECT best_score FROM lesson_progress WHERE lesson_id = ?", (lesson_id,)).fetchone()
        if existing:
            best = max(int(existing["best_score"]), clean_score)
            conn.execute(
                "UPDATE lesson_progress SET completed = 1, best_score = ?, completed_at = ? WHERE lesson_id = ?",
                (best, now, lesson_id),
            )
            xp_delta = 0
            mins_delta = 0.0
        else:
            conn.execute(
                "INSERT INTO lesson_progress (lesson_id, language, completed, best_score, completed_at) "
                "VALUES (?, ?, 1, ?, ?)",
                (lesson_id, lang, clean_score, now),
            )
            xp_delta = xp_reward
            mins_delta = duration_min
        new_xp, new_streak = _record_activity_in_conn(conn, lang, mins_delta, xp_delta, count_session=False)
    return {"ok": True, "xp": new_xp, "streak_days": new_streak, "language": lang}


def next_speech_number() -> int:
    with get_conn() as conn:
        row = conn.execute("SELECT COALESCE(MAX(speech_number), 0) FROM sessions").fetchone()
    return int(row[0]) + 1


def save_session(report: dict[str, Any], audio_filename: str | None = None) -> dict[str, Any]:
    duration_sec = max(1, int(report.get("duration_sec", 60)))
    minutes = round(duration_sec / 60.0, 2)
    xp_earned = int(report.get("xp_earned", 40))
    language = _norm_lang(report.get("language", "en"))

    # BEGIN IMMEDIATE serializes concurrent writers so speech_number is strictly unique
    conn = sqlite3.connect(str(DB_PATH), timeout=10.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("BEGIN IMMEDIATE")
        max_row = conn.execute("SELECT COALESCE(MAX(speech_number), 0) FROM sessions").fetchone()
        assigned_num = int(max_row[0]) + 1
        report["speech_number"] = assigned_num

        conn.execute(
            """
            INSERT INTO sessions (
                id, speech_number, session_type, language, prompt, duration_sec,
                audio_filename, overall_score, band_score, jlpt_level, report_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                report["session_id"],
                assigned_num,
                report["session_type"],
                language,
                report["prompt"],
                duration_sec,
                audio_filename,
                int(report["overall_score"]),
                float(report["band_score"]),
                report.get("jlpt_level"),
                json.dumps(report, ensure_ascii=False),
                report["created_at"],
            ),
        )
        _record_activity_in_conn(conn, language, minutes, xp_earned, count_session=True)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()
    return report


def list_sessions(language: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
    with get_conn() as conn:
        if language:
            rows = conn.execute(
                "SELECT report_json FROM sessions WHERE language = ? ORDER BY speech_number DESC, id DESC LIMIT ?",
                (_norm_lang(language), limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT report_json FROM sessions ORDER BY speech_number DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
    return [json.loads(r["report_json"]) for r in rows]


def get_session(session_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT report_json FROM sessions WHERE id = ?", (session_id,)).fetchone()
    return json.loads(row["report_json"]) if row else None


def list_dictionary(language: str | None = None) -> list[dict[str, Any]]:
    with get_conn() as conn:
        if language:
            rows = conn.execute(
                "SELECT * FROM dictionary_words WHERE language = ? ORDER BY created_at DESC",
                (_norm_lang(language),),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM dictionary_words ORDER BY created_at DESC").fetchall()
    return [
        {
            "id": r["id"],
            "language": r["language"],
            "word": r["word"],
            "phonetic": r["phonetic"],
            "reading": r["reading"] or None,
            "meaning": r["meaning"],
            "example": r["example"],
            "upgraded_from": r["upgraded_from"] or None,
            "mastered": bool(r["mastered"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def find_dictionary_word(language: str, word: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        r = conn.execute(
            "SELECT * FROM dictionary_words WHERE language = ? AND LOWER(TRIM(word)) = LOWER(TRIM(?)) LIMIT 1",
            (_norm_lang(language), word),
        ).fetchone()
    if not r:
        return None
    return {
        "id": r["id"],
        "language": r["language"],
        "word": r["word"],
        "phonetic": r["phonetic"],
        "reading": r["reading"] or None,
        "meaning": r["meaning"],
        "example": r["example"],
        "upgraded_from": r["upgraded_from"] or None,
        "mastered": bool(r["mastered"]),
        "created_at": r["created_at"],
    }


def add_dictionary_word(item: dict[str, Any]) -> dict[str, Any]:
    lang = _norm_lang(item.get("language", "en"))
    clean_word = item["word"].strip()
    existing = find_dictionary_word(lang, clean_word)
    if existing is not None:
        return existing

    word_id = str(uuid.uuid4())
    now = _now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO dictionary_words
            (id, language, word, phonetic, reading, meaning, example, upgraded_from, mastered, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                word_id,
                lang,
                clean_word,
                item.get("phonetic", ""),
                item.get("reading", "") or "",
                item.get("meaning", ""),
                item.get("example", ""),
                item.get("upgraded_from", "") or "",
                now,
            ),
        )
    return {
        "id": word_id,
        "language": lang,
        "word": clean_word,
        "phonetic": item.get("phonetic", ""),
        "reading": item.get("reading") or None,
        "meaning": item.get("meaning", ""),
        "example": item.get("example", ""),
        "upgraded_from": item.get("upgraded_from") or None,
        "mastered": False,
        "created_at": now,
    }


def update_word_mastered(word_id: str, mastered: bool) -> dict[str, Any] | None:
    with get_conn() as conn:
        cur = conn.execute(
            "UPDATE dictionary_words SET mastered = ? WHERE id = ?",
            (1 if mastered else 0, word_id),
        )
        if cur.rowcount == 0:
            return None
        r = conn.execute("SELECT * FROM dictionary_words WHERE id = ?", (word_id,)).fetchone()
    return {
        "id": r["id"],
        "language": r["language"],
        "word": r["word"],
        "phonetic": r["phonetic"],
        "reading": r["reading"] or None,
        "meaning": r["meaning"],
        "example": r["example"],
        "upgraded_from": r["upgraded_from"] or None,
        "mastered": bool(r["mastered"]),
        "created_at": r["created_at"],
    }


def delete_dictionary_word(word_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM dictionary_words WHERE id = ?", (word_id,))
        return cur.rowcount > 0


def get_analytics(language: str) -> dict[str, Any]:
    lang = _norm_lang(language)
    with get_conn() as conn:
        track = _compute_track_summary(conn, lang)
        act_rows = conn.execute(
            "SELECT activity_date, SUM(minutes) AS mins, SUM(sessions_count) AS cnt "
            "FROM daily_activity WHERE language = ? GROUP BY activity_date",
            (lang,),
        ).fetchall()
        lang_langs = conn.execute("SELECT COUNT(DISTINCT language) FROM sessions").fetchone()[0]

    sessions = list_sessions(language=lang, limit=100)
    words_count = track["words_saved"]
    activity_map = {r["activity_date"]: float(r["mins"] or 0.0) for r in act_rows}

    axes = [
        ("Pronunciation", "pronunciation"),
        ("Fluency", "fluency"),
        ("Grammar", "grammar"),
        ("Vocabulary", "vocabulary"),
        ("Content", "content"),
    ]
    if sessions:
        latest_scores = sessions[0].get("scores", {})
        cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
        recent = [s for s in sessions if s.get("created_at", "") >= cutoff] or sessions[:7]
        radar = []
        for label, key in axes:
            non_zero_lat = next(
                (int(round(s.get("scores", {}).get(key, 0))) for s in sessions if s.get("scores", {}).get(key, 0) > 0),
                0,
            )
            lat_raw = int(round(latest_scores.get(key, 0)))
            lat = lat_raw if lat_raw > 0 else non_zero_lat
            vals = [s.get("scores", {}).get(key, 0) for s in recent if s.get("scores", {}).get(key, 0) > 0]
            avg = int(round(sum(vals) / len(vals))) if vals else 0
            radar.append({"metric": label, "latest": lat, "average": avg})
        current_band = round(float(sessions[0].get("band_score", 6.0)), 1)
        current_jlpt = sessions[0].get("jlpt_level") or _band_to_jlpt(current_band)
        best_band = max(float(s.get("band_score", 0.0)) for s in sessions)
    else:
        radar = [{"metric": label, "latest": 0, "average": 0} for label, _ in axes]
        current_band = 0.0
        current_jlpt = "N4" if lang == "ja" else ""
        best_band = 0.0

    today = date.today()
    heatmap = []
    for offset in range(29, -1, -1):
        d = today - timedelta(days=offset)
        ds = d.isoformat()
        mins = round(activity_map.get(ds, 0.0), 1)
        if mins <= 0:
            lvl = 0
        elif mins < 5:
            lvl = 1
        elif mins < 15:
            lvl = 2
        elif mins < 30:
            lvl = 3
        else:
            lvl = 4
        heatmap.append({"date": ds, "day": d.day, "minutes": mins, "level": lvl})

    day_scores: dict[str, list[int]] = {}
    for s in sessions:
        ds = s.get("created_at", "")[:10]
        day_scores.setdefault(ds, []).append(int(s.get("overall_score", 0)))
    trend = []
    for offset in range(6, -1, -1):
        d = today - timedelta(days=offset)
        ds = d.isoformat()
        sc_list = day_scores.get(ds, [])
        avg_sc = int(round(sum(sc_list) / len(sc_list))) if sc_list else 0
        trend.append(
            {
                "label": d.strftime("%a"),
                "score": avg_sc,
                "minutes": round(activity_map.get(ds, 0.0), 1),
            }
        )

    total_calls = sum(1 for s in sessions if s.get("session_type") == "call")
    magic_count = sum(1 for s in sessions if s.get("session_type") == "magic60")
    band7_unlocked = best_band >= 7.0

    if lang == "ja":
        achievements = [
            {
                "id": "first_speech",
                "title": "初60秒スピーチ",
                "description": "最初の60秒スピーチ練習を完了する。",
                "unlocked": magic_count >= 1,
                "progress": min(magic_count, 1),
                "target": 1,
            },
            {
                "id": "streak_7",
                "title": "7日連続ストリーク",
                "description": "日本語の練習を7日間継続する。",
                "unlocked": track["streak_days"] >= 7,
                "progress": min(track["streak_days"], 7),
                "target": 7,
            },
            {
                "id": "band_7",
                "title": "Band 7.0+ / N2+",
                "description": "日本語セッションでN2相当以上に到達する。",
                "unlocked": band7_unlocked,
                "progress": 1 if band7_unlocked else 0,
                "target": 1,
            },
            {
                "id": "bilingual_explorer",
                "title": "バイリンガル探検家",
                "description": "英語と日本語の両方でセッションを完了する。",
                "unlocked": lang_langs >= 2,
                "progress": min(lang_langs, 2),
                "target": 2,
            },
            {
                "id": "vocab_25",
                "title": "単語コレクター",
                "description": "日本語の単語帳に25語を保存する。",
                "unlocked": words_count >= 25,
                "progress": min(words_count, 25),
                "target": 25,
            },
            {
                "id": "live_calls_5",
                "title": "ライブ通話マスター",
                "description": "日本語のライブ通話を5回完了する。",
                "unlocked": total_calls >= 5,
                "progress": min(total_calls, 5),
                "target": 5,
            },
        ]
    else:
        achievements = [
            {
                "id": "first_speech",
                "title": "First 60s Speech",
                "description": "Complete your first 60-Second Magic recording.",
                "unlocked": magic_count >= 1,
                "progress": min(magic_count, 1),
                "target": 1,
            },
            {
                "id": "streak_7",
                "title": "7-Day Flame",
                "description": "Keep your English speaking streak alive for 7 days.",
                "unlocked": track["streak_days"] >= 7,
                "progress": min(track["streak_days"], 7),
                "target": 7,
            },
            {
                "id": "band_7",
                "title": "Band 7.0+ Speaker",
                "description": "Reach an estimated Band 7.0 or higher in English.",
                "unlocked": band7_unlocked,
                "progress": 1 if band7_unlocked else 0,
                "target": 1,
            },
            {
                "id": "bilingual_explorer",
                "title": "Bilingual Explorer",
                "description": "Complete sessions in both English and Japanese.",
                "unlocked": lang_langs >= 2,
                "progress": min(lang_langs, 2),
                "target": 2,
            },
            {
                "id": "vocab_25",
                "title": "Word Collector",
                "description": "Save 25 words in this language track.",
                "unlocked": words_count >= 25,
                "progress": min(words_count, 25),
                "target": 25,
            },
            {
                "id": "live_calls_5",
                "title": "Call Regular",
                "description": "Complete 5 live voice calls in English.",
                "unlocked": total_calls >= 5,
                "progress": min(total_calls, 5),
                "target": 5,
            },
        ]

    return {
        "language": lang,
        "streak_days": track["streak_days"],
        "xp": track["xp"],
        "total_sessions": len(sessions),
        "total_minutes": track["total_minutes"],
        "words_saved": words_count,
        "current_band": current_band,
        "current_jlpt": current_jlpt,
        "radar": radar,
        "heatmap": heatmap,
        "trend": trend,
        "achievements": achievements,
    }


def export_all_data() -> dict[str, Any]:
    prof = get_profile()
    return {
        "exported_at": _now_iso(),
        "profile": prof,
        "tracks": prof["tracks"],
        "analytics": {
            "en": get_analytics("en"),
            "ja": get_analytics("ja"),
        },
        "sessions": {
            "en": list_sessions("en", limit=500),
            "ja": list_sessions("ja", limit=500),
        },
        "dictionary": {
            "en": list_dictionary("en"),
            "ja": list_dictionary("ja"),
        },
        "lesson_progress": get_lesson_progress_map(),
    }


def _band_to_jlpt(band: float) -> str:
    if band >= 8.0:
        return "N1"
    if band >= 7.0:
        return "N2"
    if band >= 6.0:
        return "N3"
    if band >= 5.0:
        return "N4"
    return "N5"
