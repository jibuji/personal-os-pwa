# Personal OS PWA — Agent Guide

This repository contains the Personal OS Progressive Web App (PWA) defined in `SPEC.md`.

## Source of Truth

- `SPEC.md` defines product scope, IndexedDB schema, URL routes, Markdown export format, and PWA rules.
- Update code and `SPEC.md` together if a product requirement changes.

## Hard Constraints

1. **Zero build, zero dependencies:** Use static HTML5, CSS, and Vanilla ES modules only. Do not add npm runtime packages, bundlers, frameworks, or external CDN URLs.
2. **Relative paths everywhere:** Prefix every local asset and route with `./` (for example `./styles.css`, `./sw.js`, `./icons/icon-192.png`). The app must work on both root domains and subpaths such as `/personal-os-pwa/`.
3. **Local dates only:** Store and compute dates as local `YYYY-MM-DD` strings via helpers in `js/state.js`. Do not use `toISOString().slice(0, 10)`.
4. **JS size budget:** Keep total runtime JS (`js/*.js` plus `sw.js`) under 800 lines.
5. **Mobile-first UX:** Keep interactive tap targets at least `48x48px`. Use `<textarea>` with `enterkeyhint` for text capture and autosave on input/blur.
6. **Offline deep links:** `sw.js` must match cached `index.html` with query strings stripped (`ignoreSearch: true`) so `?view=...` links open offline.

## File Layout

| Path | Responsibility |
|---|---|
| `index.html` | App shell, top bar, Pinned Rules drawer container, view container, bottom navigation |
| `styles.css` | Mobile-first dark theme (`#0f1115`), 48px tap targets, drawer and dialog layout |
| `manifest.json` | Web App Manifest (`start_url: "./?view=morning"`, maskable icons) |
| `sw.js` | Cache-first Service Worker (`personal-os-v1`), query-insensitive navigation match |
| `js/state.js` | Pure logic: local dates, ISO weeks, defaults, Never-Miss-Twice, Markdown export, backup validation |
| `js/db.js` | IndexedDB wrapper (`personal_os_db` v1), storage persistence check, full JSON export/import |
| `js/app.js` | URL query router (`?view=`), DOM rendering, debounced autosave, event handlers |
| `scripts/generate-icons.mjs` | Zero-dependency Node script that writes `icons/icon-192.png` and `icons/icon-512.png` |
| `scripts/serve.mjs` | Local static HTTP server for manual testing and E2E runs |
| `scripts/check-spec.mjs` | Static gate checking constraints (no external URLs, relative paths, JS line budget, icons, manifest) |
| `tests/state.test.mjs` | Unit tests for `js/state.js` using `node:test` |
| `tests/e2e.mjs` | Headless Chrome CDP E2E test covering routes, IndexedDB, offline SW, and backup round-trip |

## Commands

Run all commands from the repository root with Node 24+:

```bash
npm run generate-icons   # Regenerate icons/icon-192.png and icons/icon-512.png
npm run check:spec       # Run static spec constraint gate
npm run test:unit        # Run pure logic unit tests
npm run test:e2e         # Run headless Chrome E2E suite (uses isolated temp profile)
npm test                 # Run check:spec + test:unit + test:e2e
npm run serve            # Start local static server on http://127.0.0.1:4173
```

## Coding Rules

- Keep pure domain logic in `js/state.js` with zero DOM or IndexedDB calls.
- Validate untrusted data at boundaries (URL query params, imported JSON backups). Trust normalized objects inside app views.
- Keep `js/db.js` thin: store CRUD, `persistStorage()`, `exportBackup()`, and atomic `importBackup()`.
- Escape all user-entered text before injecting HTML, or assign `.textContent` / `.value` directly.
- Bump `CACHE_NAME` in `sw.js` whenever cached app-shell files change in a deployed release.

## Verification Before Completion

Run `npm test` after any change to HTML, CSS, JS, manifest, or service worker. All three checks (`check:spec`, `test:unit`, `test:e2e`) must exit with code 0.
