"""FastAPI server for Voicing (API + Live WS + built SPA)."""
from __future__ import annotations

import re
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import ai_service, curriculum, db, live_proxy, tts_service

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
MAX_AUDIO_BYTES = 15 * 1024 * 1024  # 15 MB
MIN_AUDIO_BYTES = 400
MAX_HINT_CHARS = 8000
BLOCKED_MIME_PREFIXES = ("text/", "image/", "application/json", "application/javascript")

PLACEHOLDER_ANSWERS = {
    "(no spoken answer captured)",
    "no spoken answer captured",
    "（回答がスキップされました）",
    "回答がスキップされました",
    "(skipped)",
    "skipped",
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="Voicing API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8787",
        "http://localhost:8787",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request schemas
# ---------------------------------------------------------------------------

class ProfileUpdateRequest(BaseModel):
    lang: Literal["en", "ja"] | None = None
    name: str | None = Field(default=None, max_length=80)
    native_language: str | None = Field(default=None, max_length=60)
    target_language: Literal["en", "ja"] | None = None
    goal: str | None = Field(default=None, max_length=120)
    target_level: str | None = Field(default=None, max_length=60)
    daily_goal_minutes: int | None = Field(default=None, ge=5, le=180)
    voice_engine: Literal["gemini_live", "hybrid_local"] | None = None
    preferred_coach_en: str | None = Field(default=None, max_length=40)
    preferred_coach_ja: str | None = Field(default=None, max_length=40)
    onboarding_completed: bool | None = None
    gemini_api_key: str | None = Field(default=None, max_length=256)


class LessonCompleteBody(BaseModel):
    score: int = Field(default=100, ge=0, le=100)
    language: Literal["en", "ja"] = "en"


class ConversationTurnBody(BaseModel):
    language: Literal["en", "ja"] = "en"
    scenario_id: str | None = None
    custom_scenario: str | None = Field(default=None, max_length=400)
    coach_name: str | None = None
    history: list[dict[str, str]] = Field(default_factory=list)
    user_text: str = Field(min_length=1, max_length=4000)


class FinishConversationBody(BaseModel):
    language: Literal["en", "ja"] = "en"
    session_type: Literal["call", "roleplay"] = "roleplay"
    title: str = Field(default="Speaking Session", max_length=200)
    duration_sec: int = Field(default=60, ge=1, le=7200)
    transcript_turns: list[dict[str, str]] = Field(default_factory=list)


class MockTestEvaluateBody(BaseModel):
    language: Literal["en", "ja"] = "en"
    test_id: str
    test_title: str = Field(max_length=200)
    duration_sec: int = Field(default=300, ge=1, le=7200)
    answers: list[dict[str, Any]] = Field(default_factory=list)


class TtsBody(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    language: Literal["en", "ja"] = "en"
    voice: str | None = None
    rate: str | None = None


class AddDictionaryBody(BaseModel):
    language: Literal["en", "ja"] = "en"
    word: str = Field(min_length=1, max_length=120)
    phonetic: str = Field(default="", max_length=120)
    reading: str = Field(default="", max_length=160)
    meaning: str = Field(default="", max_length=400)
    example: str = Field(default="", max_length=500)
    upgraded_from: str = Field(default="", max_length=120)


class PatchDictionaryBody(BaseModel):
    mastered: bool


def _is_meaningful_text(text: str, language: str) -> bool:
    clean = (text or "").strip()
    if not clean:
        return False
    if language == "ja":
        no_space = re.sub(r"[\s。、！？.,!?]", "", clean)
        return len(no_space) >= 6
    words = re.findall(r"[A-Za-z0-9']+", clean)
    return len(words) >= 3


def _is_placeholder_answer(answer: str) -> bool:
    norm = (answer or "").strip().lower()
    if not norm:
        return True
    if norm in PLACEHOLDER_ANSWERS:
        return True
    return norm.startswith("(no spoken") or norm.startswith("（回答がスキップ")


# ---------------------------------------------------------------------------
# Health, Profile & Export
# ---------------------------------------------------------------------------

@app.get("/api/health")
async def health():
    gemini_ready = bool(db.get_gemini_api_key())
    return {
        "status": "ok",
        "gemini_configured": gemini_ready,
        "live_model": live_proxy.LIVE_MODEL,
        "eval_model": ai_service.EVAL_MODEL,
        "edge_tts_ready": True,
        "engine_modes": ["gemini_live", "hybrid_local"] if gemini_ready else ["hybrid_local"],
    }


@app.get("/api/profile")
async def get_profile(lang: str | None = Query(default=None)):
    return db.get_profile(lang)


@app.put("/api/profile")
async def put_profile(patch: ProfileUpdateRequest):
    return db.update_profile(patch.model_dump(exclude_unset=True))


@app.get("/api/export")
async def export_data():
    return db.export_all_data()


# ---------------------------------------------------------------------------
# Curriculum & Lesson Progress
# ---------------------------------------------------------------------------

@app.get("/api/curriculum")
async def get_curriculum(lang: str = Query(default="en")):
    return curriculum.get_curriculum(lang)


@app.post("/api/lessons/{lesson_id}/complete")
async def complete_lesson(lesson_id: str, body: LessonCompleteBody):
    lesson = curriculum.find_lesson(lesson_id)
    if lesson is None:
        raise HTTPException(status_code=404, detail=f"Unknown lesson_id: {lesson_id}")
    return db.mark_lesson_complete(
        lesson_id,
        body.score,
        body.language,
        xp_reward=int(lesson["xp_reward"]),
        duration_min=float(lesson["duration_min"]),
    )


# ---------------------------------------------------------------------------
# Speech Evaluation, Audio Playback & Pronunciation Check
# ---------------------------------------------------------------------------

@app.post("/api/evaluate-speech")
async def evaluate_speech(
    prompt: str = Form(...),
    language: str = Form("en"),
    duration_sec: int = Form(60),
    transcript_hint: str = Form(""),
    session_type: str = Form("magic60"),
    audio: UploadFile | None = File(default=None),
):
    lang = "ja" if language == "ja" else "en"
    hint = (transcript_hint or "").strip()[:MAX_HINT_CHARS]
    audio_bytes: bytes | None = None
    audio_mime = "audio/webm"
    audio_filename: str | None = None
    audio_url: str | None = None

    if audio is not None:
        content_type = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
        if any(content_type.startswith(p) for p in BLOCKED_MIME_PREFIXES):
            raise HTTPException(status_code=415, detail=f"Unsupported audio MIME type: {content_type}")
        raw = await audio.read(MAX_AUDIO_BYTES + 1)
        if len(raw) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="Audio file exceeds 15 MB limit.")
        if raw and len(raw) < MIN_AUDIO_BYTES and not hint:
            raise HTTPException(
                status_code=422,
                detail="Recording was too short or empty. Please speak for a few seconds and try again.",
            )
        if raw and len(raw) >= MIN_AUDIO_BYTES:
            audio_bytes = raw
            audio_mime = content_type
            ext = (
                ".wav"
                if "wav" in audio_mime
                else ".mp3"
                if ("mpeg" in audio_mime or "mp3" in audio_mime)
                else ".mp4"
                if "mp4" in audio_mime
                else ".webm"
            )
            audio_filename = f"{uuid.uuid4().hex}{ext}"
            out_path = db.UPLOADS_DIR / audio_filename
            out_path.write_bytes(raw)
            audio_url = f"/api/audio/{audio_filename}"

    if not audio_bytes and not hint:
        raise HTTPException(status_code=422, detail="No speech captured. Please record audio or enter text.")

    if not audio_bytes and not _is_meaningful_text(hint, lang):
        raise HTTPException(
            status_code=422,
            detail=(
                "もう少し長く（6文字以上）入力すると、より正確なフィードバックが得られます。"
                if lang == "ja"
                else "Say or type at least one full sentence (3+ words) so your coach can give accurate feedback."
            ),
        )

    prof = db.get_profile()
    report = await ai_service.evaluate_speech(
        audio_bytes=audio_bytes,
        audio_mime=audio_mime,
        prompt=prompt[:2000],
        language=lang,
        duration_sec=max(1, min(3600, int(duration_sec))),
        transcript_hint=hint,
        session_type=session_type if session_type in ("magic60", "call", "roleplay", "mocktest") else "magic60",
        audio_url=audio_url,
        native_language=prof.get("native_language", "English"),
    )
    db.save_session(report, audio_filename=audio_filename)
    return report


@app.get("/api/audio/{filename}")
async def get_audio(filename: str):
    safe_name = Path(filename).name
    target = (db.UPLOADS_DIR / safe_name).resolve()
    if db.UPLOADS_DIR.resolve() not in target.parents or not target.exists():
        raise HTTPException(status_code=404, detail="Audio recording not found")
    media_type = (
        "audio/wav"
        if safe_name.endswith(".wav")
        else "audio/mpeg"
        if safe_name.endswith(".mp3")
        else "audio/mp4"
        if safe_name.endswith(".mp4")
        else "audio/webm"
    )
    return FileResponse(path=target, media_type=media_type)


@app.post("/api/pronunciation-check")
async def pronunciation_check(
    target_word: str = Form(...),
    target_sentence: str = Form(""),
    language: str = Form("en"),
    transcript_hint: str = Form(""),
    audio: UploadFile | None = File(default=None),
):
    audio_bytes: bytes | None = None
    audio_mime = "audio/webm"
    if audio is not None:
        content_type = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
        if any(content_type.startswith(p) for p in BLOCKED_MIME_PREFIXES):
            raise HTTPException(status_code=415, detail=f"Unsupported audio MIME type: {content_type}")
        raw = await audio.read(MAX_AUDIO_BYTES + 1)
        if len(raw) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="Audio file exceeds 15 MB limit.")
        if raw and len(raw) > 64:
            audio_bytes = raw
            audio_mime = content_type
    prof = db.get_profile()
    return await ai_service.check_pronunciation(
        audio_bytes=audio_bytes,
        audio_mime=audio_mime,
        target_word=target_word[:120],
        target_sentence=target_sentence[:500],
        language="ja" if language == "ja" else "en",
        transcript_hint=(transcript_hint or "")[:1000],
        native_language=prof.get("native_language", "English"),
    )


# ---------------------------------------------------------------------------
# Conversation Mode & Mock Tests
# ---------------------------------------------------------------------------

@app.post("/api/conversation/turn")
async def conversation_turn(body: ConversationTurnBody):
    sc = curriculum.find_scenario(body.scenario_id)
    prof = db.get_profile()
    title = sc["title"] if sc else (body.custom_scenario or "Free Conversation")
    role = sc["coach_role"] if sc else ("日本語コーチ" if body.language == "ja" else "Speaking Coach")
    coach_name = body.coach_name or (sc["coach_name"] if sc else ("Yuki" if body.language == "ja" else "Sarah"))
    return await ai_service.conversation_turn(
        language=body.language,
        scenario_title=title,
        scenario_role=role,
        coach_name=coach_name,
        history=body.history,
        user_text=body.user_text,
        native_language=prof.get("native_language", "English"),
    )


@app.post("/api/conversation/finish")
async def conversation_finish(body: FinishConversationBody):
    user_turns = [t for t in body.transcript_turns if t.get("role") == "user" and str(t.get("text", "")).strip()]
    if not user_turns:
        raise HTTPException(status_code=422, detail="No user turns recorded to evaluate.")
    prof = db.get_profile()
    report = await ai_service.finish_conversation(
        language=body.language,
        session_type=body.session_type,
        title=body.title,
        duration_sec=max(10, body.duration_sec),
        transcript_turns=body.transcript_turns,
        native_language=prof.get("native_language", "English"),
    )
    db.save_session(report, audio_filename=None)
    return report


@app.post("/api/mock-test/evaluate")
async def mock_test_evaluate(body: MockTestEvaluateBody):
    real_answers = [a for a in body.answers if not _is_placeholder_answer(str(a.get("answer", "")))]
    skipped_count = max(0, len(body.answers) - len(real_answers))
    if not real_answers:
        raise HTTPException(
            status_code=422,
            detail="Please answer at least one question before finishing the mock test.",
        )
    prof = db.get_profile()
    report = await ai_service.evaluate_mock_test(
        language=body.language,
        test_title=body.test_title,
        duration_sec=max(30, body.duration_sec),
        answers=real_answers,
        total_questions=max(len(real_answers), len(body.answers)),
        skipped_count=skipped_count,
        native_language=prof.get("native_language", "English"),
    )
    db.save_session(report, audio_filename=None)
    return report


# ---------------------------------------------------------------------------
# TTS (edge-tts cached)
# ---------------------------------------------------------------------------

@app.post("/api/tts")
async def tts_endpoint(body: TtsBody):
    try:
        mp3_path = await tts_service.synthesize_mp3(
            text=body.text,
            language=body.language,
            voice=body.voice,
            rate=body.rate,
        )
        return FileResponse(path=mp3_path, media_type="audio/mpeg")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        return JSONResponse(status_code=503, content={"error": f"TTS unavailable: {exc}"})


# ---------------------------------------------------------------------------
# Dictionary
# ---------------------------------------------------------------------------

@app.get("/api/dictionary")
async def get_dictionary(lang: str | None = Query(default=None)):
    return db.list_dictionary(language=lang)


@app.post("/api/dictionary")
async def add_dictionary(body: AddDictionaryBody):
    clean = body.word.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Word cannot be empty")
    if len(clean) > 100:
        raise HTTPException(status_code=422, detail="Word or phrase must be 100 characters or fewer.")
    existing = db.find_dictionary_word(body.language, clean)
    if existing is not None:
        return existing
    prof = db.get_profile()
    enriched = await ai_service.enrich_dictionary_word(
        language=body.language,
        word=clean,
        phonetic=body.phonetic,
        reading=body.reading,
        meaning=body.meaning,
        example=body.example,
        upgraded_from=body.upgraded_from,
        native_language=prof.get("native_language", "English"),
    )
    return db.add_dictionary_word(enriched)


@app.patch("/api/dictionary/{word_id}")
async def patch_dictionary(word_id: str, body: PatchDictionaryBody):
    updated = db.update_word_mastered(word_id, body.mastered)
    if not updated:
        raise HTTPException(status_code=404, detail="Word not found")
    return updated


@app.delete("/api/dictionary/{word_id}")
async def delete_dictionary(word_id: str):
    if not db.delete_dictionary_word(word_id):
        raise HTTPException(status_code=404, detail="Word not found")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Sessions & Analytics
# ---------------------------------------------------------------------------

@app.get("/api/sessions")
async def get_sessions(lang: str | None = Query(default=None)):
    return db.list_sessions(language=lang)


@app.get("/api/sessions/{session_id}")
async def get_session(session_id: str):
    s = db.get_session(session_id)
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    return s


@app.get("/api/analytics")
async def get_analytics(lang: str = Query(default="en")):
    return db.get_analytics("ja" if lang == "ja" else "en")


# ---------------------------------------------------------------------------
# Real-time Gemini Live WebSocket Proxy
# ---------------------------------------------------------------------------

@app.websocket("/ws/live")
async def ws_live(websocket: WebSocket):
    await live_proxy.handle_live_ws(websocket)


# ---------------------------------------------------------------------------
# Serve built React SPA when frontend/dist exists
# ---------------------------------------------------------------------------

if (FRONTEND_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path.startswith("ws/"):
        raise HTTPException(status_code=404, detail="Not found")
    if FRONTEND_DIST.exists():
        candidate = (FRONTEND_DIST / full_path).resolve()
        if FRONTEND_DIST.resolve() in candidate.parents and candidate.is_file():
            return FileResponse(path=candidate)
        index = FRONTEND_DIST / "index.html"
        if index.is_file():
            return FileResponse(path=index)
    return JSONResponse(
        {
            "app": "Voicing API",
            "status": "running",
            "frontend": "Run `npm run build` inside frontend/ or start Vite dev server on :5173.",
        }
    )
