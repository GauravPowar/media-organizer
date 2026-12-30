# My Videos

**My Videos** is an offline-first, Netflix-inspired Windows desktop video library application built with Electron, React, TypeScript, Vite, SQLite (`node:sqlite`), FFmpeg/FFprobe, and bundled 64-bit libVLC.

## Highlights

- **100% Offline & Read-Only**: Recursively scans `E:\Media` (or any folder chosen in Settings) without ever modifying, moving, renaming, or deleting source video files.
- **Broad Format Playback (Bundled libVLC)**: Supports `.mp4`, `.mkv` (including 10-bit HEVC/x265, dual-audio, and embedded ASS/SRT/PGS subtitles), `.avi`, `.mov`, `.wmv`, `.m4v`, `.webm`, `.mpeg`, `.mpg`, `.ts`, and `.flv`.
- **Multi-Audio Track Selection**: Switch audio tracks live in both the full player (`Audio (N)`) and Picture-in-Picture mode, cycle tracks with **`A`**, and configure per-profile preferred audio languages (auto-selected on multi-audio videos while skipping commentary tracks when a main track exists).
- **Sidecar Subtitle Autoscan & Auto-Load**: Automatically discovers and loads matching `.srt`, `.vtt`, `.ass`, and `.ssa` subtitles beside videos or inside `Subs/` / `Subtitles/` subfolders (including CJK/Unicode names and `EP01` / `第1集` episode tokens), with manual `Rescan Subtitles` and file-picker support.
- **Netflix-Style User Profiles ("Who's watching?")**: Create, edit, switch, and delete local user profiles with 8 inline-SVG avatar styles, 8 colors, Kids badge, preferred audio language, and per-profile auto-load subtitle toggle. Watch history, Continue Watching, Completed items, and playlists are strictly isolated per profile while sharing the scanned library, thumbnails, and cached metadata. Legacy single-user databases migrate losslessly under a default `Main` profile.
- **Netflix-Style Library Views**: `Home`, `Library` (virtual Anime / TV Shows / Movies showcase with series detail pages, normalized season selection, episode lists, posters & backdrops), `Continue Watching`, `Playlists`, and `Settings` (`General` | `Profiles` | `Folders`), plus inline search by filename, series, or folder.
- **Display & Tags Customization**: Clean poster/card experience by default (technical file info tags hidden unless enabled), accent color themes, card density options, and visibility toggles under **Settings -> General -> Display & Tags**.
- **Hardened Picture-in-Picture (PiP)**: Always-on-top Win32-backed floating PiP with zero-drift physical-pixel dragging under fractional Windows DPI scaling (`125%`, `150%`, `200%`), dual-corner (`nw` / `se`) locked `16:9` resizing, topmost Z-order enforcement, audio track switching, and automatic subtitle display.
- **Background Metadata & Thumbnails**: Extracts duration, resolution, and codec details via bundled `ffprobe`, and generates JPEG thumbnails via bundled `ffmpeg` strictly inside the application's local `userData` directory.
- **Optional Internet Metadata Enrichment**: Optionally identifies movies, TV shows (**TMDB**), and anime (**AniList**) from folder hierarchies and filenames using confidence scoring, caching all metadata and artwork locally while remaining strictly offline during normal playback.
- **Security**: Electron `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, narrow allowlisted IPC via `contextBridge`, API keys stored strictly in the main-process SQLite database, and `PathGuard` directory containment.

## Keyboard Shortcuts (Player)

| Shortcut | Action |
|---|---|
| `Space` / `K` | Play / Pause |
| `Left` / `J` | Seek backward 10 seconds |
| `Right` / `L` | Seek forward 10 seconds |
| `Up` / `Down` | Volume +5% / -5% |
| `M` | Mute / Unmute |
| `F` or Double-click | Toggle Fullscreen (exits PiP when in PiP mode) |
| `N` / `P` | Next / Previous video |
| `R` | Restart from beginning |
| `A` | Cycle audio tracks |
| `C` | Cycle subtitles (Off / Embedded / External SRT, VTT, ASS, SSA) |
| `I` | Toggle Picture-in-Picture mode (with subtitles on) |
| `[` / `]` | Decrease / Increase playback speed |
| `Escape` | Close menu, exit PiP, exit fullscreen, or return to library |

## Building from Source

See [BUILD.md](BUILD.md) for prerequisites, staging bundled `ffmpeg`/`ffprobe`/`libVLC` binaries, running the Vitest suite, and packaging the Windows installer (`My Videos-Setup-1.3.1-win-x64.exe`) and portable executable (`My Videos-Portable-1.3.1-win-x64.exe`).

```powershell
npm install
npm run stage:deps
npm run build
npm test
npm run dist:win
```

## Optional Metadata Enrichment & API Terms

Metadata enrichment is strictly opt-in (triggered from **Settings -> General -> Metadata Enrichment** or a video's detail dialog) and is never called during normal playback:

- **TMDB (Movies & TV Shows)**: Uses the TMDB v3 API (`https://api.themoviedb.org/3`). Enter a personal TMDB API key at **Settings -> General -> Metadata Enrichment -> TMDB API Key**. Keys are persisted solely in the local SQLite database inside the main process and never sent back to the renderer UI. Usage must comply with TMDB's API Terms of Use; *this product uses the TMDB API but is not endorsed or certified by TMDB*.
- **AniList (Anime)**: Uses the public AniList GraphQL API (`https://graphql.anilist.co`), which does not require an API key for standard search/read queries and is automatically rate-limited by the client. Usage must comply with AniList API rate limits and attribution (`Anime metadata provided by AniList`).

## License

MIT — see [LICENSE](LICENSE).
