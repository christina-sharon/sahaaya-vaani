import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dataDir = join(__dirname, '..', '..', 'data');

const lexiconData = JSON.parse(readFileSync(join(dataDir, 'lexicon.json'), 'utf-8'));
const colloquialData = JSON.parse(readFileSync(join(dataDir, 'colloquial.json'), 'utf-8'));

/**
 * Local lexicon parser — demo-grade, not clinical.
 * Deterministic, closed-vocabulary parser for Tamil patient answers.
 */

/**
 * Parse a Tamil transcript and extract structured information.
 * @param {string} text - Tamil transcript text
 * @param {object} context - Current question context { questionId, inputType, options }
 * @returns {object} Parsed result
 */
export function parseTamil(text, context = {}) {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return makeResult({ status: 'unknown', originalTamil: text || '' });
  }

  const normalized = text.trim().toLowerCase();
  const originalTamil = text.trim();
  const colloquial = detectColloquial(originalTamil);

  // Try yes/no detection when question expects yesno or text is short
  const yesNo = detectYesNo(normalized);
  if (yesNo && (context.inputType === 'yesno' || normalized.split(/\s+/).length <= 2)) {
    return makeResult({
      value: yesNo,
      status: 'understood',
      confidence: 0.9,
      originalTamil,
      english: yesNo === 'yes' ? 'Yes' : 'No',
      literalGloss: yesNo === 'yes' ? 'yes (affirmative)' : 'no (negative)',
      colloquial,
    });
  }

  // Try number extraction (for severity scales, number inputs)
  const number = extractNumber(normalized);
  if (number !== null && context.inputType === 'number') {
    return makeResult({
      value: number,
      status: 'understood',
      confidence: 0.9,
      originalTamil,
      english: `${number}/10`,
      literalGloss: String(number),
      severity: number >= 1 && number <= 10 ? number : null,
      colloquial,
    });
  }

  // Choice matching
  if (context.inputType === 'choice' && context.options) {
    const choiceMatch = matchChoice(normalized, context.options);
    if (choiceMatch) {
      return makeResult({
        value: choiceMatch.value,
        status: 'understood',
        confidence: 0.9,
        originalTamil,
        english: choiceMatch.english,
        literalGloss: choiceMatch.english,
        colloquial,
      });
    }
  }

  // Extract all structured entities together
  const duration = extractDuration(normalized);
  const symptoms = detectSymptoms(normalized);
  const loanWords = detectLoanWords(normalized);
  const onset = detectOnset(normalized);
  const severity = detectSeverity(normalized);

  const flags = [];
  const parts = [];

  if (symptoms.length > 0) {
    parts.push(...symptoms.map(s => s.english));
  }
  if (loanWords.length > 0) {
    parts.push(...loanWords.map(l => l.english));
    loanWords.filter(l => l.ambiguous).forEach(l => {
      flags.push({ type: 'ambiguous', word: l.word, meanings: l.meanings });
    });
  }
  if (duration) {
    parts.push(`${duration.amount} ${duration.unit}`);
  }
  if (onset) {
    parts.push(onset.english);
  }
  if (severity) {
    parts.push(`severity: ${severity.english} (${severity.value}/10)`);
  }

  const hasInfo = symptoms.length > 0 || loanWords.length > 0 || duration !== null || onset !== null || severity !== null || number !== null;
  const status = hasInfo ? 'understood' : (normalized.length > 2 ? 'unsure' : 'unknown');
  const confidence = hasInfo ? (symptoms.length > 0 || duration ? 0.85 : 0.7) : 0.3;

  return makeResult({
    value: parts.length > 0 ? parts.join(', ') : (number !== null ? number : originalTamil),
    status,
    confidence,
    flags,
    originalTamil,
    english: parts.length > 0 ? parts.join(', ') : '',
    literalGloss: buildLiteralGloss(normalized, symptoms, duration, onset, loanWords),
    transliteration: '',
    colloquial,
    symptoms: symptoms.map(s => s.english),
    duration,
    onset: onset ? onset.english : null,
    severity: severity ? severity.value : null,
  });
}

function makeResult(overrides) {
  return {
    value: '',
    status: 'unknown',
    confidence: 0,
    flags: [],
    originalTamil: '',
    english: '',
    literalGloss: '',
    transliteration: '',
    colloquial: [],
    ...overrides,
  };
}

function detectYesNo(text) {
  for (const [word, val] of Object.entries(lexiconData.yesNo)) {
    if (text.includes(word)) return val;
  }
  return null;
}

function extractNumber(text) {
  for (const [word, num] of Object.entries(lexiconData.numbers)) {
    if (text.includes(word)) return num;
  }
  const digitMatch = text.match(/\d+/);
  if (digitMatch) return parseInt(digitMatch[0], 10);
  return null;
}

function extractDuration(text) {
  const number = extractNumber(text);
  if (number === null) return null;

  for (const [word, unit] of Object.entries(lexiconData.durationUnits)) {
    if (text.includes(word)) {
      return { amount: number, unit };
    }
  }
  return null;
}

function detectSymptoms(text) {
  const found = [];
  for (const [word, info] of Object.entries(lexiconData.symptoms)) {
    if (text.includes(word)) {
      found.push({ tamil: word, english: info.english, literal: info.literal });
    }
  }
  return found;
}

function detectLoanWords(text) {
  const found = [];
  const lower = text.toLowerCase();
  for (const [word, info] of Object.entries(lexiconData.loanWords)) {
    if (lower.includes(word.toLowerCase())) {
      found.push({
        word,
        english: info.english,
        literal: info.literal,
        ambiguous: info.ambiguous || false,
        meanings: info.meanings || [],
      });
    }
  }
  return found;
}

function detectOnset(text) {
  for (const [word, english] of Object.entries(lexiconData.onset)) {
    if (text.includes(word)) {
      return { tamil: word, english };
    }
  }
  return null;
}

function detectSeverity(text) {
  for (const [word, info] of Object.entries(lexiconData.severity)) {
    if (text.includes(word)) {
      return { tamil: word, value: info.value, english: info.english };
    }
  }
  const num = extractNumber(text);
  if (num !== null && num >= 1 && num <= 10) {
    return { value: num, english: `${num}/10` };
  }
  return null;
}

function detectColloquial(text) {
  const found = [];
  for (const entry of colloquialData) {
    if (text.includes(entry.phrase)) {
      found.push({
        phrase: entry.phrase,
        literal: entry.literal,
        meaning: entry.meaning,
      });
    }
  }
  return found;
}

function matchChoice(text, options) {
  for (const opt of options) {
    if (text.includes(opt.tamil) || text.includes(opt.value) || text.toLowerCase().includes(opt.english.toLowerCase())) {
      return opt;
    }
  }
  return null;
}

function buildLiteralGloss(text, symptoms, duration, onset, loanWords = []) {
  const parts = [];
  if (duration) parts.push(`${duration.amount} ${duration.unit}-since`);
  if (symptoms.length > 0) parts.push(symptoms.map(s => s.literal).join(', '));
  if (loanWords.length > 0) parts.push(loanWords.map(l => l.literal).join(', '));
  if (onset) parts.push(onset.english);
  for (const [word, gloss] of Object.entries(lexiconData.existenceVerbs)) {
    if (text.includes(word)) {
      parts.push(gloss);
      break;
    }
  }
  return parts.join(' ') || '';
}
