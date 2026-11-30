/**
 * generate-question-audio.mjs
 * Reads all fixed Tamil question text and generates MP3 audio files
 * using Google Cloud TTS. Run once with GOOGLE_TTS_API_KEY set.
 *
 * Usage: node server/scripts/generate-question-audio.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dataDir = join(__dirname, '..', 'data');
const audioDir = join(__dirname, '..', '..', 'client', 'public', 'audio', 'ta');

const TTS_API_URL = 'https://texttospeech.googleapis.com/v1/text:synthesize';

async function main() {
  const apiKey = process.env.GOOGLE_TTS_API_KEY;
  if (!apiKey) {
    console.error('GOOGLE_TTS_API_KEY not set. Cannot generate audio.');
    process.exit(1);
  }

  // Create output directory
  if (!existsSync(audioDir)) {
    mkdirSync(audioDir, { recursive: true });
  }

  // Load all question files
  const questionFiles = ['common.json', 'fever.json', 'cough.json', 'pain.json', 'safety.json', 'background.json'];
  const allQuestions = [];

  for (const file of questionFiles) {
    const questions = JSON.parse(readFileSync(join(dataDir, 'questions', file), 'utf-8'));
    allQuestions.push(...questions);
  }

  console.log(`Generating audio for ${allQuestions.length} questions...`);
  const voiceName = process.env.GOOGLE_TTS_VOICE || 'ta-IN-Standard-A';

  for (const q of allQuestions) {
    const outFile = join(audioDir, `${q.id}.mp3`);
    if (existsSync(outFile)) {
      console.log(`  Skip ${q.id} (exists)`);
      continue;
    }

    console.log(`  Generating ${q.id}...`);
    try {
      const response = await fetch(`${TTS_API_URL}?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text: q.tamil },
          voice: { languageCode: 'ta-IN', name: voiceName },
          audioConfig: { audioEncoding: 'MP3' },
        }),
      });

      if (!response.ok) {
        console.error(`  Error for ${q.id}: ${response.status}`);
        continue;
      }

      const data = await response.json();
      const buffer = Buffer.from(data.audioContent, 'base64');
      writeFileSync(outFile, buffer);
      console.log(`  Wrote ${outFile}`);
    } catch (err) {
      console.error(`  Error for ${q.id}: ${err.message}`);
    }
  }

  console.log('Done.');
}

main();
