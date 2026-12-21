"""Gemini multimodal speech evaluation & conversation engine with honest local fallback."""
from __future__ import annotations

import base64
import json
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx

from .db import get_gemini_api_key, next_speech_number

logger = logging.getLogger(__name__)

EVAL_MODEL = "gemini-3.5-flash-lite"
FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"]
GEMINI_URL_TMPL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

JA_FILLERS = ["えーと", "えっと", "ええと", "あのー", "あの", "そのー", "なんか", "まあ"]

POSITIVE_EN = {
    "great", "love", "enjoy", "excited", "proud", "happy", "amazing", "wonderful", "helpful",
    "confident", "inspiring", "grateful", "calm", "fun", "good", "best", "better", "success",
    "cozy", "fresh", "favorite", "interesting", "peaceful", "friendly", "bright", "smooth", "clear",
}
NEGATIVE_EN = {
    "hard", "difficult", "stress", "stressed", "worried", "problem", "bad", "delay", "delayed",
    "miss", "missed", "tired", "nervous", "fail", "afraid", "confused", "rush", "rushed",
    "busy", "expensive", "crowded", "noisy", "awkward", "frustrated", "stuck", "boring",
}
POSITIVE_JA = ["好き", "楽しい", "嬉しい", "素晴らしい", "良い", "美味しい", "絶品", "最高", "安心", "大切", "便利", "充実", "やりがい", "感動", "きれい", "親切"]
NEGATIVE_JA = ["大変", "難しい", "不安", "疲れ", "遅れ", "心配", "問題", "不便", "忙しい", "苦手", "困る", "ストレス", "高い", "うるさい"]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clamp(val: Any, lo: int = 0, hi: int = 100, default: int = 65) -> int:
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except Exception:
        return default


def _calibrate_levels(overall: int) -> tuple[str, float, str]:
    """Strictly calibrate (overall_label, band_score, cefr_level) from overall_score so gauges never contradict."""
    if overall >= 90:
        band = 9.0 if overall >= 96 else 8.5
        return "Excellent", band, "C2"
    if overall >= 80:
        band = 8.0 if overall >= 85 else 7.5
        return "Strong", band, "C1"
    if overall >= 65:
        band = 7.0 if overall >= 75 else (6.5 if overall >= 70 else 6.0)
        return "Good", band, "B2"
    if overall >= 45:
        band = 5.5 if overall >= 55 else 5.0
        return "Needs Work", band, "B1"
    band = 4.5 if overall >= 35 else (4.0 if overall >= 20 else 3.5)
    return "Needs Work", band, "A2"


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


def _extract_json(text: str) -> dict[str, Any]:
    raw = text.strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise


def _same_language(target_lang: str, native_language: str) -> bool:
    nat_low = (native_language or "").strip().lower()
    if target_lang == "en" and nat_low in ("english", "en"):
        return True
    if target_lang == "ja" and nat_low in ("japanese", "日本語", "ja"):
        return True
    return False


def _explanation_lang(native_language: str, target_lang: str) -> str:
    nat = (native_language or "").strip()
    if not nat or nat.lower() in ("english", "en"):
        return "clear, encouraging English"
    if "indonesia" in nat.lower():
        return "Bahasa Indonesia yang ramah, jelas, dan mudah dipahami"
    if target_lang == "ja":
        return f"clear, encouraging {nat}"
    return f"clear, encouraging {nat}"


def _translation_instruction(target_lang: str, native_language: str) -> str:
    nat = (native_language or "").strip()
    if not nat or _same_language(target_lang, nat):
        return "empty string (same as target language)"
    return f"concise natural translation in {nat}"


async def _call_gemini_json(
    prompt: str,
    audio_bytes: bytes | None = None,
    audio_mime: str = "audio/webm",
    temperature: float = 0.35,
    timeout: float = 22.0,
) -> dict[str, Any] | None:
    api_key = get_gemini_api_key()
    if not api_key:
        logger.warning("Gemini API key missing; using local fallback.")
        return None

    parts: list[dict[str, Any]] = []
    if audio_bytes and len(audio_bytes) > 64:
        clean_mime = audio_mime.split(";")[0].strip().lower() or "audio/webm"
        if clean_mime == "audio/mpeg":
            clean_mime = "audio/mp3"
        parts.append(
            {
                "inlineData": {
                    "mimeType": clean_mime,
                    "data": base64.b64encode(audio_bytes).decode("ascii"),
                }
            }
        )
    parts.append({"text": prompt})

    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": temperature,
        },
    }

    async with httpx.AsyncClient(timeout=timeout) as client:
        for model in FALLBACK_MODELS:
            try:
                resp = await client.post(
                    GEMINI_URL_TMPL.format(model=model),
                    params={"key": api_key},
                    json=payload,
                )
                if resp.status_code != 200:
                    logger.warning("Gemini model %s returned HTTP %s", model, resp.status_code)
                    continue
                data = resp.json()
                candidates = data.get("candidates") or []
                if not candidates:
                    logger.warning("Gemini model %s returned empty candidates", model)
                    continue
                content_parts = candidates[0].get("content", {}).get("parts") or []
                text = ""
                for part in reversed(content_parts):
                    if not part.get("thought") and isinstance(part.get("text"), str) and part["text"].strip():
                        text = part["text"]
                        break
                if text:
                    return _extract_json(text)
            except Exception as exc:
                logger.warning("Gemini model %s failed: %s", model, type(exc).__name__)
                continue
    return None


# ---------------------------------------------------------------------------
# Deterministic linguistic helpers
# ---------------------------------------------------------------------------

def _detect_fillers(text: str, language: str) -> list[str]:
    """Detect real spoken fillers while avoiding grammatical false positives like 'would like' or 'like to'."""
    found: list[str] = []
    if language == "ja":
        for f in JA_FILLERS:
            count = text.count(f)
            found.extend([f] * count)
        return found

    low = text.lower()
    # Unambiguous vocal/discourse fillers
    for f in ("um", "uh", "er", "you know", "basically", "literally", "kind of", "sort of", "so yeah", "i mean"):
        hits = re.findall(rf"\b{re.escape(f)}\b", low)
        found.extend([f] * len(hits))

    # Smart 'like': exclude 'would/feel/looks/sounds/seems/really/also/I/we/they/you/don't like' and 'like to/a/the/this/that/it/me/him/her'
    for m in re.finditer(r"\blike\b", low):
        before = low[max(0, m.start() - 18) : m.start()].rstrip()
        after = low[m.end() : min(len(low), m.end() + 18)].lstrip()
        prev_word = re.findall(r"[a-z']+$", before)
        next_word = re.findall(r"^[a-z']+", after)
        pw = prev_word[0] if prev_word else ""
        nw = next_word[0] if next_word else ""
        if pw in ("would", "should", "could", "feel", "felt", "look", "looks", "looked", "sound", "sounds", "seem", "seems", "really", "also", "i", "we", "they", "you", "don't", "didn't", "not", "to"):
            continue
        if nw in ("to", "a", "an", "the", "this", "that", "these", "those", "it", "me", "you", "him", "her", "us", "them", "my", "your", "his", "our", "their"):
            continue
        found.append("like")

    # Only flag 'actually' when repeated >=2 times or used as a leading sentence hedge
    actually_hits = re.findall(r"\bactually\b", low)
    if len(actually_hits) >= 2:
        found.extend(["actually"] * len(actually_hits))
    elif re.match(r"^\s*actually[, ]", low):
        found.append("actually")

    return found


def _count_units(text: str, language: str) -> tuple[int, int]:
    if language == "ja":
        chars = re.sub(r"[\s。、！？「」『』.,!?]", "", text)
        bigrams = [chars[i : i + 2] for i in range(max(0, len(chars) - 1))] or list(chars)
        return len(chars), max(1, len(set(bigrams))) if chars else 0
    words = re.findall(r"[A-Za-z']+", text.lower())
    return len(words), len(set(words))


def _phrase_in_transcript(phrase: str, transcript: str, language: str) -> bool:
    p = (phrase or "").strip()
    if not p:
        return False
    if language == "ja":
        return p in transcript
    return bool(re.search(rf"\b{re.escape(p)}\b", transcript, re.IGNORECASE)) or p.lower() in transcript.lower()


def _build_emotion_timeline(text: str, duration_sec: int, language: str) -> dict[str, Any]:
    """Build 12 segments spanning the ACTUAL duration (0..max(6, duration_sec)), never fake 60s padding."""
    sent_words: list[dict[str, Any]] = []
    pos_hits = 0
    neg_hits = 0

    if language == "ja":
        for w in POSITIVE_JA:
            c = text.count(w)
            if c > 0:
                pos_hits += c
                sent_words.append({"word": w, "sentiment": "positive", "count": c})
        for w in NEGATIVE_JA:
            c = text.count(w)
            if c > 0:
                neg_hits += c
                sent_words.append({"word": w, "sentiment": "negative", "count": c})
    else:
        tokens = re.findall(r"[A-Za-z']+", text.lower())
        counts: dict[str, int] = {}
        for t in tokens:
            counts[t] = counts.get(t, 0) + 1
        for w, c in counts.items():
            if w in POSITIVE_EN:
                pos_hits += c
                sent_words.append({"word": w, "sentiment": "positive", "count": c})
            elif w in NEGATIVE_EN:
                neg_hits += c
                sent_words.append({"word": w, "sentiment": "negative", "count": c})

    primary = "Enthusiastic" if pos_hits >= 2 and pos_hits > neg_hits else (
        "Warm & Positive" if pos_hits > neg_hits else (
            "Reflective" if neg_hits > pos_hits else "Calm & Neutral"
        )
    )

    seg_count = 12
    total_span = max(6, duration_sec)
    step = total_span / seg_count
    timeline = []
    text_len = len(text)
    for i in range(seg_count):
        start_s = int(round(i * step))
        end_s = int(round((i + 1) * step))
        if end_s <= start_s:
            end_s = start_s + 1
        if text_len == 0:
            senti = "neutral"
        else:
            c_start = int((i / seg_count) * text_len)
            c_end = max(c_start + 1, int(((i + 1) / seg_count) * text_len))
            chunk = text[c_start:c_end]
            if language == "ja":
                p = sum(chunk.count(w) for w in POSITIVE_JA)
                n = sum(chunk.count(w) for w in NEGATIVE_JA)
            else:
                toks = set(re.findall(r"[A-Za-z']+", chunk.lower()))
                p = len(toks & POSITIVE_EN)
                n = len(toks & NEGATIVE_EN)
            if p > n:
                senti = "positive"
            elif n > p:
                senti = "negative"
            else:
                senti = "neutral"
        timeline.append({"start_sec": start_s, "end_sec": end_s, "sentiment": senti})

    return {
        "primary_emotion": primary,
        "timeline": timeline,
        "sentimental_words": sent_words[:8],
    }


def _detect_local_grammar_issues(transcript: str, language: str, native_language: str = "English") -> list[dict[str, Any]]:
    is_id = "indonesia" in (native_language or "").lower()
    issues: list[dict[str, Any]] = []
    if language == "en":
        rules = [
            (
                r"\bi\s+am\s+(work|live|study|like|want|have|go)\b",
                "I {0}",
                "Hindari menggabungkan 'am' dengan kata kerja dasar — gunakan present simple ('I {0}')." if is_id else "Avoid combining 'am' with a base verb — use present simple ('I {0}').",
                "am {0}",
            ),
            (
                r"\bsince\s+(\d+|one|two|three|four|five|many|a\s+few)\s+(year|years|month|months|week|weeks|day|days)\b",
                "for {0} {1}",
                "Gunakan 'for' untuk durasi waktu; 'since' hanya untuk titik awal waktu." if is_id else "Use 'for' with a duration of time; use 'since' only with a starting point.",
                "since {0} {1}",
            ),
            (
                r"\bdon't\s+has\b",
                "doesn't have",
                "Gunakan kata kerja dasar 'have' setelah 'doesn't'/'don't'." if is_id else "Use base verb 'have' after 'doesn't'/'don't'.",
                "don't has",
            ),
            (
                r"\bmore\s+better\b",
                "much better",
                "Hindari bentuk perbandingan ganda — cukup pakai 'much better'." if is_id else "Avoid double comparatives — use 'much better'.",
                "more better",
            ),
            (
                r"\bvery\s+much\s+good\b",
                "really good",
                "Gunakan 'really good' atau 'very good' daripada 'very much good'." if is_id else "Use 'really good' or 'very good' instead of 'very much good'.",
                "very much good",
            ),
            (
                r"\b(he|she)\s+don't\b",
                "{0} doesn't",
                "Gunakan 'doesn't' untuk subjek tunggal orang ketiga (he/she)." if is_id else "Use 'doesn't' with third-person singular subjects.",
                "{0} don't",
            ),
        ]
        for pattern, corr_tmpl, exp_tmpl, wrong_tmpl in rules:
            m = re.search(pattern, transcript, re.IGNORECASE)
            if m:
                groups = m.groups()
                orig = m.group(0)
                corr = corr_tmpl.format(*groups)
                issues.append({
                    "original": orig,
                    "corrected": corr,
                    "explanation": exp_tmpl.format(*groups),
                    "highlight_wrong": [wrong_tmpl.format(*groups)],
                    "highlight_right": [corr],
                })
    else:
        if "猫を好き" in transcript:
            issues.append({
                "original": "猫を好き",
                "corrected": "猫が好き",
                "explanation": "Gunakan partikel 「が」 (bukan 「を」) bersama 「好き」." if is_id else "Use particle 「が」 (not 「を」) with 「好き」.",
                "highlight_wrong": ["を"],
                "highlight_right": ["が"],
            })
        if "カフェに勉強" in transcript:
            issues.append({
                "original": "カフェに勉強",
                "corrected": "カフェで勉強",
                "explanation": "Gunakan partikel 「で」 untuk tempat berlangsungnya aktivitas." if is_id else "Use particle 「で」 for locations where an action takes place.",
                "highlight_wrong": ["に"],
                "highlight_right": ["で"],
            })
    return issues[:5]


def _normalize_report(
    raw: dict[str, Any],
    *,
    session_id: str,
    speech_number: int,
    session_type: str,
    language: str,
    prompt: str,
    duration_sec: int,
    audio_url: str | None,
    fallback_transcript: str,
    input_mode: str,
    engine: str,
    native_language: str = "English",
    skipped_count: int = 0,
    total_questions: int = 0,
) -> dict[str, Any]:
    transcript = str(raw.get("transcript") or fallback_transcript or "").strip()
    is_text_only = input_mode == "text"
    is_id = "indonesia" in (native_language or "").lower()

    sc_raw = raw.get("scores") or {}
    scores = {
        "vocabulary": _clamp(sc_raw.get("vocabulary"), default=68),
        "pronunciation": 0 if is_text_only else _clamp(sc_raw.get("pronunciation"), default=68),
        "fluency": 0 if is_text_only else _clamp(sc_raw.get("fluency"), default=66),
        "grammar": _clamp(sc_raw.get("grammar"), default=68),
        "content": _clamp(sc_raw.get("content"), default=70),
        "emotion": _clamp(sc_raw.get("emotion"), default=72),
    }

    # Penalize skipped mock test questions proportionally on content score
    if skipped_count > 0 and total_questions > 0:
        answered_ratio = max(0.25, (total_questions - skipped_count) / total_questions)
        scores["content"] = max(20, int(round(scores["content"] * answered_ratio)))

    if is_text_only:
        avg_score = round((scores["vocabulary"] + scores["grammar"] + scores["content"] + scores["emotion"]) / 4)
        overall = _clamp(avg_score, default=avg_score)
    else:
        avg_score = round(sum(scores.values()) / 6)
        overall = _clamp(raw.get("overall_score", avg_score), default=avg_score)
        # Keep overall strictly honest relative to 6-axis average (within +/- 5 pts)
        if abs(overall - avg_score) > 6:
            overall = avg_score

    # Strictly calibrate label, band, CEFR & JLPT from overall_score so report never contradicts itself
    label, band, cefr = _calibrate_levels(overall)
    jlpt = _band_to_jlpt(band) if language == "ja" else None

    fl = raw.get("fluency_details") or {}
    tok_count, uniq_count = _count_units(transcript, language)
    est_rate = 0 if is_text_only else round((tok_count / max(1, duration_sec)) * 60)
    det_fillers = _detect_fillers(transcript, language)
    merged_fillers = det_fillers[:15]

    pr = raw.get("pronunciation_details") or {}
    if is_text_only:
        clean_flagged: list[dict[str, Any]] = []
        pron_tip = (
            "マイクで録音すると、発音・アクセントの評価が利用できます。"
            if language == "ja"
            else (
                "Rekam dengan mikrofon untuk membuka evaluasi pelafalan dan intonasi."
                if is_id
                else "Record with microphone to unlock audio pronunciation analysis."
            )
        )
        pron_summary = (
            "テキスト入力のため音声発音スコアは測定していません。"
            if language == "ja"
            else (
                "Dikirim sebagai teks — rekam suara untuk mengukur pelafalan & ritme."
                if is_id
                else "Submitted as text — record your voice to measure pronunciation and stress."
            )
        )
    else:
        flagged = pr.get("flagged_words") if isinstance(pr.get("flagged_words"), list) else []
        clean_flagged = []
        for item in flagged[:6]:
            if isinstance(item, dict) and item.get("word"):
                tip_txt = str(item.get("tip", "Slow down slightly and emphasize the stressed syllable."))
                # Guard against grammar tips sneaking into pronunciation drill
                if any(g in tip_txt.lower() for g in ("tense", "verb usage", "particle ", "plural", "conjugat", "preposition")):
                    tip_txt = (
                        f"長母音と拍の長さを意識して「{item['word']}」をはっきり発音しましょう。"
                        if language == "ja"
                        else f"Break '{item['word']}' into clear syllables and stress the vowel cleanly."
                    )
                clean_flagged.append(
                    {
                        "word": str(item.get("word", "")),
                        "phonetic": str(item.get("phonetic", "")),
                        "score": _clamp(item.get("score"), default=62),
                        "tip": tip_txt,
                        "sentence": str(item.get("sentence") or transcript[:120]),
                    }
                )
        pron_tip = str(
            pr.get("band_boost_tip")
            or (
                "長母音と拍のタイミングを意識すると、さらに自然に聞こえます。"
                if language == "ja"
                else "Practice the highlighted words below to sharpen clarity and stress."
            )
        )
        pron_summary = str(pr.get("summary") or "Clear overall intelligibility with a few sounds worth sharpening.")

    gr = raw.get("grammar_details") or {}
    issues_raw = gr.get("issues") if isinstance(gr.get("issues"), list) else []
    clean_issues = []
    for item in issues_raw[:6]:
        if isinstance(item, dict) and item.get("original") and item.get("corrected"):
            clean_issues.append(
                {
                    "original": str(item["original"]),
                    "corrected": str(item["corrected"]),
                    "explanation": str(item.get("explanation", "More natural phrasing.")),
                    "highlight_wrong": [str(x) for x in (item.get("highlight_wrong") or []) if x],
                    "highlight_right": [str(x) for x in (item.get("highlight_right") or []) if x],
                }
            )
    if not clean_issues:
        clean_issues = _detect_local_grammar_issues(transcript, language, native_language)

    vo = raw.get("vocabulary_details") or {}
    upgrades_raw = vo.get("upgrades") if isinstance(vo.get("upgrades"), list) else []
    clean_upgrades = []
    for item in upgrades_raw[:8]:
        if isinstance(item, dict) and item.get("upgraded"):
            orig_phrase = str(item.get("original", "")).strip()
            upgraded_word = str(item.get("upgraded", "")).strip()
            # Guard against Sonkeigo mistake for speaker's own actions in JA
            if language == "ja" and upgraded_word in ("召し上がる", "召し上がりました") and ("私は" in transcript or "昨日" in transcript):
                continue
            if orig_phrase and _phrase_in_transcript(orig_phrase, transcript, language):
                clean_upgrades.append(
                    {
                        "original": orig_phrase,
                        "upgraded": upgraded_word,
                        "phonetic": str(item.get("phonetic", "")) or None,
                        "meaning": str(item.get("meaning", "")),
                        "example": str(item.get("example", "")),
                    }
                )
            if len(clean_upgrades) >= 5:
                break

    ct = raw.get("content_details") or {}
    em = raw.get("emotion_details") or {}
    # Always derive timeline across ACTUAL duration_sec (never fake 60s padding for short audio)
    derived_em = _build_emotion_timeline(transcript, duration_sec, language)
    clean_timeline = derived_em["timeline"]

    sent_raw = em.get("sentimental_words") if isinstance(em.get("sentimental_words"), list) and em.get("sentimental_words") else derived_em["sentimental_words"]
    clean_sent = []
    for sw in sent_raw[:8]:
        if isinstance(sw, dict) and sw.get("word"):
            senti = sw.get("sentiment", "neutral")
            if senti not in ("positive", "neutral", "negative"):
                senti = "neutral"
            clean_sent.append({"word": str(sw["word"]), "sentiment": senti, "count": max(1, int(sw.get("count", 1)))})

    # Reconcile nervous primary emotion vs high emotion score
    primary_em = str(em.get("primary_emotion") or derived_em["primary_emotion"])
    if primary_em.lower() in ("nervous", "anxious", "tense") and scores["emotion"] > 74:
        scores["emotion"] = 64

    xp_base = {"magic60": 55, "roleplay": 65, "call": 75, "mocktest": 110}.get(session_type, 50)
    xp_earned = xp_base + (20 if overall >= 80 else 10 if overall >= 65 else 0)

    if is_text_only:
        fluency_summary = (
            f"テキスト入力のため話速は未計測です。フィラー表現は {len(merged_fillers)} 個見つかりました。"
            if language == "ja"
            else (
                f"Mode teks — terdeteksi {len(merged_fillers)} filler. Rekam suara untuk mengukur kecepatan bicara (WPM)."
                if is_id
                else f"Text submission — {len(merged_fillers)} filler word(s) spotted. Record with your mic for real speaking pace (WPM)."
            )
        )
    else:
        fluency_summary = str(fl.get("summary") or "Keep a steady rhythm and pause briefly instead of using fillers.")

    relevance_txt = str(ct.get("relevance") or "Relevant to the prompt.")
    if skipped_count > 0:
        skip_note = (
            f"（{total_questions}問中{skipped_count}問が未回答のため内容スコアを調整しました）"
            if language == "ja"
            else f" ({skipped_count} of {total_questions} questions were skipped, so Content score was adjusted.)"
        )
        relevance_txt = relevance_txt + skip_note

    return {
        "session_id": session_id,
        "speech_number": speech_number,
        "session_type": session_type,
        "language": language,
        "input_mode": input_mode,
        "engine": engine,
        "prompt": prompt,
        "created_at": _now_iso(),
        "duration_sec": max(1, duration_sec),
        "audio_url": audio_url,
        "transcript": transcript,
        "overall_score": overall,
        "overall_label": label,
        "band_score": band,
        "jlpt_level": jlpt,
        "cefr_level": cefr,
        "scores": scores,
        "fluency_details": {
            "wpm": 0 if is_text_only else _clamp(fl.get("wpm", est_rate), 0, 500, est_rate),
            "ideal_wpm_range": str(fl.get("ideal_wpm_range") or ("280–360 CPM" if language == "ja" else "120–155 WPM")),
            "filler_count": len(merged_fillers),
            "filler_words": merged_fillers,
            "awkward_pauses": 0 if is_text_only else _clamp(fl.get("awkward_pauses", 1), 0, 50, 1),
            "summary": fluency_summary,
        },
        "pronunciation_details": {
            "band_boost_tip": pron_tip,
            "flagged_words": clean_flagged,
            "summary": pron_summary,
        },
        "grammar_details": {
            "issues": clean_issues,
            "summary": str(gr.get("summary") or ("Review the suggested phrasing tweak below." if clean_issues else "Solid sentence structure overall.")),
        },
        "vocabulary_details": {
            "unique_words": _clamp(vo.get("unique_words", uniq_count), 0, 2000, uniq_count),
            "upgrades": clean_upgrades,
            "summary": str(vo.get("summary") or "Add a couple of precise expressions to elevate your range."),
        },
        "content_details": {
            "relevance": relevance_txt,
            "model_answer": str(ct.get("model_answer") or ""),
            "model_answer_translation": str(ct.get("model_answer_translation") or "") or None,
            "tips": [str(t) for t in (ct.get("tips") or [])[:4]] or ["Open with a clear main idea and support it with one vivid example."],
        },
        "emotion_details": {
            "primary_emotion": primary_em,
            "timeline": clean_timeline,
            "sentimental_words": clean_sent,
        },
        "xp_earned": xp_earned,
    }


def _fallback_speech_report(
    *,
    transcript: str,
    prompt: str,
    language: str,
    duration_sec: int,
    input_mode: str,
    native_language: str = "English",
) -> dict[str, Any]:
    tok_count, uniq_count = _count_units(transcript, language)
    fillers = _detect_fillers(transcript, language)
    is_text = input_mode == "text"
    rate = 0 if is_text else round((tok_count / max(1, duration_sec)) * 60)
    if tok_count == 0:
        base = 35
    elif language == "ja":
        base = min(82, 48 + min(28, tok_count // 4) - len(fillers) * 2)
    else:
        base = min(82, 48 + min(28, tok_count // 3) - len(fillers) * 2)
    base = max(40, base)
    issues = _detect_local_grammar_issues(transcript, language, native_language)

    upgrades: list[dict[str, Any]] = []
    candidates = (
        [
            ("とても美味しい", "絶品", "ぜっぴん", "Luar biasa lezat", "この店のスープは絶品です。"),
            ("とても良い", "素晴らしい", "すばらしい", "Sangat bagus / mengesankan", "素晴らしいアイデアですね！"),
            ("気をつける", "工夫する", "くふうする", "Mencari cara kreatif", "毎日話す時間を工夫しています。"),
        ]
        if language == "ja"
        else [
            ("very good", "remarkable", "/rɪˈmɑːr.kə.bəl/", "Worthy of attention; impressive", "The team made remarkable progress."),
            ("good", "compelling", "/kəmˈpel.ɪŋ/", "Evoking strong interest", "She made a compelling point in class."),
            ("important", "crucial", "/ˈkruː.ʃəl/", "Decisively important", "Clear pacing is crucial during spoken exams."),
            ("interesting", "captivating", "/ˈkæp.tɪ.veɪ.tɪŋ/", "Deeply engaging", "It was a captivating story."),
        ]
    )
    for orig, up, ph, mean, ex in candidates:
        if _phrase_in_transcript(orig, transcript, language):
            upgrades.append({"original": orig, "upgraded": up, "phonetic": ph, "meaning": mean, "example": ex})
        if len(upgrades) >= 3:
            break

    topic_short = (prompt.splitlines()[0] if prompt else "this topic")[:80]
    model_ans = (
        f"「{topic_short}」について、まず結論から言うと、具体的な経験と理由をセットで伝えることが大切だと思います。私自身も日々の練習で構成を意識することで、以前より自然に話せるようになりました。"
        if language == "ja"
        else f"To answer \"{topic_short}\" clearly, I'd start with a direct stance and immediately back it up with a concrete personal example. Taking a calm pace and wrapping up with a short takeaway makes any response sound much more polished."
    )
    return {
        "transcript": transcript,
        "overall_score": base,
        "scores": {
            "vocabulary": max(42, min(88, base + (3 if uniq_count >= 16 else -2))),
            "pronunciation": 0 if is_text else max(42, base - 1),
            "fluency": 0 if is_text else max(40, min(88, base + (3 if len(fillers) <= 1 else -4))),
            "grammar": max(40, base - len(issues) * 4),
            "content": max(42, base + 2),
            "emotion": max(45, base + 3),
        },
        "fluency_details": {
            "wpm": rate,
            "ideal_wpm_range": "280–360 CPM" if language == "ja" else "120–155 WPM",
            "filler_count": len(fillers),
            "filler_words": fillers,
            "awkward_pauses": 0 if is_text else max(0, len(fillers) // 2),
            "summary": (
                f"Local heuristic analysis: {len(fillers)} filler(s) detected."
                if is_text
                else f"Local heuristic analysis: ~{rate} {'CPM' if language == 'ja' else 'WPM'} with {len(fillers)} filler(s)."
            ),
        },
        "pronunciation_details": {
            "band_boost_tip": "Record with microphone to unlock audio pronunciation analysis." if is_text else "Speak steadily and emphasize stressed syllables.",
            "flagged_words": [],
            "summary": "Offline local analysis — microphone audio required for phoneme scoring.",
        },
        "grammar_details": {
            "issues": issues,
            "summary": "Review the quick fix below." if issues else "No major rule mismatches caught locally.",
        },
        "vocabulary_details": {
            "unique_words": uniq_count,
            "upgrades": upgrades,
            "summary": f"Detected {uniq_count} distinct tokens in your response.",
        },
        "content_details": {
            "relevance": f"Responded to: {topic_short}",
            "model_answer": model_ans,
            "model_answer_translation": None,
            "tips": ["Lead with a direct stance.", "Add one concrete personal example.", "Wrap up with a short takeaway."],
        },
        "emotion_details": _build_emotion_timeline(transcript, duration_sec, language),
    }


# ---------------------------------------------------------------------------
# Public async AI functions
# ---------------------------------------------------------------------------

async def evaluate_speech(
    *,
    audio_bytes: bytes | None,
    audio_mime: str,
    prompt: str,
    language: str,
    duration_sec: int,
    transcript_hint: str = "",
    session_type: str = "magic60",
    audio_url: str | None = None,
    native_language: str = "English",
    display_prompt: str | None = None,
    skipped_count: int = 0,
    total_questions: int = 0,
) -> dict[str, Any]:
    lang = "ja" if language == "ja" else "en"
    has_audio = bool(audio_bytes and len(audio_bytes) > 64)
    input_mode = "audio" if has_audio else "text"
    session_id = str(uuid.uuid4())
    speech_number = next_speech_number()
    exp_lang = _explanation_lang(native_language, lang)
    trans_desc = _translation_instruction(lang, native_language)

    scale_desc = (
        "Japanese JLPT speaking estimate ('N5'|'N4'|'N3'|'N2'|'N1'), fluency rate in CPM (ideal '280–360 CPM'), Japanese pitch/mora articulation tips with hiragana."
        if lang == "ja"
        else "English IELTS Band score (3.0-9.0), CEFR ('A2'|'B1'|'B2'|'C1'|'C2'), fluency rate in WPM (ideal '120–155 WPM'), IPA phonetics for flagged mispronounced words."
    )

    mode_note = (
        "CRITICAL: NO audio recording exists (text only). Set scores.pronunciation=0, scores.fluency=0, pronunciation_details.flagged_words=[], fluency_details.wpm=0."
        if input_mode == "text"
        else "Transcribe the audio accurately FIRST and evaluate real spoken pronunciation, pacing (WPM/CPM), pauses, and fillers directly from the audio."
    )

    ai_prompt = f"""You are an expert, warm, honest {('Japanese JLPT & Business' if lang == 'ja' else 'English IELTS')} speaking coach.
Write ALL explanations, summaries, coaching tips, and meanings in: {exp_lang}.
Write model_answer_translation as: {trans_desc}.
Prompt / context: "{prompt}"
Duration: {duration_sec} seconds.
{mode_note}
Optional transcript hint: "{transcript_hint[:8000]}"

Scoring rubric: {scale_desc}
STRICT PEDAGOGICAL RULES:
- For pronunciation_details.flagged_words[].tip: ONLY give articulation/phonetic/vowel/consonant/word-stress/pitch-accent advice. NEVER write grammar rules inside pronunciation tips!
- For vocabulary_details.upgrades: ONLY include upgrades whose "original" phrase appears VERBATIM in the user's transcript.
- For Japanese Keigo: NEVER suggest Sonkeigo (召し上がる, いらっしゃる) for the speaker's own actions! Use いただきました/食べました/まいります for humble/self actions.
- For content_details.model_answer: write a direct, natural, Band 8.5 / Native N2+ answer addressing the exact prompt!
- Do NOT include grammatical "would like", "feel like", "looks like", or "like to" as filler words.

Return ONLY valid JSON matching this schema:
{{
  "transcript": "exact transcript of what the user said/wrote",
  "overall_score": 0-100 integer,
  "scores": {{"vocabulary":0-100,"pronunciation":0-100,"fluency":0-100,"grammar":0-100,"content":0-100,"emotion":0-100}},
  "fluency_details": {{"wpm":number,"ideal_wpm_range":"string","filler_count":number,"filler_words":["..."],"awkward_pauses":number,"summary":"..."}},
  "pronunciation_details": {{"band_boost_tip":"...","flagged_words":[{{"word":"...","phonetic":"...","score":0-100,"tip":"strictly phonetic/stress tip","sentence":"..."}}],"summary":"..."}},
  "grammar_details": {{"issues":[{{"original":"...","corrected":"...","explanation":"in {exp_lang}","highlight_wrong":["..."],"highlight_right":["..."]}}],"summary":"..."}},
  "vocabulary_details": {{"unique_words":number,"upgrades":[{{"original":"...","upgraded":"...","phonetic":"...","meaning":"in {exp_lang}","example":"..."}}],"summary":"..."}},
  "content_details": {{"relevance":"...","model_answer":"direct Band 8.5 / Native answer","model_answer_translation":"{trans_desc}","tips":["..."]}},
  "emotion_details": {{"primary_emotion":"...","sentimental_words":[{{"word":"...","sentiment":"positive"|"neutral"|"negative","count":1}}]}}
}}"""

    raw = await _call_gemini_json(ai_prompt, audio_bytes=audio_bytes if has_audio else None, audio_mime=audio_mime, timeout=22.0)
    engine = "gemini" if raw else "local"

    if not raw:
        logger.warning("Falling back to local speech evaluator for session_type=%s lang=%s", session_type, lang)
        raw = _fallback_speech_report(
            transcript=transcript_hint.strip(),
            prompt=display_prompt or prompt,
            language=lang,
            duration_sec=duration_sec,
            input_mode=input_mode,
            native_language=native_language,
        )

    return _normalize_report(
        raw,
        session_id=session_id,
        speech_number=speech_number,
        session_type=session_type,
        language=lang,
        prompt=display_prompt or prompt,
        duration_sec=duration_sec,
        audio_url=audio_url,
        fallback_transcript=transcript_hint.strip(),
        input_mode=input_mode,
        engine=engine,
        native_language=native_language,
        skipped_count=skipped_count,
        total_questions=total_questions,
    )


async def check_pronunciation(
    *,
    audio_bytes: bytes | None,
    audio_mime: str,
    target_word: str,
    target_sentence: str,
    language: str,
    transcript_hint: str = "",
    native_language: str = "English",
) -> dict[str, Any]:
    lang = "ja" if language == "ja" else "en"
    exp_lang = _explanation_lang(native_language, lang)
    prompt = f"""You are a precise {('Japanese pitch/mora' if lang == 'ja' else 'English phonetics')} pronunciation coach.
Target word/phrase: "{target_word}"
Target sentence: "{target_sentence}"
Optional transcript hint: "{transcript_hint}"
Write feedback and phoneme_tip in {exp_lang}.
STRICTLY evaluate articulation, stress, vowels, consonants, and pitch accent — NEVER give grammar tips!
Return ONLY valid JSON:
{{
  "score": 0-100 integer,
  "heard_text": "what you actually heard",
  "status": "great" | "good" | "needs_practice",
  "feedback": "1-2 warm encouraging actionable sentences",
  "phoneme_tip": "specific tongue/vowel/stress/pitch tip"
}}"""
    raw = await _call_gemini_json(prompt, audio_bytes=audio_bytes, audio_mime=audio_mime, timeout=20.0)
    if raw:
        score = _clamp(raw.get("score"), default=75)
        status = raw.get("status")
        if status not in ("great", "good", "needs_practice"):
            status = "great" if score >= 82 else ("good" if score >= 62 else "needs_practice")
        return {
            "score": score,
            "heard_text": str(raw.get("heard_text") or transcript_hint or target_word),
            "status": status,
            "feedback": str(raw.get("feedback") or "Nice attempt! Keep your rhythm steady."),
            "phoneme_tip": str(raw.get("phoneme_tip") or "Emphasize the main syllable or mora length."),
        }

    logger.warning("Falling back to local pronunciation check for word=%s", target_word)
    heard = transcript_hint.strip() or target_word
    t_low = target_word.lower().strip()
    h_low = heard.lower().strip()
    if t_low and t_low in h_low:
        score, status = 84, "great"
        fb = f"Great clarity on \"{target_word}\"!"
    elif transcript_hint.strip():
        overlap = len(set(t_low) & set(h_low)) / max(1, len(set(t_low)))
        score = int(48 + overlap * 35)
        status = "good" if score >= 68 else "needs_practice"
        fb = f"Close attempt! I heard \"{heard}\". Slow down slightly on \"{target_word}\"."
    else:
        score, status = 65, "good"
        fb = "Audio captured locally — reconnect Gemini for live phoneme scoring."
    return {
        "score": score,
        "heard_text": heard,
        "status": status,
        "feedback": fb,
        "phoneme_tip": (
            f"Count every mora evenly for 「{target_word}」 and hold long vowels clearly."
            if lang == "ja"
            else f"Break \"{target_word}\" slowly into syllables and release the final consonant cleanly."
        ),
    }


def _contextual_fallback_reply(user_text: str, language: str) -> tuple[str, str, str]:
    low = user_text.lower()
    if language == "ja":
        if any(k in user_text for k in ("仕事", "会社", "働", "エンジニア", "デザイン")):
            return (
                "そうなんですね！普段のお仕事の中で、一番やりがいを感じるのはどんな時ですか？",
                "そうなのですね！ふだんのおしごとのなかで、いちばんやりがいをかんじるのはどんなときですか？",
                "お客様やチームから良い反応をもらえた時にやりがいを感じます。",
            )
        if any(k in user_text for k in ("旅行", "行っ", "京都", "東京", "大阪")):
            return (
                "素敵ですね！そこで一番印象に残った場所や食べ物はありましたか？",
                "すてきですね！そこでいちばんいんしょうにのこったばしょやたべものはありましたか？",
                "地元のカフェと景色がとても印象に残っています。",
            )
        if any(k in user_text for k in ("ビール", "注文", "食べ", "コーヒー", "ラテ")):
            return (
                "かしこまりました！他に気になるメニューや飲み物はございますか？",
                "かしこまりました！ほかにきになるメニューやのみものはございますか？",
                "おすすめの一品をもう一ついただけますか？",
            )
        return (
            "なるほど、ありがとうございます！それについてもう少し詳しく教えていただけますか？",
            "なるほど、ありがとうございます！それについてもうすこしくわしくおしえていただけますか？",
            "具体的には、毎日少しずつ工夫して続けています。",
        )

    if any(k in low for k in ("work", "company", "job", "office", "team", "engineer", "design")):
        return (
            "That sounds interesting! What do you enjoy most about your role there, and what kind of projects are you working on lately?",
            "",
            "I really enjoy solving practical problems with my team, especially on product launches.",
        )
    if any(k in low for k in ("coffee", "latte", "tea", "eat", "food", "order", "lunch", "dinner")):
        return (
            "Great choice! Do you usually try something new on the menu or stick to your favorite?",
            "",
            "I usually stick to my regular order, though I love trying seasonal specials.",
        )
    if any(k in low for k in ("travel", "trip", "flight", "city", "visit", "vacation")):
        return (
            "That sounds like a memorable experience! What surprised you the most about being there?",
            "",
            "What surprised me most was how easy it was to get around and explore local spots.",
        )
    return (
        "Thanks for sharing that! Could you tell me a quick example of how that played out for you?",
        "",
        "For example, last week I tried a slightly different approach and it worked much better.",
    )


async def conversation_turn(
    *,
    language: str,
    scenario_title: str,
    scenario_role: str,
    coach_name: str,
    history: list[dict[str, str]],
    user_text: str,
    native_language: str = "English",
) -> dict[str, Any]:
    lang = "ja" if language == "ja" else "en"
    trans_desc = _translation_instruction(lang, native_language)
    exp_lang = _explanation_lang(native_language, lang)
    same_lang = _same_language(lang, native_language)
    hist_lines = "\n".join(f"{h.get('role', 'user').upper()}: {h.get('text', '')}" for h in history[-8:])
    prompt = f"""You are {coach_name}, acting as "{scenario_role}" in a realistic speaking roleplay: "{scenario_title}".
Target Language: {('Japanese (natural Tokyo polite/appropriate register)' if lang == 'ja' else 'English (natural conversational)')}.
Learner's Native Language: {native_language}.
Write ALL grammar explanations, pronunciation tips, and vocab meanings in: {exp_lang}.
Write coach_translation and next_hint_translation as: {trans_desc}.

Recent conversation:
{hist_lines}
USER JUST SAID: "{user_text}"

STRICT JAPANESE RULES (when Target Language is Japanese):
- NEVER suggest Sonkeigo (召し上がる, いらっしゃる, おっしゃる) for the learner's own actions! Use いただきました / 食べました / まいります / 申します.
- Translate 「お疲れ様です」 naturally ("Terima kasih atas kerja kerasnya" / "Good work today"), never literally "good job".
- Keep coach_reading strictly accurate clean hiragana matching coach_reply word-for-word (zero garbled duplicates!).

Respond naturally in 1–3 sentences (stay in character and ask one engaging follow-up question!), give concise inline feedback, and suggest one natural reply HINT.
Return ONLY valid JSON:
{{
  "coach_reply": "in-character reply in {'Japanese' if lang == 'ja' else 'English'}",
  "coach_translation": "{trans_desc}",
  "coach_reading": "accurate clean hiragana reading if Japanese, else empty string",
  "user_feedback": {{
    "grammar": null or {{"original":"...","corrected":"...","explanation":"in {exp_lang}","highlight_wrong":["..."],"highlight_right":["..."]}},
    "pronunciation_tip": "short phonetic/pitch tip in {exp_lang} or null",
    "vocab_upgrade": null or {{"original":"...","upgraded":"...","phonetic":"...","meaning":"in {exp_lang}","example":"..."}},
    "score": 0-100 integer
  }},
  "next_hint": "natural 1-sentence sample reply the learner can speak next",
  "next_hint_translation": "{trans_desc}",
  "stars_earned": 1
}}"""
    raw = await _call_gemini_json(prompt, temperature=0.45, timeout=20.0)
    if raw and raw.get("coach_reply"):
        uf = raw.get("user_feedback") or {}
        gr = uf.get("grammar") if isinstance(uf.get("grammar"), dict) and uf["grammar"].get("corrected") else None
        vo = uf.get("vocab_upgrade") if isinstance(uf.get("vocab_upgrade"), dict) and uf["vocab_upgrade"].get("upgraded") else None
        if vo:
            if lang == "ja" and str(vo.get("upgraded", "")) in ("召し上がる", "召し上がりました") and ("私は" in user_text or "食べる" in user_text):
                vo = None
            elif vo.get("original") and not _phrase_in_transcript(str(vo["original"]), user_text, lang):
                vo = None
        return {
            "coach_reply": str(raw["coach_reply"]),
            "coach_translation": "" if same_lang else str(raw.get("coach_translation") or ""),
            "coach_reading": str(raw.get("coach_reading") or "") or None,
            "user_feedback": {
                "grammar": gr,
                "pronunciation_tip": str(uf.get("pronunciation_tip")) if uf.get("pronunciation_tip") else None,
                "vocab_upgrade": vo,
                "score": _clamp(uf.get("score"), default=78),
            },
            "next_hint": str(raw.get("next_hint") or ""),
            "next_hint_translation": "" if same_lang else str(raw.get("next_hint_translation") or ""),
            "stars_earned": max(1, min(3, int(raw.get("stars_earned", 1)))),
        }

    logger.warning("Falling back to local conversation reply for scenario=%s lang=%s", scenario_title, lang)
    reply, reading, hint = _contextual_fallback_reply(user_text, lang)
    local_gr = _detect_local_grammar_issues(user_text, lang, native_language)
    return {
        "coach_reply": reply,
        "coach_translation": "",
        "coach_reading": reading or None,
        "user_feedback": {
            "grammar": local_gr[0] if local_gr else None,
            "pronunciation_tip": "Stress key content words and pause naturally between clauses.",
            "vocab_upgrade": None,
            "score": 76 if not local_gr else 68,
        },
        "next_hint": hint,
        "next_hint_translation": "",
        "stars_earned": 1,
    }


async def generate_live_hint(
    *,
    language: str,
    coach_text: str,
    user_text: str = "",
    native_language: str = "English",
) -> dict[str, str]:
    """Generate a fast real-time suggested reply hint + tip during a live voice call."""
    lang = "ja" if language == "ja" else "en"
    trans_desc = _translation_instruction(lang, native_language)
    exp_lang = _explanation_lang(native_language, lang)
    same_lang = _same_language(lang, native_language)
    prompt = f"""Give a super concise real-time speaking hint for a learner on a live {('Japanese' if lang == 'ja' else 'English')} voice call.
Coach just asked/said: "{coach_text[:400]}"
Learner's previous line: "{user_text[:300]}"
Return ONLY valid JSON:
{{
  "hint": "1 short natural reply sentence the learner can say next in {'Japanese' if lang == 'ja' else 'English'}",
  "translation": "{trans_desc}",
  "tip": "1 very short coaching tip (max 10 words) in {exp_lang}"
}}"""
    raw = await _call_gemini_json(prompt, temperature=0.4, timeout=8.0)
    if raw and raw.get("hint"):
        return {
            "hint": str(raw["hint"]),
            "translation": "" if same_lang else str(raw.get("translation") or ""),
            "tip": str(raw.get("tip") or ""),
        }
    if lang == "ja":
        return {
            "hint": "はい、とても面白いです！もう少し教えていただけますか？",
            "translation": "" if same_lang else "Ya, menarik sekali! Bisa ceritakan sedikit lagi?",
            "tip": "結論から短く答えてみましょう。" if same_lang else "Jawab singkat lalu ajukan pertanyaan balik.",
        }
    return {
        "hint": "That sounds great — I'd love to share a quick example from my experience.",
        "translation": "" if same_lang else "Terdengar bagus — saya ingin berbagi contoh singkat dari pengalaman saya.",
        "tip": "Pause briefly, then answer with one concrete detail.",
    }


async def finish_conversation(
    *,
    language: str,
    session_type: str,
    title: str,
    duration_sec: int,
    transcript_turns: list[dict[str, str]],
    native_language: str = "English",
) -> dict[str, Any]:
    user_only = " ".join(t.get("text", "") for t in transcript_turns if t.get("role") == "user").strip()
    full_dialogue = "\n".join(f"{'Coach' if t.get('role') == 'coach' else 'User'}: {t.get('text', '')}" for t in transcript_turns)
    ai_context = f"{title}\n\nDialogue context:\n{full_dialogue[:3000]}"
    return await evaluate_speech(
        audio_bytes=None,
        audio_mime="audio/webm",
        prompt=ai_context,
        display_prompt=title,  # clean title stored in DB & shown in Report UI!
        language=language,
        duration_sec=max(10, duration_sec),
        transcript_hint=user_only or full_dialogue[:400],
        session_type=session_type,
        native_language=native_language,
    )


async def evaluate_mock_test(
    *,
    language: str,
    test_title: str,
    duration_sec: int,
    answers: list[dict[str, Any]],
    total_questions: int = 0,
    skipped_count: int = 0,
    native_language: str = "English",
) -> dict[str, Any]:
    combined_user = "\n".join(
        f"[Part {a.get('part_number', 1)}] Q: {a.get('question', '')}\nA: {a.get('answer', '')}"
        for a in answers
    )
    user_only = " ".join(str(a.get("answer", "")) for a in answers).strip()
    return await evaluate_speech(
        audio_bytes=None,
        audio_mime="audio/webm",
        prompt=f"Official-style {test_title} Speaking Evaluation\n{combined_user[:3500]}",
        display_prompt=test_title,  # clean exam title stored in DB!
        language=language,
        duration_sec=max(30, duration_sec),
        transcript_hint=user_only,
        session_type="mocktest",
        native_language=native_language,
        skipped_count=skipped_count,
        total_questions=total_questions or len(answers),
    )


async def enrich_dictionary_word(
    *,
    language: str,
    word: str,
    phonetic: str = "",
    reading: str = "",
    meaning: str = "",
    example: str = "",
    upgraded_from: str = "",
    native_language: str = "English",
) -> dict[str, Any]:
    lang = "ja" if language == "ja" else "en"
    if meaning.strip() and example.strip() and phonetic.strip():
        return {
            "language": lang,
            "word": word,
            "phonetic": phonetic,
            "reading": reading,
            "meaning": meaning,
            "example": example,
            "upgraded_from": upgraded_from,
        }

    exp_lang = _explanation_lang(native_language, lang)
    prompt = f"""Enrich this {('Japanese' if lang == 'ja' else 'English')} vocabulary word for a learner's speaking dictionary.
Word: "{word}"
Learner's native language: {native_language}.
RULES:
- Write "meaning" concisely in {exp_lang}.
- For Japanese, write "phonetic" as hiragana + pitch accent (e.g. "ぜっぴん [0]") and "reading" as clean romaji ONLY (preserve long vowels like 'nouki', 'toukyou' — do NOT duplicate hiragana!).
- For business Japanese words (e.g. 納期, 確認, ご相談), use formal polite phrasing (すみません / 申し訳ございません, NEVER casual すいません) in example sentences.
Return ONLY valid JSON:
{{
  "phonetic": "{'hiragana reading + pitch like ぜっぴん [0]' if lang == 'ja' else 'IPA like /ɑːrˈtɪk.jʊ.lət/'}",
  "reading": "{'accurate romaji with long vowels (e.g. nouki)' if lang == 'ja' else ''}",
  "meaning": "concise clear meaning in {exp_lang}",
  "example": "1 natural spoken sentence using the word in {('polite Japanese' if lang == 'ja' else 'English')}",
  "upgraded_from": "simpler everyday phrase this word upgrades (or empty string)"
}}"""
    raw = await _call_gemini_json(prompt, temperature=0.3, timeout=15.0)
    if raw:
        return {
            "language": lang,
            "word": word,
            "phonetic": phonetic.strip() or str(raw.get("phonetic") or ""),
            "reading": reading.strip() or str(raw.get("reading") or ""),
            "meaning": meaning.strip() or str(raw.get("meaning") or f"Saved expression: {word}"),
            "example": example.strip() or str(raw.get("example") or word),
            "upgraded_from": upgraded_from.strip() or str(raw.get("upgraded_from") or ""),
        }

    logger.warning("Falling back to bare dictionary entry for word=%s", word)
    return {
        "language": lang,
        "word": word,
        "phonetic": phonetic.strip(),
        "reading": reading.strip(),
        "meaning": meaning.strip() or f"Personal saved word ({lang.upper()}).",
        "example": example.strip() or word,
        "upgraded_from": upgraded_from.strip(),
    }
