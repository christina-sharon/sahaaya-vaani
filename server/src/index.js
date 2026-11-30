import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import healthRoutes from './routes/health.js';
import sessionRoutes from './routes/session.js';
import sttRoutes from './routes/stt.js';
import ttsRoutes from './routes/tts.js';
import { rateLimit } from './middleware/ratelimit.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

// Middleware
app.use(express.json({ limit: '25mb' })); // 25MB for audio uploads
app.use(rateLimit);

// Set timeouts
app.use((req, res, next) => {
  // Skip timeout for SSE
  if (req.path.endsWith('/events')) return next();
  req.setTimeout(30_000);
  res.setTimeout(30_000);
  next();
});

// API routes
app.use('/api', healthRoutes);
app.use('/api', sessionRoutes);
app.use('/api', sttRoutes);
app.use('/api', ttsRoutes);

// Serve static client files
const clientDistPath = join(__dirname, '..', '..', 'client', 'dist');
app.use(express.static(clientDistPath));

// SPA fallback: serve index.html for all non-API, non-static routes
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(join(clientDistPath, 'index.html'));
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Sahaaya Vaani server running on http://0.0.0.0:${PORT}`);
  console.log(`Capabilities:`, {
    wispr: !!process.env.WISPR_API_KEY,
    gemini: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL),
    googleTts: !!process.env.GOOGLE_TTS_API_KEY,
    bhashini: !!(process.env.BHASHINI_USER_ID && process.env.BHASHINI_ULCA_API_KEY),
  });
});

export default app;
