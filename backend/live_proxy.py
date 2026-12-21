"""Full-duplex WebSocket proxy bridging browser <-> Gemini Live Native Audio."""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import websockets
from fastapi import WebSocket, WebSocketDisconnect

from . import ai_service
from .db import get_gemini_api_key, get_profile

logger = logging.getLogger(__name__)

LIVE_MODEL = "models/gemini-2.5-flash-native-audio-latest"
GEMINI_LIVE_BASE = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
)

COACH_VOICES: dict[str, str] = {
    "sarah": "Aoede",
    "emma": "Kore",
    "yuki": "Leda",
    "kenji": "Fenrir",
}

COACH_PERSONAS: dict[str, str] = {
    "sarah": "Sarah, a warm, upbeat American English speaking coach.",
    "emma": "Emma, a poised British English IELTS examiner and workplace coach.",
    "yuki": "Yuki (ユキ), a warm, encouraging Tokyo native Japanese speaking coach.",
    "kenji": "Kenji (ケンジ), a calm, professional Tokyo Japanese business & Keigo coach.",
}


def _sanitize_error(msg: str, api_key: str | None) -> str:
    clean = str(msg)
    if api_key and api_key in clean:
        clean = clean.replace(api_key, "[REDACTED]")
    return clean[:240]


def _build_system_instruction(
    language: str,
    coach: str,
    scenario: str,
    pace: str,
    coaching_mode: str,
) -> str:
    persona = COACH_PERSONAS.get(coach, COACH_PERSONAS["yuki" if language == "ja" else "sarah"])
    pace_note = {
        "slow": "Speak slightly slower and very clearly with short sentences.",
        "fast": "Speak at a lively native conversational tempo.",
    }.get(pace, "Speak at a warm, natural conversational tempo.")

    correction_note = (
        "Keep the conversation flowing naturally; offer only one brief gentle tip if an error blocks clarity."
        if coaching_mode == "gentle"
        else "Prioritize natural human conversation first, reacting genuinely before asking a follow-up question."
    )

    if language == "ja":
        return (
            f"You are {persona} Conduct this live voice call in natural Japanese (丁寧語/desu-masu by default, matching the user's register). "
            f"Scenario / topic: {scenario or 'Free Japanese daily conversation'}. "
            f"{pace_note} {correction_note} "
            "Keep each spoken turn concise (1–3 short sentences) so the learner speaks most of the time, and end with one natural follow-up question."
        )
    return (
        f"You are {persona} Conduct this live voice call in natural English. "
        f"Scenario / topic: {scenario or 'Free English daily conversation'}. "
        f"{pace_note} {correction_note} "
        "Keep each spoken turn concise (1–3 short sentences) so the learner speaks most of the time, and end with one natural follow-up question."
    )


async def _open_gemini_ws(api_key: str):
    """Connect using x-goog-api-key header (preferred), falling back to query param if rejected."""
    try:
        return await websockets.connect(
            GEMINI_LIVE_BASE,
            additional_headers={"x-goog-api-key": api_key},
            max_size=None,
            open_timeout=15,
        )
    except TypeError:
        return await websockets.connect(
            f"{GEMINI_LIVE_BASE}?key={api_key}",
            max_size=None,
            open_timeout=15,
        )
    except Exception as exc:
        logger.warning("Gemini Live header auth failed (%s); retrying with query param", _sanitize_error(str(exc), api_key))
        return await websockets.connect(
            f"{GEMINI_LIVE_BASE}?key={api_key}",
            max_size=None,
            open_timeout=15,
        )


def _make_setup_payload(voice_name: str, system_text: str, include_vad: bool = True) -> dict[str, Any]:
    setup: dict[str, Any] = {
        "model": LIVE_MODEL,
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {
                        "voiceName": voice_name,
                    }
                }
            },
        },
        "systemInstruction": {"parts": [{"text": system_text}]},
        "inputAudioTranscription": {},
        "outputAudioTranscription": {},
    }
    if include_vad:
        setup["realtimeInputConfig"] = {
            "automaticActivityDetection": {
                "silenceDurationMs": 900,
            }
        }
    return {"setup": setup}


async def handle_live_ws(ws: WebSocket) -> None:
    await ws.accept()
    api_key = get_gemini_api_key()
    if not api_key:
        await ws.send_json(
            {"type": "error", "message": "GEMINI_API_KEY is not configured. Switch to Hybrid Local mode or add a key in Profile → Settings."}
        )
        await ws.close(code=1011)
        return

    try:
        raw_init = await asyncio.wait_for(ws.receive_text(), timeout=15.0)
        init_msg: dict[str, Any] = json.loads(raw_init)
    except WebSocketDisconnect:
        return
    except Exception:
        await ws.send_json({"type": "error", "message": "Expected valid JSON init frame."})
        await ws.close(code=1008)
        return

    if init_msg.get("type") != "init":
        await ws.send_json({"type": "error", "message": "First message must be type='init'."})
        await ws.close(code=1008)
        return

    language = "ja" if init_msg.get("language") == "ja" else "en"
    coach = str(init_msg.get("coach") or ("yuki" if language == "ja" else "sarah")).lower()
    scenario = str(init_msg.get("scenario") or "").strip()
    pace = str(init_msg.get("pace") or "natural").lower()
    coaching_mode = str(init_msg.get("coaching_mode") or "gentle").lower()
    voice_name = COACH_VOICES.get(coach, "Leda" if language == "ja" else "Aoede")
    system_text = _build_system_instruction(language, coach, scenario, pace, coaching_mode)
    native_language = get_profile().get("native_language", "English")

    gemini_ws = None
    hint_tasks: set[asyncio.Task[None]] = set()
    try:
        gemini_ws = await _open_gemini_ws(api_key)
        await gemini_ws.send(json.dumps(_make_setup_payload(voice_name, system_text, include_vad=True)))

        first_raw = await asyncio.wait_for(gemini_ws.recv(), timeout=15.0)
        first_data = json.loads(first_raw)
        if "error" in first_data:
            logger.warning("Gemini Live VAD setup rejected (%s); retrying with default VAD", _sanitize_error(str(first_data["error"]), api_key))
            try:
                await gemini_ws.close()
            except Exception:
                pass
            gemini_ws = await _open_gemini_ws(api_key)
            await gemini_ws.send(json.dumps(_make_setup_payload(voice_name, system_text, include_vad=False)))
            first_raw = await asyncio.wait_for(gemini_ws.recv(), timeout=15.0)
            first_data = json.loads(first_raw)
            if "error" in first_data:
                err_msg = _sanitize_error(first_data["error"].get("message", "Live setup error"), api_key)
                await ws.send_json({"type": "error", "message": err_msg})
                return

        await ws.send_json({"type": "ready", "model": LIVE_MODEL})

        # Auto-greet immediately so the coach opens the call without awkward silence
        topic_hint = scenario or ("自由会話" if language == "ja" else "free conversation")
        greet_prompt = (
            f"学習者に日本語で1〜2文だけ温かく挨拶し、「{topic_hint}」の会話を始めてください。"
            if language == "ja"
            else f"Greet the learner warmly in 1-2 short natural sentences in English and open the scenario: {topic_hint}."
        )
        await gemini_ws.send(
            json.dumps(
                {
                    "clientContent": {
                        "turns": [{"role": "user", "parts": [{"text": greet_prompt}]}],
                        "turnComplete": True,
                    }
                }
            )
        )

        stop_event = asyncio.Event()
        # Server-side interrupt suppression state
        state: dict[str, Any] = {
            "suppress_output": False,
            "coach_streaming": False,
            "pending_text": None,
            "coach_buf": "",
            "user_buf": "",
            "hint_gen": 0,
        }

        async def push_dynamic_hint(coach_line: str, user_line: str, gen: int) -> None:
            if not coach_line.strip() or stop_event.is_set():
                return
            try:
                hint_data = await ai_service.generate_live_hint(
                    language=language,
                    coach_text=coach_line,
                    user_text=user_line,
                    native_language=native_language,
                )
                if stop_event.is_set() or gen != state["hint_gen"]:
                    return
                await ws.send_json(
                    {
                        "type": "hint",
                        "hint": hint_data["hint"],
                        "translation": hint_data["translation"],
                        "tip": hint_data["tip"],
                    }
                )
            except Exception:
                pass

        async def client_to_gemini() -> None:
            try:
                while not stop_event.is_set():
                    raw_msg = await ws.receive_text()
                    try:
                        msg = json.loads(raw_msg)
                    except json.JSONDecodeError:
                        await ws.send_json({"type": "error", "message": "Invalid JSON frame"})
                        continue
                    if not isinstance(msg, dict):
                        continue

                    mtype = msg.get("type")
                    if mtype == "audio":
                        data = msg.get("data")
                        if data:
                            await gemini_ws.send(
                                json.dumps(
                                    {
                                        "realtimeInput": {
                                            "audio": {
                                                "data": data,
                                                "mimeType": "audio/pcm;rate=16000",
                                            }
                                        }
                                    }
                                )
                            )
                    elif mtype == "audio_stream_end":
                        await gemini_ws.send(json.dumps({"realtimeInput": {"audioStreamEnd": True}}))
                    elif mtype == "text":
                        txt = str(msg.get("text") or "").strip()
                        if txt:
                            state["user_buf"] = txt
                            state["coach_buf"] = ""
                            state["hint_gen"] += 1
                            # If coach is mid-stream, drop any 30ms residual Turn A frames until Gemini emits `interrupted` (~70ms)
                            if state["coach_streaming"]:
                                state["suppress_output"] = True
                            else:
                                state["suppress_output"] = False
                            # realtimeInput.text triggers instant server-side barge-in + immediate Turn B reply
                            await gemini_ws.send(json.dumps({"realtimeInput": {"text": txt}}))
                    elif mtype == "interrupt":
                        # Suppress stale trailing audio/output_transcript chunks server-side until Turn A ends!
                        state["suppress_output"] = True
                        state["coach_buf"] = ""
                        state["hint_gen"] += 1
            except WebSocketDisconnect:
                pass
            except asyncio.CancelledError:
                pass
            finally:
                stop_event.set()

        async def gemini_to_client() -> None:
            try:
                async for raw in gemini_ws:
                    if stop_event.is_set():
                        break
                    data = json.loads(raw)
                    server = data.get("serverContent")
                    if not server:
                        continue

                    if server.get("interrupted"):
                        state["coach_streaming"] = False
                        state["suppress_output"] = False
                        state["coach_buf"] = ""
                        await ws.send_json({"type": "interrupted"})
                        continue

                    in_tr = server.get("inputTranscription")
                    if isinstance(in_tr, dict) and in_tr.get("text"):
                        if not state["coach_streaming"]:
                            state["suppress_output"] = False
                        state["user_buf"] += in_tr["text"]
                        await ws.send_json({"type": "input_transcript", "text": in_tr["text"]})

                    out_tr = server.get("outputTranscription")
                    model_turn = server.get("modelTurn") or {}
                    has_model_output = bool(
                        (isinstance(out_tr, dict) and out_tr.get("text"))
                        or (model_turn.get("parts") or [])
                    )
                    if has_model_output:
                        state["coach_streaming"] = True

                    if not state["suppress_output"]:
                        if isinstance(out_tr, dict) and out_tr.get("text"):
                            state["coach_buf"] += out_tr["text"]
                            await ws.send_json({"type": "output_transcript", "text": out_tr["text"]})

                        for part in model_turn.get("parts") or []:
                            inline = part.get("inlineData")
                            if isinstance(inline, dict) and inline.get("data"):
                                mime = str(inline.get("mimeType") or "")
                                if "audio" in mime or not mime:
                                    await ws.send_json({"type": "audio", "data": inline["data"]})

                    if server.get("turnComplete"):
                        was_suppressed = state["suppress_output"]
                        state["coach_streaming"] = False
                        state["suppress_output"] = False
                        coach_line = state["coach_buf"].strip()
                        user_line = state["user_buf"].strip()
                        state["coach_buf"] = ""
                        state["user_buf"] = ""
                        await ws.send_json({"type": "turn_complete"})
                        if not was_suppressed and coach_line:
                            state["hint_gen"] += 1
                            gen = state["hint_gen"]
                            t = asyncio.create_task(push_dynamic_hint(coach_line, user_line, gen))
                            hint_tasks.add(t)
                            t.add_done_callback(hint_tasks.discard)
            except asyncio.CancelledError:
                pass
            except Exception as exc:
                if not stop_event.is_set():
                    logger.warning("Gemini Live downstream error: %s", _sanitize_error(str(exc), api_key))
                    try:
                        await ws.send_json({"type": "error", "message": _sanitize_error(str(exc), api_key)})
                    except Exception:
                        pass
            finally:
                stop_event.set()

        tasks = [
            asyncio.create_task(client_to_gemini()),
            asyncio.create_task(gemini_to_client()),
        ]
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in pending:
            t.cancel()
        await asyncio.gather(*pending, *done, return_exceptions=True)

    except Exception as exc:
        logger.warning("Gemini Live unavailable: %s", _sanitize_error(str(exc), api_key))
        try:
            await ws.send_json(
                {
                    "type": "error",
                    "message": f"Gemini Live unavailable: {_sanitize_error(str(exc), api_key)}",
                }
            )
        except Exception:
            pass
    finally:
        for t in list(hint_tasks):
            t.cancel()
        if gemini_ws is not None:
            try:
                await gemini_ws.close()
            except Exception:
                pass
        try:
            await ws.close()
        except Exception:
            pass
