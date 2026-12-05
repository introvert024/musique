# Musique

**Musique** is a YouTube Music web player designed around a **split-screen workspace**, **strictly manual personal queues**, **Google Account sign-in**, and **multi-display video/artwork playback**.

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
  - **Dedicated Display (`/display`)**: Open a dedicated second-screen / detached display window synced via `BroadcastChannel`, with selectable audio routing (`Audio Here` vs. `Audio in Main App`) and fullscreen toggle.

- **Google Account Sign-In & Personal Playlists**
  - Sign in with Google OAuth 2.0 (`Google Identity Services`) to keep queues scoped per Google account profile.
  - Optionally connect your Google YouTube library (`youtube.readonly`) to import your own YouTube playlists directly into a strict manual Musique queue.

- **Multiple Ways to Create & Manage Personal Queues**
  1. Search **YT Music** or **YT Videos** and use `Play`, `Next`, or `+ Queue`.
  2. Use **Multi-Select** in search results to batch-add songs or create a brand-new named queue.
  3. Paste **YouTube / YT Music URLs**, **Playlist URLs** (`list=...`), or a **multi-line list** of links or `"Artist - Song"` names.
  4. Save, load, append, export, and import named queues as JSON.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend / Serverless**: Express (`server/` for local dev & production, `api/index.ts` + `vercel.json` for Vercel) + `ytmusic-api` + `yt-search`
- **Auth**: Google Identity Services OAuth 2.0
- **Testing**: Vitest

## Getting Started

```bash
npm install
npm run dev
```

- Web App: `http://localhost:5173`
- API Server: `http://localhost:3001`
- Dedicated Display route: `http://localhost:5173/display`

### Google Sign-In Configuration

Set your Google OAuth 2.0 Web Client ID in `.env` (or in Vercel Project Settings -> Environment Variables):

```env
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
# Optional build-time variant:
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

Add your local URL (`http://localhost:5173`, `http://localhost:3001`) and Vercel production URL (`https://<your-app>.vercel.app`) under **Authorized JavaScript origins** in Google Cloud Console.

### Production Build & Vercel Hosting

```bash
npm run build
npm start
```

For Vercel, [vercel.json](vercel.json) configures `vite build`, static output `dist/`, SPA rewrites, and serverless Express routing at [api/index.ts](api/index.ts).

### Running Tests & Typecheck

```bash
npm test
npm run typecheck
```
