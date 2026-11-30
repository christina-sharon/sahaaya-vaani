import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dataDir = join(__dirname, '..', '..', 'data');

const redflags = JSON.parse(readFileSync(join(dataDir, 'redflags.json'), 'utf-8'));

/**
 * Deterministic red-flag detection.
 * Runs locally on every transcript BEFORE any AI call.
 * @param {string} text - The transcript to check (Tamil or mixed)
 * @returns {{ detected: boolean, flags: Array<{ id: string, tamil: string, english: string, transliteration: string }> }}
 */
export function checkRedFlags(text) {
  if (!text || typeof text !== 'string') {
    return { detected: false, flags: [] };
  }

  const normalized = text.toLowerCase().trim();
  const detected = [];

  for (const flag of redflags) {
    for (const keyword of flag.keywords) {
      if (normalized.includes(keyword.toLowerCase())) {
        detected.push({
          id: flag.id,
          tamil: flag.tamil,
          english: flag.english,
          transliteration: flag.transliteration,
          severity: flag.severity,
        });
        break; // Don't double-count same flag
      }
    }
  }

  return {
    detected: detected.length > 0,
    flags: detected,
  };
}
