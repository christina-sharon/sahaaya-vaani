import { Router } from 'express';
import { transcribeWithFlow } from '../providers/flow.js';

const router = Router();

/** POST /api/stt - Speech-to-text proxy (keeps API key on server) */
router.post('/stt', async (req, res) => {
  const apiKey = process.env.WISPR_API_KEY;
  if (!apiKey) {
    return res.status(400).json({
      error: 'key_not_set',
      message: 'WISPR_API_KEY not set. Use browser speech recognition.',
      provider: 'none',
    });
  }

  const { audio } = req.body;
  if (!audio) {
    return res.status(400).json({ error: 'Missing audio data' });
  }

  try {
    const result = await transcribeWithFlow(audio, apiKey);
    res.json({ ...result, provider: 'wispr' });
  } catch (err) {
    res.status(502).json({
      error: 'stt_failed',
      message: err.message,
      provider: 'wispr',
    });
  }
});

export default router;
