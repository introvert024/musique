import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './createApp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = createApp();
const PORT = Number(process.env.PORT) || 3001;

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
