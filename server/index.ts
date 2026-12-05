import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { youtubeService } from './youtubeService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'musique-api' });
});

app.get('/api/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const mode = req.query.mode === 'video' ? 'video' : 'music';

  if (!q.trim()) {
    res.json({ query: '', mode, results: [] });
    return;
  }

  try {
    const data = await youtubeService.search(q, mode);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search failed';
    res.status(500).json({ error: message });
  }
});

app.get('/api/suggest', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  if (!q.trim()) {
    res.json({ suggestions: [] });
    return;
  }
  const suggestions = await youtubeService.getSuggestions(q);
  res.json({ suggestions });
});

app.get('/api/resolve', async (req, res) => {
  const input = typeof req.query.input === 'string' ? req.query.input : '';
  const includePlaylist = req.query.playlist === '1' || req.query.playlist === 'true';

  if (!input.trim()) {
    res.status(400).json({ error: 'Missing input parameter' });
    return;
  }

  try {
    const data = await youtubeService.resolveInput(input, includePlaylist);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not resolve input';
    res.status(500).json({ error: message });
  }
});

app.post('/api/resolve-batch', async (req, res) => {
  const lines = Array.isArray(req.body?.lines)
    ? req.body.lines.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  if (lines.length === 0) {
    res.status(400).json({ error: 'Provide at least one URL or song query line' });
    return;
  }

  try {
    const data = await youtubeService.resolveBatch(lines);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch resolve failed';
    res.status(500).json({ error: message });
  }
});

// Serve built frontend in production (works from both tsx and compiled dist-server)
const distCandidates = [
  path.resolve(__dirname, '../dist'),
  path.resolve(__dirname, '../../dist'),
];
const distDir = distCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

if (distDir) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Musique API listening on http://localhost:${PORT}`);
});
