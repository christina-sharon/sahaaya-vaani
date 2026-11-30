/**
 * Wispr Flow speech-to-text provider (P1).
 * Keyless mode uses browser SpeechRecognition instead.
 */

const WISPR_API_URL = 'https://platform-api.wisprflow.ai/api/v1/dash/api';

/**
 * Transcribe audio using Wispr Flow.
 * @param {string} base64Audio - Base64-encoded 16kHz mono PCM16 WAV
 * @param {string} apiKey - Wispr API key
 * @returns {Promise<{ text: string, language: string }>}
 */
export async function transcribeWithFlow(base64Audio, apiKey) {
  if (!apiKey) {
    throw new Error('WISPR_API_KEY not set');
  }

  const response = await fetch(WISPR_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      audio: base64Audio,
      language: ['ta'],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Wispr Flow API error: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  return {
    text: data.text || '',
    language: data.detected_language || 'ta',
  };
}
