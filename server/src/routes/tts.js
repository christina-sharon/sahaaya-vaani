import { Router } from 'express';
import { synthesizeTamil } from '../providers/tts.js';

const router = Router();

/** POST /api/tts - Text-to-speech proxy */
router.post('/tts', async (req, res) => {
  const apiKey = process.env.GOOGLE_TTS_API_KEY;
  if (!apiKey) {
    return res.status(400).json({
      error: 'key_not_set',
      message: 'GOOGLE_TTS_API_KEY not set. Use browser speechSynthesis or pre-generated audio.',
      provider: 'none',
    });
  }

  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ error: 'Missing text' });
  }

  try {
    const voiceOverride = process.env.GOOGLE_TTS_VOICE || undefined;
    const audioContent = await synthesizeTamil(text, apiKey, voiceOverride);
    res.json({ audioContent, provider: 'google_tts' });
  } catch (err) {
    res.status(502).json({
      error: 'tts_failed',
      message: err.message,
      provider: 'google_tts',
    });
  }
});

export default router;
