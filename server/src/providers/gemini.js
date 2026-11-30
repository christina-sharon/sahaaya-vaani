import { z } from 'zod';

/**
 * Gemini provider (P1).
 * Structured extraction, SOAP (S) note generation, and labelled translation fallback.
 * Keyless mode uses the local lexicon parser instead.
 */

export const geminiExtractionSchema = z.object({
  symptoms: z.array(z.object({ name: z.string(), tamil: z.string().optional().default('') })).default([]),
  duration: z.object({
    amount: z.number().nullable().default(null),
    unit: z.string().default(''),
  }).nullable().optional(),
  onset: z.string().nullable().optional().default(''),
  severity: z.number().nullable().optional().default(null),
  associatedSymptoms: z.array(z.string()).default([]),
  medicines: z.array(z.string()).default([]),
  allergies: z.array(z.string()).default([]),
  uncertainTerms: z.array(z.string()).default([]),
  translationDiscrepancies: z.array(z.string()).default([]),
});

export const geminiSoapSchema = z.object({
  subjective: z.object({
    chiefComplaint: z.string().default(''),
    hpi: z.string().default(''),
    reviewOfSystems: z.string().default(''),
    pastHistory: z.string().default(''),
    medications: z.string().default(''),
    allergies: z.string().default(''),
    sources: z.array(z.object({
      fact: z.string(),
      questionId: z.string(),
    })).default([]),
  }),
});

const MEDICAL_GLOSSARY = `Tamil Medical Glossary:
- காய்ச்சல் (kaaychal) = fever
- இருமல் (irumal) = cough
- சளி (sali) = cold / phlegm / mucus
- நெஞ்சு வலி (nenju vali) = chest pain
- மூச்சு திணறல் (moochu thinaral) = breathlessness
- வயிற்று வலி / வயித்து வலி = abdominal pain
- தலைவலி (thalaivali) = headache
- தலைச்சுற்றல் = dizziness
- வாந்தி = vomiting
- குமட்டல் = nausea
- பேதி / வயிற்றுப்போக்கு = diarrhea
- குளிர் நடுக்கம் = chills / rigors
- மூணு நாளா = for 3 days (colloquial)
- gas = gastric/acidity OR flatulence (ambiguous)`;

async function callGeminiJson(prompt, apiKey, model) {
  if (!apiKey) throw new Error('GEMINI_API_KEY not set');
  if (!model) throw new Error('GEMINI_MODEL not set');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Gemini API error: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return JSON.parse(text);
}

/**
 * Extract structured data from a patient answer using Gemini, with Zod validation and 1 retry.
 */
export async function extractWithGemini({ originalTamil, bhashiniEnglish, questionEnglish, apiKey, model }) {
  const prompt = buildExtractionPrompt(originalTamil, bhashiniEnglish, questionEnglish);

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callGeminiJson(prompt, apiKey, model);
      const validated = geminiExtractionSchema.safeParse(raw);
      if (validated.success) {
        return validated.data;
      }
      lastError = new Error('Gemini extraction failed schema validation');
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Gemini extraction failed');
}

/**
 * Generate SOAP S (Subjective) note using Gemini, with Zod validation and 1 retry.
 */
export async function generateSOAPNote({ answers, apiKey, model }) {
  const prompt = buildSOAPPrompt(answers);

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callGeminiJson(prompt, apiKey, model);
      const validated = geminiSoapSchema.safeParse(raw);
      if (validated.success) {
        return validated.data;
      }
      lastError = new Error('Gemini SOAP note failed schema validation');
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Gemini SOAP generation failed');
}

/**
 * Labelled translation fallback when BHASHINI is unavailable.
 */
export async function translateWithGeminiFallback({ text, sourceLang, targetLang, apiKey, model }) {
  const prompt = `Translate the following ${sourceLang === 'ta' ? 'Tamil' : 'English'} medical communication text to ${targetLang === 'ta' ? 'plain, respectful Tamil' : 'clear English'}.
Do not add medical advice or extra facts.
Text: ${text}
Return JSON: { "translatedText": "" }`;

  const raw = await callGeminiJson(prompt, apiKey, model);
  if (!raw || typeof raw.translatedText !== 'string' || !raw.translatedText.trim()) {
    throw new Error('Gemini translation fallback returned empty text');
  }
  return raw.translatedText.trim();
}

/**
 * Compare original English explanation with back-translated English to flag differences.
 */
export async function compareTranslationsWithGemini({ originalEnglish, backTranslatedEnglish, apiKey, model }) {
  const prompt = `Compare the doctor's original English instructions with the back-translated English from Tamil.
List any clinically meaningful differences or omissions. If they match well, return an empty array.
Original English: ${originalEnglish}
Back-translated English: ${backTranslatedEnglish}
Return JSON: { "differences": ["string"] }`;

  const raw = await callGeminiJson(prompt, apiKey, model);
  return Array.isArray(raw?.differences) ? raw.differences : [];
}

function buildExtractionPrompt(originalTamil, bhashiniEnglish, questionEnglish) {
  return `You are a medical transcription assistant. Extract structured data from a Tamil patient's answer.

RULES:
- Never diagnose, advise treatment, or fill missing medication details.
- Never invent symptoms not explicitly mentioned.
- Preserve the original Tamil phrase exactly.
- If uncertain or if Tamil and English translation disagree, list in "uncertainTerms" or "translationDiscrepancies".

${MEDICAL_GLOSSARY}

Question asked: ${questionEnglish}
Original Tamil: ${originalTamil}
English translation (BHASHINI): ${bhashiniEnglish || '(unavailable)'}

Return JSON matching this exact schema:
{
  "symptoms": [{"name": "string", "tamil": "string"}],
  "duration": {"amount": 3, "unit": "days"} | null,
  "onset": "string",
  "severity": 5 | null,
  "associatedSymptoms": ["string"],
  "medicines": ["string"],
  "allergies": ["string"],
  "uncertainTerms": ["string"],
  "translationDiscrepancies": ["string"]
}`;
}

function buildSOAPPrompt(answers) {
  const answerList = Object.entries(answers)
    .filter(([id]) => id !== 'consent')
    .map(([id, ans]) => `- ${id}: Tamil="${ans.originalTamil || ''}" English="${ans.english || ans.value}" Status=${ans.confirmationStatus || 'not_confirmed'}`)
    .join('\n');

  return `Generate the Subjective (S) section of a SOAP note from these patient answers.

RULES:
- Use only information explicitly provided. Never invent symptoms or diagnoses.
- Link every clinical fact to its source question ID in "sources".
- O, A, and P sections are doctor-entered only. Do not fill them.

Patient answers:
${answerList}

Return JSON matching this exact schema:
{
  "subjective": {
    "chiefComplaint": "string",
    "hpi": "string",
    "reviewOfSystems": "string",
    "pastHistory": "string",
    "medications": "string",
    "allergies": "string",
    "sources": [{"fact": "string", "questionId": "string"}]
  }
}`;
}
