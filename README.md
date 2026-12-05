# Musique

**Musique** is a YouTube Music web player designed around a **split-screen workspace**, **strictly manual personal queues**, and **multi-display video/artwork playback**.

Unlike YouTube Music's default autoplay radio, **Musique never inserts random or algorithmically suggested tracks** into your queue. Only the songs you explicitly search for, paste, or import will ever play.

## Features

- **Split-Screen Main Workspace (Resizable)**
  - **Left Pane — Song Search**: Search YouTube Music songs, YouTube music videos, or paste URLs / playlist links / multi-line song lists (`Link / Batch`).
  - **Center Stage — Now Playing**: Switch effortlessly between **Video** and **Picture** (YouTube Music cover artwork or YouTube video still), with full transport controls and progress scrubbing.
  - **Right Pane — Personal Music Queue**: Drag-and-drop reordering, one-click move up/down, Play Next, Repeat (`Off` / `All` / `One`), and Shuffle *only* within your personal queue.

- **2 Media Views & Multiple Display Targets**
  - **Video vs. Picture Mode**: Toggle anytime between the live YouTube video and a high-resolution YouTube / YouTube Music cover artwork showcase while audio keeps playing seamlessly.
  - **Split-Screen Stage**: Embedded in the center pane.
  - **Floating Pop-Out Mini-Player**: Detach into a draggable, resizable in-app floating video/picture player with zero iframe reload or audio interruption.
  - **OS Floating Window (Document PiP)**: Pop out into an always-on-top browser-independent floating window (in supported Chromium browsers).
  - **Dedicated Display (`/display`)**: Open a dedicated second-screen / detached display window synced over `BroadcastChannel`, with selectable audio routing (`Audio Here` vs. `Audio in Main App`) and fullscreen toggle.

- **Multiple Ways to Create & Manage Personal Queues**
  1. Search **YT Music** or **YT Videos** and use `Play`, `Next`, or `+ Queue`.
  2. Use **Multi-Select** in search results to batch-add songs or create a brand-new named queue.
  3. Paste **YouTube / YT Music URLs**, **Playlist URLs** (`list=...`), or a **multi-line list** of links or `"Artist - Song"` names.
  4. Save, load, append, export, and import named queues as JSON.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend**: Express + `ytmusic-api` + `yt-search` (zero-config search & metadata resolution; no API key required)
- **Testing**: Vitest

## Getting Started

```bash
npm install
npm run dev
```

- Web App: `http://localhost:5173`
- API Server: `http://localhost:3001`
- Dedicated Display route: `http://localhost:5173/display` (also launchable directly from the main player bar)

### Production Build

```bash
npm run build
npm start
```

Serves both the compiled frontend (`dist/`) and `/api/*` endpoints from Express on port `3001` (or `process.env.PORT`).

### Running Tests & Typecheck

```bash
npm test
npm run typecheck
```
