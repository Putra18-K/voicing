# Voicing — Design System

Voicing uses a dark, two-layer interface built around neutral graphite content surfaces and translucent frosted navigation bars.

## 1. Layer Architecture

1. **Content Layer (Opaque Dark Graphite)**
   - Outer background: `#000000`, canvas: `#0a0a0c`.
   - Grouped cards: `#161618`, elevated wells: `#1f1f22`, recessed inputs: `#111113`.
   - Hairline borders: `rgba(255, 255, 255, 0.09)` with subtle top inset highlight.
2. **Navigation & Floating Layer (Frosted Glass)**
   - Applied selectively to the sidebar, mobile floating pill tab bar, segmented switchers, modals, and the live call control dock.
   - Respects `prefers-reduced-transparency` and `prefers-contrast` by falling back to opaque `#1c1c1e` surfaces with solid borders.

## 2. Color System

- **Primary Action**: `--accent-primary: #0974df` (hover `#0066cc`), dark-mode accent text `--accent-text: #4da3ff`.
- **Semantic Accents**:
  - Success / Live Timer: `#15803d` / `#30d158` / `#4ade80`
  - Streak / Highlight: `#ff9f0a` / `#ffb340`
  - Destructive / End Call: `#d93025` / `#ff453a` / `#ff6961`
  - Score Gauge: `#32d7c8`
- **Speech Report Metric Cards**:
  - Vocabulary (`#0b4f8a → #0974df`)
  - Pronunciation (`#1e3a5f → #2563eb`)
  - Fluency (`#0f5c5c → #0d9488`)
  - Grammar (`#26325b → #3b55a3`)
  - Content (`#6b1d3a → #9d174d`)
  - Emotion (`#8a3312 → #c2410c`)

## 3. Parallel Bilingual Data Model

English (`en`) and Japanese (`ja`) store independent progress tracks in SQLite (`language_tracks` + `daily_activity(date, language)`): separate XP, streaks, daily minutes, target levels (`Band 7.5` vs `JLPT N3`), roadmap completion, sessions, analytics, and saved vocabulary.
