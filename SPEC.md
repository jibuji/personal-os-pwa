# Personal OS PWA — v1 Specification

## 1. Hard Constraints & Stack
- **Stack:** Zero-build static HTML5, modern CSS (mobile-first, dark mode default), and modular Vanilla JavaScript (ES modules).
- **Offline & Zero Dependencies:** Zero backend, zero authentication, zero external CDN links (no Google Fonts, no Tailwind CDN—all assets live locally so the app loads 100% offline).
- **Relative Paths Everywhere:** (`./index.html`, `./manifest.json`, `./sw.js`, `./icons/icon-192.png`) so it deploys without modification to either a root domain (Cloudflare Pages) or a subpath (GitHub Pages `/repo-name/`).
- **Performance & UX:** Large tap targets (minimum 48x48px), system sans-serif font stack, instant load, native Android keyboard voice dictation friendly (`<textarea>` inputs with `enterkeyhint` and autosave on input/blur—no Save button required).
- **Timebox:** Minimal, readable codebase under ~800 lines of JS total. No chart libraries or animation bloat.

## 2. File Structure
- `index.html`
- `styles.css`
- `manifest.json`
- `sw.js`
- `js/db.js` (IndexedDB wrapper + `navigator.storage.persist()` + JSON export/import)
- `js/state.js` (local timezone date helpers, Never-Miss-Twice calculation, Markdown export generator)
- `js/app.js` (view router, DOM rendering, event bindings)
- `scripts/generate-icons.mjs` (one-time Node script with zero external packages to write valid `icons/icon-192.png` and `icons/icon-512.png` maskable icons with safe-zone padding)

## 3. URL Query Routing (MacroDroid Deep-Linking)
Read `?view=` from `window.location.search` on load and activate the corresponding tab/section immediately:
- `?view=morning` -> Morning 1-2-3 Capture + Today's Big Domino #1 & #2
- `?view=domino` -> Active Focus View (shows only today's 2 priorities + link to Pinned Rules drawer)
- `?view=scorecard` -> Binary Daily Habit Scorecard + Weekly 3Fs Hobby
- `?view=night` -> Bedtime Wind-Down (Night Open-Loop Dump + Tomorrow's 2 Priorities prep)
- `?view=sunday` -> 7-Day Sunday Review + One-Tap Copy/Download Markdown + JSON Backup/Restore
- Default (no param or unknown): `?view=morning`

Provide a compact bottom navigation bar for these 5 views plus a top-right button for the **Pinned Rules Drawer**.

## 4. Exact IndexedDB Schema (`personal_os_db`, version 1)
All dates must use local system date strings (`YYYY-MM-DD`), never UTC `toISOString().slice(0,10)`, to avoid evening timezone rollovers.

1. Store `daily_entries` (keyPath: `date` — `YYYY-MM-DD`):
   - `date`: string
   - `morningDump`: string (unfiltered brain dump)
   - `priority1`: string (Big Domino #1 — hard cap 2 priorities total)
   - `priority1Done`: boolean
   - `priority2`: string (Big Domino #2)
   - `priority2Done`: boolean
   - `gratitudes`: [string, string, string] (placeholder on #3: "One ordinary/mundane thing")
   - `nightLoopDump`: string (bedtime open-loop brain dump)
   - `habits`:
     - `bedtimeOnTime`: boolean
     - `inputFast60m`: boolean
     - `dailySweat`: boolean
     - `bigDominoDone`: boolean
   - `updatedAt`: number (timestamp)

2. Store `weekly_entries` (keyPath: `weekId` — ISO week string `YYYY-Www`, Monday–Sunday):
   - `weekId`: string
   - `hobby3FsDone`: boolean (Fun, Frequent, with Friends)
   - `hobbyNote`: string
   - `hypothesis`: string (mental model tested this week)
   - `outcome`: string (what worked, what broke, hours/friction)
   - `ruleUpdate`: string (1 concrete rule candidate for Personal OS)

3. Store `settings` (keyPath: `key`):
   - `key: "rules"` -> `{ notToDo: string[], dryDefaults: string[] }` (editable starter items; toggle between read-only view and edit mode in Pinned Rules Drawer)

## 5. Behavioral Logic Requirements
- **Autosave:** Debounce saves (300ms) on every text input and save immediately on checkbox toggle, with a subtle "Saved" timestamp indicator.
- **Date Switcher:** Step backward/forward by day on `morning`, `scorecard`, and `night` views (defaulting to Today), plus a "Jump to Today" button.
- **Never-Miss-Twice Warning:** On `scorecard` for Today, inspect yesterday's `daily_entries` record. For any habit where `yesterday.habits[key] !== true` AND `today.habits[key] !== true`, render an amber badge: `"Missed yesterday — don't miss twice"`. Skip warning if yesterday has no record yet.
- **Persistence Guard:** On app init, call `navigator.storage.persist()` if supported and show storage status (`Persistent` vs `Best-effort`) inside the Sunday view's Backup section.

## 6. Sunday Review & Markdown Export Format (`?view=sunday`)
- Display a 7-day completion matrix (Mon–Sun) for the 4 daily habits, completion totals (e.g., `5/7`), and weekly 3Fs hobby status.
- Include the 3 weekly metacognition fields (`Hypothesis`, `Outcome`, `Rule Update`).
- Provide **Copy Markdown** and **Download .md** (`personal-os-YYYY-Www.md`), formatted for `04_OS_METACOGNITION_LOG.md`:

```markdown
## Week [YYYY-Www] ([Start Date] to [End Date]) — Personal OS Review

### Scorecard Summary
- Bedtime on time: X/7
- 60-min Input Fast: X/7
- Daily Sweat: X/7
- Big Domino Done: X/7
- Weekly 3Fs Hobby: [Done / Missed] ([hobbyNote])

### Key Daily Priorities & Open Loops
- [YYYY-MM-DD]: P1: [...] ([x/ ]) | P2: [...] ([x/ ]) | Night Loop: [...]

### Metacognition Log
- **Hypothesis & Mental Model Used:** [hypothesis]
- **Actual Execution Outcome:** [outcome]
- **Rule Update Candidate:** [ruleUpdate]
```

- Provide **Export Full JSON Backup** and **Import JSON Backup** (schema-validated restore with confirmation dialog).

## 7. PWA Manifest & Service Worker Rules
- `manifest.json`: `name: "Personal OS"`, `short_name: "PersonalOS"`, `start_url: "./?view=morning"`, `scope: "./"`, `display: "standalone"`, `background_color: "#0f1115"`, `theme_color: "#0f1115"`, 192x192 & 512x512 PNGs with `"purpose": "any maskable"`.
- `sw.js`: Cache-first for static app shell; strip query strings (`?view=...`) when matching `index.html` (`caches.match('./index.html')` or `ignoreSearch: true`) so MacroDroid deep links open offline; versioned cache name (`personal-os-v1`) with old cache cleanup during `activate`.

## 8. Companion MacroDroid 5-Macro Blueprint (Free Tier)
All triggers use **Day/Time Trigger** with **"Use alarm" checked**, Alarm/Ringer audio stream + optional Speak Text, and a tap-to-open notification pointing to the matching `?view=` URL:
1. **Morning 1-2-3 Start** (Daily, 60 min after wake) -> `?view=morning`
2. **Deep Work Switch** (Mon–Sat, mid-morning / Block 2) -> `?view=domino`
3. **Afternoon Reset** (Daily, mid-afternoon slump) -> `?view=scorecard`
4. **Bedtime Wind-Down** (Daily, 30 min before sleep) -> `?view=night`
5. **Sunday OS Review** (Sunday, fixed 15-min review slot) -> `?view=sunday`

## 9. 15-Minute Real-Phone Verification Checklist
1. **WebAPK install check:** Install via Android Chrome (⋮ -> Add to Home screen -> Install), confirm icon appears in App Drawer and opens full-screen without address bar.
2. **Offline query-string check:** Enable Airplane Mode, open installed app, test `https://<your-url>/?view=night` to verify `ignoreSearch: true` in `sw.js`.
3. **Midnight timezone check:** Verify local date matches after 4:00 PM PST (catches UTC rollover bugs).
4. **MacroDroid tap-through test:** Trigger while locked, tap notification, unlock, confirm exact `?view=` screen opens.
5. **Backup round-trip check:** Log dummy note, export JSON, clear Chrome site data, re-import JSON, verify clean restore.
