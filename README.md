# Voicing

A local-first **English (`en`) & Japanese (`ja`) speaking coach** built with React, TypeScript, Tailwind CSS, and FastAPI. Practice real-time voice conversations, record 60-second speaking sessions with structured feedback, follow guided roleplays and mock exams, and track English and Japanese progress completely independently on your own machine.

## Features

- **Live Voice Call (Full-Duplex & Hybrid Local)**
  - **Gemini Live mode**: Real-time bidirectional native audio call (`models/gemini-2.5-flash-native-audio-latest`) with instant barge-in and live transcripts via a local WebSocket proxy (`backend/live_proxy.py`). Uses your own `GEMINI_API_KEY`.
  - **Hybrid Local mode**: Turn-based voice chat using cached neural **Edge-TTS** voices so you can practice with minimal API usage or without real-time audio streaming.
- **60-Second Speaking Practice & Speech Report**
  - Record a timed speaking answer and receive a 6-card breakdown covering **Vocabulary, Pronunciation, Fluency, Grammar, Content, and Emotion**, plus an overall IELTS Band / JLPT gauge and pronunciation drills.
- **Parallel Bilingual Tracks (EN & JA)**
  - Switching between English and Japanese keeps **separate XP, daily streaks, practice minutes, target levels (`IELTS Band` vs `JLPT`), roadmap progress, session history, analytics, and personal dictionary**.
- **Guided Learning & Roleplays**
  - Structured Learn roadmap with interactive lessons, real-world roleplay scenarios (daily conversation, interviews, travel, business/keigo), and IELTS / JLPT mock tests.
- **Personal Dictionary & Local Backup**
  - Save words and phrases per language track and export your full local database as JSON from Profile settings.
- **Windows Desktop App Mode**
  - Includes silent background launcher scripts, Desktop & Start Menu shortcuts, and a standalone Chrome/Edge `--app` window (no address bar or terminal flash).

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Framer Motion, Recharts, Lucide Icons
- **Backend**: Python 3.11+, FastAPI, Uvicorn, SQLite (WAL mode), WebSockets, Edge-TTS, httpx
- **AI Integration (Optional / Configurable)**: Google Gemini API (`GEMINI_API_KEY`) for real-time audio calls and speech evaluation, with local Edge-TTS and graceful fallback handling.

## Project Structure

```text
voicing/
├── backend/
│   ├── main.py           # FastAPI REST API, WebSocket route, SPA static server
│   ├── db.py             # SQLite persistence with parallel EN & JA tracks
│   ├── ai_service.py     # Speech evaluation & conversation engine
│   ├── live_proxy.py     # WebSocket proxy for Gemini Live native audio
│   ├── tts_service.py    # Cached Edge-TTS neural voice synthesis
│   ├── curriculum.py     # Lessons, roleplay scenarios, and mock test data
│   └── requirements.txt
├── frontend/
│   ├── public/           # App icons, manifest, avatars, audio worklet
│   └── src/              # React components, API client, audio engine, types
├── desktop/              # Windows launcher, installer, uninstaller, app icon
├── DESIGN.md             # Color system, layer structure, and data model notes
└── start-voicing.bat     # One-click Windows starter script
```

## Quick Start

### Prerequisites
- **Python 3.11+**
- **Node.js 18+** (to build the frontend)
- *(Optional)* A **Google Gemini API Key** from Google AI Studio for Gemini Live calls and AI speech evaluation

### 1. Install dependencies & build

```bash
pip install -r backend/requirements.txt
cd frontend
npm install
npm run build
cd ..
```

### 2. Configure API key (optional)

Set the environment variable before launching, or add it inside the app under **Profile → Settings**:

```powershell
$env:GEMINI_API_KEY="your-gemini-api-key"
```

> **Note on API usage:** Gemini Live streams real-time audio and consumes Gemini API token quota from your key. Switch to **Hybrid Local** mode for everyday practice with lower usage using local Edge-TTS.

### 3. Run the app

**Windows (one-click):**
Double-click `start-voicing.bat`, or install Desktop & Start Menu shortcuts:

```powershell
powershell -ExecutionPolicy Bypass -File desktop\install-app.ps1
```

**Manual:**
```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8787
```

Then open `http://127.0.0.1:8787` in your browser.

## Desktop Utilities (Windows)

- **Install shortcuts**: `desktop/install-app.ps1` (creates Desktop and Start Menu shortcuts for **Voicing**)
- **Stop background server**: Start Menu → `Voicing` → `Stop Voicing Server`, or run `desktop/stop-voicing.ps1`
- **Remove shortcuts**: `desktop/uninstall-app.ps1`

## Privacy & Local Storage

All user data — SQLite database (`backend/voicing.db`), uploaded practice recordings (`backend/uploads/`), and cached TTS audio (`backend/cache/`) — stays strictly on your laptop and is excluded from Git via `.gitignore`.

## License

MIT
