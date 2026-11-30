import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getFirstQuestion, getNextQuestion, getQuestion, buildReadbackSummary, buildDoctorNote } from '../engine/questions.js';
import { parseAnswerWithProviders } from '../engine/parse.js';
import { generateSOAPNote, translateWithGeminiFallback, compareTranslationsWithGemini } from '../providers/gemini.js';
import { translateWithBhashini } from '../providers/bhashini.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const templatesData = JSON.parse(readFileSync(join(__dirname, '..', '..', 'data', 'templates.json'), 'utf-8'));

const router = Router();

/** In-memory session store */
const sessions = new Map();

/** Session expiry: 2 hours */
const SESSION_TTL = 2 * 60 * 60 * 1000;

/** Cleanup expired sessions every 5 minutes */
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.createdAt > SESSION_TTL) {
      sessions.delete(id);
    }
  }
}, 5 * 60 * 1000).unref();

// --- Validation schemas ---
const createSessionSchema = z.object({
  patientLanguage: z.string().default('ta'),
  doctorLanguage: z.string().default('en'),
  ageBand: z.enum(['child', 'adult', 'elderly']).default('adult'),
  sex: z.enum(['female', 'male', 'prefer_not_to_say']).default('prefer_not_to_say'),
});

const answerSchema = z.object({
  questionId: z.string(),
  transcript: z.string().optional(),
  value: z.any().optional(),
  inputType: z.string().optional(),
  audioClip: z.string().optional(),
  declined: z.boolean().optional(),
  forceNotUnderstood: z.boolean().optional(),
});

const readbackConfirmSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    status: z.enum(['patient_confirmed', 'patient_corrected', 'not_confirmed']),
    correctedValue: z.string().optional(),
    correctedTamil: z.string().optional(),
  })),
});

const assessmentSchema = z.object({
  vitals: z.string().optional(),
  examFindings: z.string().optional(),
  diagnosis: z.string().optional(),
  plan: z.string().optional(),
});

const explanationDraftSchema = z.object({
  templateId: z.string().optional(),
  freeText: z.string().optional(),
  medicines: z.array(z.object({
    name: z.string(),
    dose: z.string(),
    frequency: z.string(),
    duration: z.string(),
  })).optional(),
  followUp: z.string().optional(),
  returnIf: z.string().optional(),
});

const FREQ_TAMIL = {
  'Once daily (morning)': 'தினமும் காலை ஒரு முறை',
  'Once daily (night)': 'தினமும் இரவு ஒரு முறை',
  'Twice daily (morning & night)': 'தினமும் காலை, இரவு இரு முறை',
  'Three times daily': 'தினமும் மூன்று முறை',
  'As needed for fever/pain': 'காய்ச்சல் / வலி இருக்கும்போது மட்டும்',
};

const DURATION_TAMIL = {
  '3 days': '3 நாட்கள்',
  '5 days': '5 நாட்கள்',
  '7 days': '7 நாட்கள்',
  '14 days': '14 நாட்கள்',
};

function renderMedicinesTamil(medicines = [], followUp = '', returnIf = '') {
  const medLines = medicines
    .filter(m => m.name.trim())
    .map((m, i) => {
      const freqTa = FREQ_TAMIL[m.frequency] || m.frequency;
      const durTa = DURATION_TAMIL[m.duration] || m.duration;
      return `${i + 1}. ${m.name} — ${m.dose}, ${freqTa}, ${durTa}`;
    });
  const parts = [];
  if (medLines.length > 0) parts.push(`மருந்துகள்:\n${medLines.join('\n')}`);
  if (followUp.trim()) parts.push(`மறுபரிசோதனை (Follow-up): ${followUp.trim()}`);
  if (returnIf.trim()) parts.push(`உடனே திரும்பி வர வேண்டிய அறிகுறிகள்: ${returnIf.trim()}`);
  return parts.join('\n\n');
}

const teachbackSchema = z.object({
  transcript: z.string(),
});

const teachbackReviewSchema = z.object({
  understood: z.boolean(),
});

// --- Helpers ---
function generateCode() {
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 6);
}

function generateToken() {
  return crypto.randomBytes(16).toString('hex');
}

function getSession(id) {
  return sessions.get(id) || null;
}

function sendSSE(session, event, data) {
  for (const res of session.sseClients) {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch { /* client disconnected */ }
  }
}

function requireDoctorToken(req, res, session) {
  const token = req.headers['x-doctor-token'] || req.query.doctorToken;
  if (token !== session.doctorToken) {
    res.status(403).json({ error: 'Invalid doctor token' });
    return false;
  }
  return true;
}

function requirePatientToken(req, res, session) {
  const token = req.headers['x-patient-token'] || req.query.t;
  if (token !== session.patientToken) {
    res.status(403).json({ error: 'Invalid patient token' });
    return false;
  }
  return true;
}

function requireAnyToken(req, res, session) {
  const token = req.headers['x-doctor-token'] || req.headers['x-patient-token'] || req.query.doctorToken || req.query.t;
  if (token !== session.doctorToken && token !== session.patientToken) {
    res.status(403).json({ error: 'Invalid token' });
    return false;
  }
  return true;
}

// --- Routes ---

/** POST /api/session - Create a new session */
router.post('/session', (req, res) => {
  const parsed = createSessionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  const { patientLanguage, doctorLanguage, ageBand, sex } = parsed.data;
  const code = generateCode();
  const doctorToken = generateToken();
  const patientToken = generateToken();
  const baseUrl = process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;

  const session = {
    id: code,
    doctorToken,
    patientToken,
    patientLanguage,
    doctorLanguage,
    patientAgeBand: ageBand,
    patientSex: sex,
    patientConnected: false,
    consentGiven: false,
    answers: {},
    confirmedSymptoms: [],
    currentQuestionId: null,
    currentStage: 'waiting',
    redFlagTriggered: false,
    redFlagDetails: null,
    redFlagAcknowledged: false,
    staffAlertDelivered: false,
    readbackStatus: 'not_done',
    readbackItems: null,
    note: null,
    assessment: null,
    explanation: null,
    explanationApproved: false,
    teachbackAnswer: null,
    teachbackReviewed: false,
    ended: false,
    createdAt: Date.now(),
    sseClients: [],
    patientUrl: `${baseUrl}/p/${code}?t=${patientToken}`,
  };

  sessions.set(code, session);

  res.status(201).json({
    sessionId: code,
    doctorToken,
    patientToken,
    patientUrl: session.patientUrl,
  });
});

/** GET /api/session/:id - Get session info */
router.get('/session/:id', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireAnyToken(req, res, session)) return;

  const isDoctor = (req.headers['x-doctor-token'] || req.query.doctorToken) === session.doctorToken;

  res.json({
    sessionId: session.id,
    patientLanguage: session.patientLanguage,
    doctorLanguage: session.doctorLanguage,
    patientAgeBand: session.patientAgeBand,
    patientSex: session.patientSex,
    patientConnected: session.patientConnected,
    consentGiven: session.consentGiven,
    currentStage: session.currentStage,
    redFlagTriggered: session.redFlagTriggered,
    redFlagDetails: session.redFlagDetails,
    redFlagAcknowledged: session.redFlagAcknowledged,
    staffAlertDelivered: session.staffAlertDelivered,
    readbackStatus: session.readbackStatus,
    ended: session.ended,
    explanationApproved: session.explanationApproved,
    approvedExplanation: session.explanationApproved ? session.explanation : null,
    teachbackAnswer: session.teachbackAnswer,
    teachbackReviewed: session.teachbackReviewed,
    teachbackUnderstood: session.teachbackUnderstood,
    patientUrl: isDoctor ? session.patientUrl : undefined,
  });
});

/** GET /api/templates - List pre-written explanation templates */
router.get('/templates', (_req, res) => {
  res.json({ templates: templatesData });
});

/** GET /api/session/:id/events - SSE stream */
router.get('/session/:id/events', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(':\n\n'); // Keep-alive comment

  session.sseClients.push(res);

  req.on('close', () => {
    const idx = session.sseClients.indexOf(res);
    if (idx !== -1) session.sseClients.splice(idx, 1);
  });
});

/** POST /api/session/:id/end - End session */
router.post('/session/:id/end', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  session.ended = true;
  session.currentStage = 'ended';
  // Clear in-memory audio clips on session end
  for (const ans of Object.values(session.answers)) {
    if (ans && ans.audioClip) delete ans.audioClip;
  }
  sendSSE(session, 'ended', { timestamp: new Date().toISOString() });

  // Clear SSE clients
  for (const client of session.sseClients) {
    try { client.end(); } catch { /* ignore */ }
  }
  session.sseClients = [];

  res.json({ ok: true });
});

/** POST /api/session/:id/join - Patient joins session */
router.post('/session/:id/join', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requirePatientToken(req, res, session)) return;
  if (session.ended) return res.status(410).json({ error: 'Session ended' });

  session.patientConnected = true;
  sendSSE(session, 'patient_connected', { timestamp: new Date().toISOString() });

  const firstQ = getFirstQuestion();

  res.json({
    ok: true,
    sessionId: session.id,
    patientLanguage: session.patientLanguage,
    doctorLanguage: session.doctorLanguage,
    firstQuestion: firstQ,
  });
});

/** POST /api/session/:id/consent - Patient gives consent */
router.post('/session/:id/consent', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requirePatientToken(req, res, session)) return;
  if (session.ended) return res.status(410).json({ error: 'Session ended' });

  const { agreed } = req.body;
  session.consentGiven = !!agreed;
  session.answers.consent = {
    value: agreed ? 'yes' : 'no',
    status: 'understood',
    confirmationStatus: 'patient_confirmed',
    originalTamil: agreed ? 'ஆமா, சரி' : 'வேண்டாம்',
    english: agreed ? 'Yes, OK' : 'No',
  };

  if (agreed) {
    session.currentStage = 'opening';
    sendSSE(session, 'consent', { agreed: true });
    const next = getNextQuestion(session);
    res.json({ ok: true, nextQuestion: next.question, stage: next.stage });
  } else {
    session.currentStage = 'denied';
    session.ended = true;
    sendSSE(session, 'consent', { agreed: false });
    res.json({ ok: true, nextQuestion: null, stage: 'denied' });
  }
});

/** POST /api/session/:id/answer - Patient submits an answer */
router.post('/session/:id/answer', async (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requirePatientToken(req, res, session)) return;
  if (session.ended) return res.status(410).json({ error: 'Session ended' });
  if (session.redFlagTriggered) return res.status(400).json({ error: 'Session halted due to red flag' });

  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  const { questionId, transcript, value, inputType, audioClip, declined, forceNotUnderstood } = parsed.data;
  const question = getQuestion(questionId);
  if (!question) return res.status(400).json({ error: 'Unknown question' });

  // Handle declined optional safety question
  if (declined) {
    const result = {
      value: 'declined',
      status: 'declined',
      confidence: 1.0,
      originalTamil: 'சொல்ல விரும்பவில்லை',
      english: 'Declined to answer',
      literalGloss: '',
      transliteration: '',
      colloquial: [],
      confirmationStatus: 'declined',
    };
    session.answers[questionId] = result;
    session.currentQuestionId = questionId;
    const next = getNextQuestion(session);
    session.currentStage = next.stage;
    sendSSE(session, 'progress', { questionId, status: 'declined', english: result.english, stage: session.currentStage });
    return res.json({ parsed: result, redFlags: { detected: false, flags: [] }, nextQuestion: next.question, stage: next.stage, isReadback: next.isReadback });
  }

  // Handle forceNotUnderstood after failed retry
  if (forceNotUnderstood) {
    const result = {
      value: transcript || '',
      status: 'not_understood',
      confidence: 0,
      originalTamil: transcript || '',
      english: '',
      literalGloss: '',
      transliteration: '',
      colloquial: [],
      audioClip: audioClip || undefined,
      confirmationStatus: 'not_confirmed',
    };
    session.answers[questionId] = result;
    session.currentQuestionId = questionId;
    const next = getNextQuestion(session);
    session.currentStage = next.stage;
    sendSSE(session, 'progress', { questionId, status: 'not_understood', english: 'Not understood', stage: session.currentStage });
    return res.json({ parsed: result, redFlags: { detected: false, flags: [] }, nextQuestion: next.question, stage: next.stage, isReadback: next.isReadback });
  }

  // For choice/yesno, use value directly
  let answerText = transcript || '';

  if ((inputType === 'choice' || inputType === 'yesno') && value !== undefined) {
    const values = Array.isArray(value) ? value : [value];
    const matchedOptions = values.map(v => question.options?.find(o => o.value === v)).filter(Boolean);
    answerText = answerText || matchedOptions.map(o => o.tamil).join(', ') || values.join(', ');
    const englishText = matchedOptions.map(o => o.english).join(', ') || values.join(', ');

    const result = {
      value: value,
      status: 'understood',
      confidence: 1.0,
      originalTamil: answerText,
      english: englishText,
      literalGloss: '',
      transliteration: '',
      colloquial: [],
      confirmationStatus: 'not_confirmed',
    };

    // Handle symptom_selection specifically
    if (questionId === 'symptom_selection') {
      session.confirmedSymptoms = values;
    }

    session.answers[questionId] = result;
    session.currentQuestionId = questionId;

    sendSSE(session, 'progress', {
      questionId,
      status: 'understood',
      english: result.english,
      stage: session.currentStage,
    });

    const next = getNextQuestion(session);
    session.currentStage = next.stage;

    return res.json({
      parsed: result,
      redFlags: { detected: false, flags: [] },
      nextQuestion: next.question,
      stage: next.stage,
      isReadback: next.isReadback,
    });
  }

  // Voice / free text: parse using P0/P1 pipeline (red flags checked first)
  const { parsed: parsedResult, redFlags } = await parseAnswerWithProviders(answerText, question);

  // Handle red flags
  if (redFlags.detected) {
    session.redFlagTriggered = true;
    session.redFlagDetails = redFlags.flags;
    session.currentStage = 'red_flag';
    session.staffAlertDelivered = session.sseClients.length > 0;

    sendSSE(session, 'red_flag', {
      flags: redFlags.flags,
      questionId,
      timestamp: new Date().toISOString(),
    });

    // Store the answer anyway
    session.answers[questionId] = {
      ...parsedResult,
      audioClip: audioClip || undefined,
      confirmationStatus: 'not_confirmed',
    };

    return res.json({
      parsed: parsedResult,
      redFlags,
      staffAlertDelivered: session.staffAlertDelivered,
      nextQuestion: null,
      stage: 'red_flag',
      isReadback: false,
      emergencyMessage: {
        tamil: 'தயவுசெய்து அமைதியாக இருங்கள். ஊழியர்களை அழைக்கிறோம்.',
        english: 'Please stay calm. We are alerting staff.',
      },
    });
  }

  // Handle symptom detection from chief complaint
  if (questionId === 'chief_complaint' && parsedResult.symptoms && parsedResult.symptoms.length > 0) {
    // Map detected symptoms to symptom IDs
    const symptomMap = {
      'fever': 'fever', 'cough': 'cough', 'chest pain': 'chest_pain',
      'abdominal pain': 'abdominal_pain', 'headache': 'headache',
      'breathlessness': 'breathlessness',
    };
    const detected = parsedResult.symptoms
      .map(s => symptomMap[s.toLowerCase()])
      .filter(Boolean);
    if (detected.length > 0 && session.confirmedSymptoms.length === 0) {
      // Pre-populate but still ask the confirmation question
    }
  }

  // Store the answer
  session.answers[questionId] = {
    ...parsedResult,
    audioClip: audioClip || undefined,
    confirmationStatus: 'not_confirmed',
  };
  session.currentQuestionId = questionId;

  // Get next question
  const next = getNextQuestion(session);
  session.currentStage = next.stage;

  sendSSE(session, 'progress', {
    questionId,
    status: parsedResult.status,
    english: parsedResult.english,
    stage: session.currentStage,
  });

  res.json({
    parsed: parsedResult,
    redFlags,
    nextQuestion: next.question,
    stage: next.stage,
    isReadback: next.isReadback,
  });
});

/** GET /api/session/:id/next - Get next question */
router.get('/session/:id/next', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireAnyToken(req, res, session)) return;

  const next = getNextQuestion(session);
  res.json({
    question: next.question,
    stage: next.stage,
    isReadback: next.isReadback,
    isComplete: next.isComplete,
  });
});

/** POST /api/session/:id/readback - Get readback summary */
router.post('/session/:id/readback', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireAnyToken(req, res, session)) return;

  const summary = buildReadbackSummary(session);
  session.readbackItems = summary.items;
  session.readbackStatus = 'pending';
  session.currentStage = 'readback';

  res.json({
    items: summary.items,
    readbackQuestion: {
      tamil: 'நான் சொன்ன தகவல்கள் சரியாக இருக்கிறதா?',
      english: 'Is the information I read back correct?',
    },
  });
});

/** POST /api/session/:id/readback/confirm - Patient confirms/corrects readback */
router.post('/session/:id/readback/confirm', async (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requirePatientToken(req, res, session)) return;

  const parsed = readbackConfirmSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  for (const item of parsed.data.items) {
    const answer = session.answers[item.id];
    if (!answer) continue;

    answer.confirmationStatus = item.status;
    if (item.status === 'patient_corrected') {
      answer.originalValue = answer.value;
      answer.originalTamil_before = answer.originalTamil;
      if (item.correctedValue) answer.value = item.correctedValue;
      if (item.correctedTamil) answer.originalTamil = item.correctedTamil;
    }
  }

  session.readbackStatus = 'done';
  session.currentStage = 'note_ready';

  // Generate P1 SOAP (S) note if Gemini is configured
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL) {
    try {
      const soap = await generateSOAPNote({
        answers: session.answers,
        apiKey: process.env.GEMINI_API_KEY,
        model: process.env.GEMINI_MODEL,
      });
      session.soapSubjective = soap.subjective;
    } catch {
      // Non-fatal: P0 note still works without SOAP (S)
    }
  }

  // Build the doctor note
  session.note = buildDoctorNote(session);

  sendSSE(session, 'readback_done', { timestamp: new Date().toISOString() });
  sendSSE(session, 'note_ready', { timestamp: new Date().toISOString() });

  res.json({ ok: true, note: session.note });
});

/** GET /api/session/:id/note - Get doctor note */
router.get('/session/:id/note', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  if (!session.note) {
    // Build note on demand if readback is done
    if (session.readbackStatus === 'done' || Object.keys(session.answers).length > 1) {
      session.note = buildDoctorNote(session);
    } else {
      return res.status(400).json({ error: 'Note not ready. Readback not complete.' });
    }
  }

  res.json(session.note);
});

/** POST /api/session/:id/assessment - Doctor enters assessment (P2) */
router.post('/session/:id/assessment', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  const parsed = assessmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  session.assessment = parsed.data;
  res.json({ ok: true });
});

/** POST /api/session/:id/explanation/draft - Draft explanation (P2) */
router.post('/session/:id/explanation/draft', async (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  const parsed = explanationDraftSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  const { templateId, freeText, medicines = [], followUp = '', returnIf = '' } = parsed.data;
  const medicinesTamil = renderMedicinesTamil(medicines, followUp, returnIf);

  if (templateId) {
    const template = templatesData.find(t => t.id === templateId);
    if (!template) return res.status(404).json({ error: 'Template not found' });

    session.explanation = {
      type: 'template',
      templateId: template.id,
      title: template.title,
      english: template.english,
      tamil: template.tamil,
      backTranslation: null,
      differences: [],
      verificationStatus: 'Verification skipped (no key)',
      medicines,
      followUp,
      returnIf,
      medicinesTamil,
      approved: false,
    };
  } else if (freeText) {
    const hasBhashini = !!(process.env.BHASHINI_USER_ID && process.env.BHASHINI_ULCA_API_KEY);
    const hasGemini = !!(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL);

    if (!hasBhashini && !hasGemini) {
      return res.json({
        error: 'key_not_set',
        message: 'Free-text translation requires BHASHINI or Gemini keys (key not set). Use a template instead.',
      });
    }

    let tamil = null;
    let backTranslation = null;
    let differences = [];
    let verificationStatus = 'Verification skipped (no key)';
    let translationProvider = 'bhashini';

    if (hasBhashini) {
      try {
        tamil = await translateWithBhashini({
          text: freeText,
          sourceLang: 'en',
          targetLang: 'ta',
          userId: process.env.BHASHINI_USER_ID,
          ulcaApiKey: process.env.BHASHINI_ULCA_API_KEY,
        });
        backTranslation = await translateWithBhashini({
          text: tamil,
          sourceLang: 'ta',
          targetLang: 'en',
          userId: process.env.BHASHINI_USER_ID,
          ulcaApiKey: process.env.BHASHINI_ULCA_API_KEY,
        });
        verificationStatus = 'Back-translated via BHASHINI';
      } catch {
        tamil = null;
      }
    }

    if (!tamil && hasGemini) {
      tamil = await translateWithGeminiFallback({
        text: freeText,
        sourceLang: 'en',
        targetLang: 'ta',
        apiKey: process.env.GEMINI_API_KEY,
        model: process.env.GEMINI_MODEL,
      });
      translationProvider = 'gemini_fallback';
    }

    if (backTranslation && hasGemini) {
      try {
        differences = await compareTranslationsWithGemini({
          originalEnglish: freeText,
          backTranslatedEnglish: backTranslation,
          apiKey: process.env.GEMINI_API_KEY,
          model: process.env.GEMINI_MODEL,
        });
        verificationStatus = differences.length > 0 ? 'Differences flagged by Gemini' : 'Verified (no key differences)';
      } catch {
        // non-fatal
      }
    }

    session.explanation = {
      type: 'freetext',
      english: freeText,
      tamil,
      backTranslation,
      differences,
      verificationStatus,
      translationProvider,
      medicines,
      followUp,
      returnIf,
      medicinesTamil,
      approved: false,
    };
  }

  res.json({ explanation: session.explanation });
});

/** POST /api/session/:id/explanation/approve - Doctor approves explanation (P2) */
router.post('/session/:id/explanation/approve', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  if (!session.explanation) return res.status(400).json({ error: 'No explanation drafted' });

  session.explanation.approved = true;
  session.explanationApproved = true;

  sendSSE(session, 'explanation_approved', {
    english: session.explanation.english,
    tamil: session.explanation.tamil,
    medicines: session.explanation.medicines || [],
    medicinesTamil: session.explanation.medicinesTamil || '',
    followUp: session.explanation.followUp || '',
    returnIf: session.explanation.returnIf || '',
    timestamp: new Date().toISOString(),
  });

  res.json({ ok: true, explanation: session.explanation });
});

/** POST /api/session/:id/teachback - Patient answers teachback (P2) */
router.post('/session/:id/teachback', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requirePatientToken(req, res, session)) return;

  const parsed = teachbackSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  session.teachbackAnswer = parsed.data.transcript;

  sendSSE(session, 'teachback_answer', {
    transcript: parsed.data.transcript,
    timestamp: new Date().toISOString(),
  });

  res.json({ ok: true });
});

/** POST /api/session/:id/teachback/review - Doctor reviews teachback (P2) */
router.post('/session/:id/teachback/review', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  const parsed = teachbackReviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });

  session.teachbackReviewed = true;
  session.teachbackUnderstood = parsed.data.understood;

  res.json({ ok: true, understood: parsed.data.understood });
});

/** POST /api/session/:id/redflag/acknowledge - Doctor acknowledges red flag */
router.post('/session/:id/redflag/acknowledge', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  session.redFlagAcknowledged = true;
  session.staffAlertDelivered = true;
  sendSSE(session, 'red_flag_acknowledged', { timestamp: new Date().toISOString() });
  res.json({ ok: true });
});

/** GET /api/session/:id/audio/:questionId - Get in-memory audio clip */
router.get('/session/:id/audio/:questionId', (req, res) => {
  const session = getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  if (!requireDoctorToken(req, res, session)) return;

  const ans = session.answers[req.params.questionId];
  if (!ans || !ans.audioClip) return res.status(404).json({ error: 'Audio clip not found' });
  res.json({ audioClip: ans.audioClip });
});

/** POST /api/demo/reset - Reset all sessions */
router.post('/demo/reset', (_req, res) => {
  for (const session of sessions.values()) {
    for (const ans of Object.values(session.answers)) {
      if (ans && ans.audioClip) delete ans.audioClip;
    }
  }
  sessions.clear();
  res.json({ ok: true });
});

export default router;
export { sessions };
