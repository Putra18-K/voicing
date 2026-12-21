"""Neural TTS service via edge_tts with MD5 disk caching."""
from __future__ import annotations

import hashlib
import re
import uuid
from pathlib import Path

import edge_tts

from .db import TTS_CACHE_DIR

VOICE_ALIASES: dict[str, str] = {
    # English coaches
    "sarah": "en-US-AvaNeural",
    "emma": "en-GB-SoniaNeural",
    "alex": "en-US-AndrewNeural",
    # Japanese coaches
    "yuki": "ja-JP-NanamiNeural",
    "kenji": "ja-JP-KeitaNeural",
}

DEFAULT_VOICE = {
    "en": "en-US-AvaNeural",
    "ja": "ja-JP-NanamiNeural",
}


def resolve_voice(language: str, voice: str | None = None) -> str:
    if voice:
        v = voice.strip()
        if v.lower() in VOICE_ALIASES:
            return VOICE_ALIASES[v.lower()]
        if "Neural" in v:
            return v
    return DEFAULT_VOICE.get(language, DEFAULT_VOICE["en"])


def normalize_rate(rate: str | None) -> str:
    if not rate:
        return "+0%"
    raw = rate.strip().lower()
    if raw == "slow":
        return "-12%"
    if raw == "fast":
        return "+12%"
    if raw == "natural":
        return "+0%"
    m = re.match(r"^([+-]?\d{1,2})%?$", raw)
    if not m:
        return "+0%"
    val = max(-15, min(15, int(m.group(1))))
    return f"{val:+d}%"


def cache_path(text: str, voice: str, rate: str) -> Path:
    digest = hashlib.md5(f"{voice}|{rate}|{text}".encode("utf-8")).hexdigest()
    return TTS_CACHE_DIR / f"{digest}.mp3"


async def synthesize_mp3(
    text: str,
    language: str = "en",
    voice: str | None = None,
    rate: str | None = None,
) -> Path:
    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("TTS text cannot be empty")
    if len(cleaned) > 2000:
        raise ValueError("TTS text exceeds 2000 characters limit")

    resolved_voice = resolve_voice(language, voice)
    resolved_rate = normalize_rate(rate)
    out_file = cache_path(cleaned, resolved_voice, resolved_rate)

    if out_file.exists() and out_file.stat().st_size > 256:
        return out_file

    # Unique UUID temp file prevents race when two identical requests synthesize concurrently
    tmp_file = out_file.parent / f"{out_file.name}.{uuid.uuid4().hex}.tmp"
    try:
        comm = edge_tts.Communicate(text=cleaned, voice=resolved_voice, rate=resolved_rate)
        await comm.save(str(tmp_file))
        if tmp_file.exists() and tmp_file.stat().st_size > 256:
            tmp_file.replace(out_file)
            return out_file
        raise RuntimeError("Generated TTS audio was empty")
    except Exception:
        if tmp_file.exists():
            tmp_file.unlink(missing_ok=True)
        raise
