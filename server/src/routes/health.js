import { Router } from 'express';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

router.get('/capabilities', (_req, res) => {
  const hasGeminiKey = !!process.env.GEMINI_API_KEY;
  const geminiModel = process.env.GEMINI_MODEL || null;
  res.json({
    wispr: !!process.env.WISPR_API_KEY,
    gemini: !!(hasGeminiKey && geminiModel),
    geminiModel: geminiModel || 'model not set',
    geminiStatus: !hasGeminiKey ? 'key not set' : !geminiModel ? 'model not set' : 'active',
    googleTts: !!process.env.GOOGLE_TTS_API_KEY,
    bhashini: !!(process.env.BHASHINI_USER_ID && process.env.BHASHINI_ULCA_API_KEY),
    translationProvider: process.env.TRANSLATION_PROVIDER || 'bhashini',
  });
});

export default router;
