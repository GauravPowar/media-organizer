# Build & Packaging Guide — My Videos

## Prerequisites

- **OS**: Windows 10 or Windows 11 (64-bit `x64`)
- **Node.js**: v24.x (uses built-in `node:sqlite` / Electron 45)
- **npm**: v10+ / v11+
- **Internet access during build setup only** (to download npm packages, Electron runtime, and official 64-bit libVLC archive; runtime execution is 100% offline).

## 1. Install Dependencies

```powershell
npm install
```

## 2. Stage Bundled Runtime Dependencies (`ffmpeg`, `ffprobe`, `libVLC`)

Run once before packaging (or whenever updating binaries):

```powershell
npm run stage:deps
```

This script ([scripts/fetch-runtime-deps.mjs](scripts/fetch-runtime-deps.mjs)):
- Copies `ffmpeg.exe` and `ffprobe.exe` into `resources/bin/win-x64/`.
- Downloads official 64-bit `vlc-3.0.24-win64.zip`, verifies its SHA-256 checksum, and stages `libvlc.dll`, `libvlccore.dll`, `plugins/`, `lua/`, `COPYING.txt`, and `AUTHORS.txt` into `resources/bin/win-x64/vlc/`.

To regenerate the `.ico` / `.png` app icon:

```powershell
node scripts/generate-icon.mjs
```

## 3. Development Mode

```powershell
npm run dev
```

Starts Vite dev server, TypeScript main-process watch, esbuild sandboxed preload watch, and Electron.

## 4. Build & Automated Verification

```powershell
npm run build
npm test
```

- `npm run build` runs strict TypeScript typechecking across renderer, main, and preload, compiles Electron main/preload outputs to `dist-electron/`, and bundles React renderer entries (`index.html` and `player-overlay.html`) to `dist/`.
- `npm test` runs the Vitest suite via Electron's Node runtime (`ELECTRON_RUN_AS_NODE=1`) across 9 test files covering Phases 1–9, Internet Metadata Enrichment, and v1.3.1 Profiles & Multi-Audio (security `PathGuard`, recursive discovery, SQLite WAL persistence & lossless legacy DB migration, multi-profile isolation, FFprobe metadata, FFmpeg thumbnail isolation, libVLC playback + external SRT/VTT/ASS/SSA subtitles + dual-audio switching & PiP, Continue Watching, playlists, metadata filename parsing, confidence scoring, series deduplication, local artwork caching, offline fallback, and edge cases).

## Optional Metadata Providers & Attribution

- **TMDB API v3 (`api.themoviedb.org`)**: Requires a user-supplied TMDB v3 API key or v4 Read Access Token configured under **Settings -> Metadata Enrichment** at runtime (no secrets are compiled or bundled into the application). *This product uses the TMDB API but is not endorsed or certified by TMDB.*
- **AniList GraphQL API (`graphql.anilist.co`)**: Keyless public GraphQL endpoint used for detected anime titles with polite client-side rate limiting. *Anime metadata provided by AniList (anilist.co).*

## 5. Build Windows Installer & Portable Executable

```powershell
npm run dist:win
```

Outputs in `release/`:
- `My Videos-Setup-1.3.1-win-x64.exe` — NSIS Windows Installer (customizable install directory, Start Menu & Desktop shortcuts)
- `My Videos-Portable-1.3.1-win-x64.exe` — Self-contained Portable Windows Executable
- `win-unpacked/My Videos.exe` — Unpacked portable directory build

## Licensing Notice for Bundled Components

- **libVLC**: Redistributed unmodified in dynamic-library form (`libvlc.dll`, `libvlccore.dll`, `plugins/`, `lua/`) from official VideoLAN Windows builds (`COPYING.txt` and `AUTHORS.txt` included in `resources/bin/win-x64/vlc/`).
- **FFmpeg / FFprobe**: Bundled from `ffmpeg-static` and `ffprobe-static` inside `resources/bin/win-x64/`.
