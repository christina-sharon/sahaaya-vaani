import { parseTamil } from './lexicon.js';
import { checkRedFlags } from './redflags.js';
import { translateWithBhashini } from '../providers/bhashini.js';
import { extractWithGemini, translateWithGeminiFallback } from '../providers/gemini.js';

/**
 * Synchronous P0 parser: red-flag detection first, then local lexicon parsing.
 * @param {string} transcript - Raw Tamil transcript
 * @param {object} question - The current question object
 * @returns {{ parsed: object, redFlags: object }}
 */
export function parseAnswer(transcript, question) {
  const redFlags = checkRedFlags(transcript);
  const context = {
    questionId: question?.id,
    inputType: question?.inputType,
    options: question?.options,
  };
  const parsed = parseTamil(transcript, context);
  return { parsed, redFlags };
}

/**
 * P1-capable async parser:
 * 1. Deterministic red-flag detection BEFORE any AI call.
 * 2. Local lexicon parser baseline.
 * 3. BHASHINI (primary) or Gemini fallback translation if keys exist.
 * 4. Gemini structured extraction (with Zod + 1 retry) + disagreement check.
 */
export async function parseAnswerWithProviders(transcript, question) {
  const { parsed: localParsed, redFlags } = parseAnswer(transcript, question);

  // Stop immediately on red flag — never call external AI before red-flag stop
  if (redFlags.detected || !transcript || !transcript.trim()) {
    return { parsed: { ...localParsed, provider: 'local' }, redFlags };
  }

  const bhashiniUserId = process.env.BHASHINI_USER_ID;
  const bhashiniKey = process.env.BHASHINI_ULCA_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiModel = process.env.GEMINI_MODEL;
  const preferredTranslator = process.env.TRANSLATION_PROVIDER || 'bhashini';

  const hasBhashini = !!(bhashiniUserId && bhashiniKey);
  const hasGemini = !!(geminiKey && geminiModel);

  // Keyless mode: return local parser immediately
  if (!hasBhashini && !hasGemini) {
    return { parsed: { ...localParsed, provider: 'local' }, redFlags };
  }

  let translatedEnglish = '';
  let translationProvider = 'local';
  let translationError = null;

  // Step 2: Translation (BHASHINI primary, Gemini labelled fallback)
  if (preferredTranslator === 'bhashini' && hasBhashini) {
    try {
      translatedEnglish = await translateWithBhashini({
        text: transcript,
        sourceLang: 'ta',
        targetLang: 'en',
        userId: bhashiniUserId,
        ulcaApiKey: bhashiniKey,
      });
      translationProvider = 'bhashini';
    } catch (err) {
      translationError = err.message;
    }
  }

  if (!translatedEnglish && hasGemini) {
    try {
      translatedEnglish = await translateWithGeminiFallback({
        text: transcript,
        sourceLang: 'ta',
        targetLang: 'en',
        apiKey: geminiKey,
        model: geminiModel,
      });
      translationProvider = 'gemini_fallback';
    } catch (err) {
      translationError = translationError || err.message;
    }
  }

  // Step 3: Gemini structured extraction (receives original Tamil + BHASHINI English)
  let geminiData = null;
  let disagreement = null;

  if (hasGemini) {
    try {
      geminiData = await extractWithGemini({
        originalTamil: transcript,
        bhashiniEnglish: translatedEnglish,
        questionEnglish: question?.english || '',
        apiKey: geminiKey,
        model: geminiModel,
      });

      disagreement = detectDisagreement(localParsed, geminiData);
    } catch {
      // Fall back silently to local parser
      geminiData = null;
    }
  }

  const mergedEnglish =
    translatedEnglish ||
    localParsed.english ||
    (geminiData?.symptoms?.map(s => s.name).join(', ') || '');

  const mergedStatus =
    geminiData && (geminiData.symptoms.length > 0 || geminiData.duration || geminiData.onset || geminiData.severity !== null)
      ? 'understood'
      : localParsed.status;

  const mergedFlags = [...(localParsed.flags || [])];
  if (translationError && !translatedEnglish) {
    mergedFlags.push({ type: 'translation_unavailable', word: 'translation', meanings: [translationError] });
  }
  if (geminiData?.translationDiscrepancies?.length) {
    mergedFlags.push({
      type: 'discrepancy',
      word: 'translation',
      meanings: geminiData.translationDiscrepancies,
    });
  }

  return {
    parsed: {
      ...localParsed,
      english: mergedEnglish,
      status: mergedStatus,
      flags: mergedFlags,
      provider: geminiData ? 'gemini' : translationProvider,
      translationProvider,
      geminiExtraction: geminiData || undefined,
      disagreement: disagreement || undefined,
    },
    redFlags,
  };
}

/**
 * Compare local lexicon parser vs Gemini extraction for disagreements.
 */
export function detectDisagreement(localParsed, geminiData) {
  if (!localParsed || !geminiData) return null;
  const reasons = [];

  if (
    localParsed.duration &&
    geminiData.duration &&
    localParsed.duration.amount &&
    geminiData.duration.amount &&
    localParsed.duration.amount !== geminiData.duration.amount
  ) {
    reasons.push(
      `Duration mismatch: local=${localParsed.duration.amount} ${localParsed.duration.unit}, Gemini=${geminiData.duration.amount} ${geminiData.duration.unit}`
    );
  }

  if (
    localParsed.severity !== null &&
    localParsed.severity !== undefined &&
    geminiData.severity !== null &&
    geminiData.severity !== undefined &&
    localParsed.severity !== geminiData.severity
  ) {
    reasons.push(`Severity mismatch: local=${localParsed.severity}, Gemini=${geminiData.severity}`);
  }

  return reasons.length > 0 ? reasons.join('; ') : null;
}
