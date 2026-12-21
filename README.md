<div align="center">
  <img src="frontend/public/icon-192.png" alt="Voicing Logo" width="88" height="88" />
  <h1>Voicing</h1>
  <p><strong>Local-first English &amp; Japanese speaking coach with real-time voice calls, structured speech reports, and independent parallel progress tracks.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
    <img src="https://img.shields.io/badge/FastAPI-Python_3.11+-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/SQLite-WAL_Mode-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
    <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
  </p>

  <p>
    <a href="#screenshots">Screenshots</a> ·
    <a href="#features">Features</a> ·
    <a href="#coaches">Coaches</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#privacy--local-storage">Privacy</a>
  </p>
</div>

---

<p align="center">
  <img src="assets/screenshots/learn-en.png" alt="Voicing English Learn Roadmap" width="100%" />
</p>

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="assets/screenshots/live-call.png" alt="Live Voice Call" width="100%" />
      <p align="center"><b>Live Voice Call</b> — Gemini Live native audio or Hybrid Local Edge-TTS</p>
    </td>
    <td width="50%">
      <img src="assets/screenshots/magic60.png" alt="60-Second Magic Speaking Practice" width="100%" />
      <p align="center"><b>60s Magic</b> — Timed speaking practice with instant speech analysis</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="assets/screenshots/learn-ja.png" alt="Japanese Parallel Track" width="100%" />
      <p align="center"><b>Japanese Track (日本語)</b> — Fully localized UI with separate JLPT progress</p>
    </td>
    <td width="50%">
      <img src="assets/screenshots/profile.png" alt="Profile & Analytics" width="100%" />
      <p align="center"><b>Profile &amp; Analytics</b> — Parallel EN/JA tracks, 5-axis radar &amp; heatmap</p>
    </td>
  </tr>
</table>

---

## Features

- **Live Voice Call (Full-Duplex & Hybrid Local)**
  - **Gemini Live mode**: Real-time bidirectional native audio (`models/gemini-2.5-flash-native-audio-latest`) with instant barge-in and live captions via a local WebSocket proxy (`backend/live_proxy.py`).
  - **Hybrid Local mode**: Turn-based voice chat using cached neural **Edge-TTS** voices for everyday practice with lower API usage.
- **60-Second Speaking Practice & 6-Card Speech Report**
  - Record a timed speaking answer and get structured scoring across **Vocabulary, Pronunciation, Fluency, Grammar, Content, and Emotion**, plus an overall IELTS Band / JLPT gauge and phoneme drills.
- **Independent Parallel Bilingual Tracks (EN & JA)**
  - Switching between English and Japanese keeps **separate XP, daily streaks, practice minutes, target levels (`IELTS Band` vs `JLPT`), roadmap completion, session history, radar analytics, and saved dictionary**.
- **Guided Roadmap, Roleplays & Mock Tests**
  - Multi-unit learning path, real-world roleplay scenarios (daily conversation, interviews, travel, business/keigo), and IELTS / JLPT mock exams.
- **Personal Dictionary & Local JSON Export**
  - Save words and phrases per language track and back up your entire local database as JSON anytime.
- **Windows Desktop App Mode**
  - Silent background server launcher, Start Menu & Desktop shortcuts, custom icon, and a standalone Chrome/Edge `--app` window (no address bar or terminal popup).

---

## Coaches

<table>
  <tr>
    <td align="center" width="25%">
      <img src="frontend/public/assets/coach-sarah.jpg" alt="Sarah" width="96" height="96" />
      <br /><b>Sarah</b>
      <br /><sub>US English · Daily Fluency</sub>
    </td>
    <td align="center" width="25%">
      <img src="frontend/public/assets/coach-emma.jpg" alt="Emma" width="96" height="96" />
      <br /><b>Emma</b>
      <br /><sub>UK English · IELTS Band 8+</sub>
    </td>
    <td align="center" width="25%">
      <img src="frontend/public/assets/coach-yuki.jpg" alt="Yuki" width="96" height="96" />
      <br /><b>Yuki (ユキ)</b>
      <br /><sub>Tokyo Japanese · Natural Speech</sub>
    </td>
    <td align="center" width="25%">
      <img src="frontend/public/assets/coach-kenji.jpg" alt="Kenji" width="96" height="96" />
      <br /><b>Kenji (ケンジ)</b>
      <br /><sub>Japanese · Business &amp; Keigo</sub>
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  UI["React 19 + TypeScript\n(Vite / Tailwind v4)"]
  API["FastAPI Server\n(127.0.0.1:8787)"]
  DB[("SQLite (WAL)\nvoicing.db")]
  TTS["Edge-TTS Cache\n(Local Audio)"]
  WS["WebSocket Proxy\n/ws/live"]
  GEM["Google Gemini API\n(Live Audio & Eval)"]

  UI <-->|REST API| API
  UI <-->|Full-Duplex Audio| WS
  API <--> DB
  API <--> TTS
  WS <--> GEM
  API <--> GEM
```

## Project Structure

```text
voicing/
├── assets/
│   └── screenshots/      # App screenshots used in README
├── backend/
│   ├── main.py           # FastAPI REST API, WebSocket route, SPA static server
│   ├── db.py             # SQLite persistence with parallel EN & JA tracks
│   ├── ai_service.py     # Speech evaluation & conversation engine
│   ├── live_proxy.py     # WebSocket proxy for Gemini Live native audio
│   ├── tts_service.py    # Cached Edge-TTS neural voice synthesis
│   ├── curriculum.py     # Lessons, roleplay scenarios, and mock test data
│   └── requirements.txt
├── frontend/
│   ├── public/           # Icons, web manifest, coach portraits, audio worklet
│   └── src/              # React components, API client, audio engine, types
├── desktop/              # Windows silent launcher, installer, uninstaller, .ico
├── DESIGN.md             # Color system, layer structure, and data model notes
├── LICENSE               # MIT License
└── start-voicing.bat     # One-click Windows starter script
```

---

## Quick Start

### Prerequisites
- **Python 3.11+**
- **Node.js 18+**
- *(Optional)* A **Google Gemini API Key** from Google AI Studio for Gemini Live calls and speech evaluation

### 1. Install dependencies & build

```bash
git clone https://github.com/Putra18-K/voicing.git
cd voicing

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

> **API usage note:** Gemini Live streams real-time audio and consumes Gemini API token quota from your key. Switch to **Hybrid Local** mode for everyday practice using cached local Edge-TTS voices.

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

Open `http://127.0.0.1:8787` in your browser.

### Windows Desktop Utilities
- **Install shortcuts**: `desktop/install-app.ps1` (creates Desktop & Start Menu entries for **Voicing**)
- **Stop background server**: Start Menu → `Voicing` → `Stop Voicing Server`, or run `desktop/stop-voicing.ps1`
- **Uninstall shortcuts**: `desktop/uninstall-app.ps1`

---

## Privacy & Local Storage

All user data stays strictly on your laptop and is excluded from Git via `.gitignore`:
- SQLite database: `backend/voicing.db`
- Uploaded practice audio: `backend/uploads/`
- Cached TTS audio: `backend/cache/`
- Environment secrets: `.env`

## License

Released under the [MIT License](LICENSE).
