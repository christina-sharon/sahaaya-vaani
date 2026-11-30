/**
 * Google Cloud TTS provider (P1).
 * Keyless mode uses pre-generated MP3s or browser speechSynthesis.
 */

const TTS_API_URL = 'https://texttospeech.googleapis.com/v1/text:synthesize';
const VOICES_API_URL = 'https://texttospeech.googleapis.com/v1/voices';

/**
 * Synthesize Tamil speech using Google Cloud TTS.
 * @param {string} text - Tamil text to speak
 * @param {string} apiKey - Google TTS API key
 * @param {string} [voiceOverride] - Optional voice name override
 * @returns {Promise<string>} Base64-encoded MP3 audio
 */
export async function synthesizeTamil(text, apiKey, voiceOverride) {
  if (!apiKey) throw new Error('GOOGLE_TTS_API_KEY not set');

  const voiceName = voiceOverride || await selectBestVoice(apiKey);

  const response = await fetch(`${TTS_API_URL}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text },
      voice: {
        languageCode: 'ta-IN',
        name: voiceName,
      },
      audioConfig: {
        audioEncoding: 'MP3',
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Google TTS API error: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  return data.audioContent;
}

/**
 * Select the best Tamil voice, preferring Chirp3-HD.
 */
async function selectBestVoice(apiKey) {
  try {
    const response = await fetch(`${VOICES_API_URL}?languageCode=ta-IN&key=${apiKey}`);
    if (!response.ok) return 'ta-IN-Standard-A';

    const data = await response.json();
    const voices = data.voices || [];
    const chirp = voices.find(v => v.name && v.name.includes('Chirp3-HD'));
    if (chirp) return chirp.name;
    return voices[0]?.name || 'ta-IN-Standard-A';
  } catch {
    return 'ta-IN-Standard-A';
  }
}
