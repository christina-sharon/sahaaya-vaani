import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTamil } from '../src/engine/lexicon.js';
import { checkRedFlags } from '../src/engine/redflags.js';
import { getFirstQuestion, getNextQuestion } from '../src/engine/questions.js';
import { parseAnswerWithProviders, detectDisagreement } from '../src/engine/parse.js';
import { geminiExtractionSchema, geminiSoapSchema } from '../src/providers/gemini.js';
import { sessions } from '../src/routes/session.js';

test('lexicon parser: parses மூணு நாளா காய்ச்சல் இருக்கு', () => {
  const result = parseTamil('மூணு நாளா காய்ச்சல் இருக்கு.');
  assert.equal(result.status, 'understood');
  assert.equal(result.duration?.amount, 3);
  assert.equal(result.duration?.unit, 'days');
  assert.ok(result.symptoms.includes('fever'));
  assert.ok(result.colloquial.some(c => c.phrase === 'மூணு நாளா'));
  assert.ok(result.literalGloss.includes('3 days-since'));
});

test('lexicon parser: keeps unknown as unknown and flags ambiguous loan words', () => {
  const unknown = parseTamil('ம்ம்');
  assert.equal(unknown.status, 'unknown');

  const gasResult = parseTamil('வயித்துல gas இருக்கு');
  assert.equal(gasResult.status, 'understood');
  assert.ok(gasResult.flags.some(f => f.type === 'ambiguous' && f.word === 'gas'));
});

test('red-flag detector: detects chest pain and breathlessness', () => {
  const hit = checkRedFlags('திடீரா நெஞ்சு வலி இருக்கு');
  assert.equal(hit.detected, true);
  assert.ok(hit.flags.some(f => f.id === 'rf_chest_pain'));

  const safe = checkRedFlags('மூணு நாளா காய்ச்சல் இருக்கு');
  assert.equal(safe.detected, false);
  assert.equal(safe.flags.length, 0);
});

test('question engine: branches by symptom and enforces 12-question cap', () => {
  const first = getFirstQuestion();
  assert.equal(first.id, 'consent');

  const session = {
    answers: {
      consent: { value: 'yes' },
      chief_complaint: { value: 'fever' },
      symptom_selection: { value: ['fever', 'cough', 'chest_pain'] },
    },
    confirmedSymptoms: ['fever', 'cough', 'chest_pain'],
    patientSex: 'female',
    patientAgeBand: 'adult',
    redFlagTriggered: false,
  };

  let count = 0;
  while (count < 20) {
    const next = getNextQuestion(session);
    if (next.isReadback || !next.question) {
      assert.equal(next.isReadback, true);
      break;
    }
    session.answers[next.question.id] = { value: 'test' };
    count++;
  }

  assert.ok(count <= 12, `Expected <= 12 follow-up questions, got ${count}`);
});

test('question engine: skips pregnancy question unless adult female', () => {
  const maleSession = {
    answers: {
      consent: { value: 'yes' },
      chief_complaint: { value: 'fever' },
      symptom_selection: { value: ['other'] },
      safety_allergies: { value: 'no' },
      safety_medicines: { value: 'no' },
      safety_conditions: { value: 'no' },
    },
    confirmedSymptoms: ['other'],
    patientSex: 'male',
    patientAgeBand: 'adult',
    redFlagTriggered: false,
  };

  const next = getNextQuestion(maleSession);
  assert.notEqual(next.question?.id, 'safety_pregnancy');
});

test('session store: Map supports expiry tracking via createdAt', () => {
  assert.ok(sessions instanceof Map);
  const now = Date.now();
  const expiredTs = now - 3 * 60 * 60 * 1000;
  sessions.set('TEST01', { id: 'TEST01', createdAt: expiredTs });
  const stored = sessions.get('TEST01');
  assert.ok(now - stored.createdAt > 2 * 60 * 60 * 1000);
  sessions.delete('TEST01');
});

test('P1 pipeline: keyless fallback and red-flag short-circuit', async () => {
  const redFlagRes = await parseAnswerWithProviders('நெஞ்சு வலி இருக்கு', { id: 'chief_complaint' });
  assert.equal(redFlagRes.redFlags.detected, true);
  assert.equal(redFlagRes.parsed.provider, 'local');

  const normalRes = await parseAnswerWithProviders('மூணு நாளா காய்ச்சல் இருக்கு.', { id: 'chief_complaint' });
  assert.equal(normalRes.redFlags.detected, false);
  assert.equal(normalRes.parsed.status, 'understood');
});

test('P1 schemas and disagreement detection', () => {
  const validExtract = geminiExtractionSchema.safeParse({
    symptoms: [{ name: 'fever', tamil: 'காய்ச்சல்' }],
    duration: { amount: 5, unit: 'days' },
  });
  assert.equal(validExtract.success, true);

  const validSoap = geminiSoapSchema.safeParse({
    subjective: {
      chiefComplaint: 'Fever',
      sources: [{ fact: 'Fever for 3 days', questionId: 'chief_complaint' }],
    },
  });
  assert.equal(validSoap.success, true);

  const mismatch = detectDisagreement(
    { duration: { amount: 3, unit: 'days' }, severity: 5 },
    { duration: { amount: 5, unit: 'days' }, severity: 5 }
  );
  assert.ok(mismatch && mismatch.includes('Duration mismatch'));
});
