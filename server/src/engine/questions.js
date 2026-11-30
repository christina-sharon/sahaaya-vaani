import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dataDir = join(__dirname, '..', '..', 'data');

// Load all question modules
const commonQuestions = JSON.parse(readFileSync(join(dataDir, 'questions', 'common.json'), 'utf-8'));
const feverQuestions = JSON.parse(readFileSync(join(dataDir, 'questions', 'fever.json'), 'utf-8'));
const coughQuestions = JSON.parse(readFileSync(join(dataDir, 'questions', 'cough.json'), 'utf-8'));
const painQuestions = JSON.parse(readFileSync(join(dataDir, 'questions', 'pain.json'), 'utf-8'));
const safetyQuestions = JSON.parse(readFileSync(join(dataDir, 'questions', 'safety.json'), 'utf-8'));
const backgroundQuestions = JSON.parse(readFileSync(join(dataDir, 'questions', 'background.json'), 'utf-8'));

const allQuestions = new Map();
const moduleQuestions = {
  common: commonQuestions,
  fever: feverQuestions,
  cough: coughQuestions,
  pain: painQuestions,
  safety: safetyQuestions,
  background: backgroundQuestions,
};

// Index all questions by ID
for (const questions of Object.values(moduleQuestions)) {
  for (const q of questions) {
    allQuestions.set(q.id, q);
  }
}

/** Maximum follow-up questions (excluding consent, opening, readback) */
const MAX_FOLLOWUPS = 12;

/**
 * Get the first question (consent).
 */
export function getFirstQuestion() {
  return allQuestions.get('consent');
}

/**
 * Get a question by ID.
 * @param {string} id
 */
export function getQuestion(id) {
  return allQuestions.get(id) || null;
}

/**
 * Determine the next question based on session state.
 * Flow: consent → chief_complaint → symptom_selection → symptom modules → safety → background → readback
 *
 * @param {object} session - The session object with answers, confirmedSymptoms, etc.
 * @returns {{ question: object|null, stage: string, isReadback: boolean, isComplete: boolean }}
 */
export function getNextQuestion(session) {
  const { answers, confirmedSymptoms, patientSex, patientAgeBand, redFlagTriggered } = session;
  const answeredIds = new Set(Object.keys(answers));

  // If red flag was triggered, no more questions
  if (redFlagTriggered) {
    return { question: null, stage: 'red_flag', isReadback: false, isComplete: false };
  }

  // Step 1: Consent
  if (!answeredIds.has('consent')) {
    return { question: allQuestions.get('consent'), stage: 'consent', isReadback: false, isComplete: false };
  }

  // Check if consent was denied
  if (answers.consent && answers.consent.value === 'no') {
    return { question: null, stage: 'denied', isReadback: false, isComplete: true };
  }

  // Step 2: Chief complaint
  if (!answeredIds.has('chief_complaint')) {
    return { question: allQuestions.get('chief_complaint'), stage: 'opening', isReadback: false, isComplete: false };
  }

  // Step 3: Symptom selection
  if (!answeredIds.has('symptom_selection')) {
    return { question: allQuestions.get('symptom_selection'), stage: 'symptoms', isReadback: false, isComplete: false };
  }

  // Count follow-up questions asked so far (excluding consent, chief_complaint, symptom_selection)
  const excludeFromCount = new Set(['consent', 'chief_complaint', 'symptom_selection']);
  let followUpCount = 0;
  for (const id of answeredIds) {
    if (!excludeFromCount.has(id)) followUpCount++;
  }

  // If we've hit the max, go to readback
  if (followUpCount >= MAX_FOLLOWUPS) {
    return { question: null, stage: 'readback', isReadback: true, isComplete: false };
  }

  // Step 4: Symptom-specific modules based on confirmed symptoms
  const symptoms = confirmedSymptoms || [];
  const symptomModuleMap = {
    fever: feverQuestions,
    cough: coughQuestions,
    chest_pain: painQuestions,
    abdominal_pain: painQuestions,
    headache: painQuestions,
    breathlessness: [], // covered by safety
  };

  for (const symptom of symptoms) {
    const moduleQs = symptomModuleMap[symptom] || [];
    for (const q of moduleQs) {
      if (answeredIds.has(q.id)) continue;
      if (followUpCount >= MAX_FOLLOWUPS) break;
      if (!shouldAskQuestion(q, answers, symptoms, patientSex, patientAgeBand)) continue;
      return { question: q, stage: q.stage, isReadback: false, isComplete: false };
    }
  }

  // Step 5: Safety questions
  for (const q of safetyQuestions) {
    if (answeredIds.has(q.id)) continue;
    if (followUpCount >= MAX_FOLLOWUPS) break;
    if (!shouldAskQuestion(q, answers, symptoms, patientSex, patientAgeBand)) continue;
    return { question: q, stage: 'safety', isReadback: false, isComplete: false };
  }

  // Step 6: Background questions
  for (const q of backgroundQuestions) {
    if (answeredIds.has(q.id)) continue;
    if (followUpCount >= MAX_FOLLOWUPS) break;
    return { question: q, stage: 'background', isReadback: false, isComplete: false };
  }

  // Step 7: Readback
  return { question: null, stage: 'readback', isReadback: true, isComplete: false };
}

/**
 * Check if a question should be asked based on its conditions.
 */
function shouldAskQuestion(question, answers, confirmedSymptoms, patientSex, patientAgeBand) {
  if (!question.condition) return true;

  const cond = question.condition;

  // Check symptom condition
  if (cond.symptom) {
    const reqSymptoms = Array.isArray(cond.symptom) ? cond.symptom : [cond.symptom];
    const hasSymptom = reqSymptoms.some(s => confirmedSymptoms.includes(s));
    if (!hasSymptom) return false;
  }

  // Check answered condition (e.g., cough_phlegm_color depends on cough_type=phlegm)
  if (cond.answered) {
    for (const [qId, reqValue] of Object.entries(cond.answered)) {
      const ans = answers[qId];
      if (!ans || ans.value !== reqValue) return false;
    }
  }

  // Check patient demographics
  if (cond.patientSex && patientSex !== cond.patientSex) return false;
  if (cond.patientAgeBand && patientAgeBand !== cond.patientAgeBand) return false;

  return true;
}

/**
 * Build a readback summary from session answers.
 * Returns a plain-Tamil and English summary for the patient.
 * @param {object} session
 * @returns {{ items: Array<{ id: string, tamil: string, english: string, value: any, status: string }> }}
 */
export function buildReadbackSummary(session) {
  const { answers, confirmedSymptoms } = session;
  const items = [];

  // Chief complaint
  if (answers.chief_complaint) {
    items.push({
      id: 'chief_complaint',
      tamil: `பிரச்சனை: ${answers.chief_complaint.originalTamil || answers.chief_complaint.value}`,
      english: `Problem: ${answers.chief_complaint.english || answers.chief_complaint.value}`,
      value: answers.chief_complaint.value,
      status: 'pending',
    });
  }

  // Confirmed symptoms
  if (confirmedSymptoms && confirmedSymptoms.length > 0) {
    const symptomMap = {
      fever: { tamil: 'காய்ச்சல்', english: 'Fever' },
      cough: { tamil: 'இருமல்', english: 'Cough' },
      chest_pain: { tamil: 'நெஞ்சு வலி', english: 'Chest pain' },
      abdominal_pain: { tamil: 'வயிற்று வலி', english: 'Abdominal pain' },
      headache: { tamil: 'தலைவலி', english: 'Headache' },
      breathlessness: { tamil: 'மூச்சு திணறல்', english: 'Breathlessness' },
      other: { tamil: 'வேறு', english: 'Other' },
    };
    const symptomNames = confirmedSymptoms.map(s => symptomMap[s]?.tamil || s).join(', ');
    const symptomNamesEn = confirmedSymptoms.map(s => symptomMap[s]?.english || s).join(', ');
    items.push({
      id: 'symptoms',
      tamil: `அறிகுறிகள்: ${symptomNames}`,
      english: `Symptoms: ${symptomNamesEn}`,
      value: confirmedSymptoms,
      status: 'pending',
    });
  }

  // Duration answers
  for (const [qId, ans] of Object.entries(answers)) {
    if (qId === 'consent' || qId === 'chief_complaint' || qId === 'symptom_selection') continue;
    const q = allQuestions.get(qId);
    if (!q) continue;

    items.push({
      id: qId,
      tamil: `${q.tamil}: ${ans.originalTamil || ans.value}`,
      english: `${q.english}: ${ans.english || ans.value}`,
      value: ans.value,
      status: 'pending',
    });
  }

  return { items };
}

/**
 * Build the doctor's note from session data.
 * @param {object} session
 * @returns {object} Structured note
 */
export function buildDoctorNote(session) {
  const { answers, confirmedSymptoms, readbackStatus } = session;
  const note = {
    chiefComplaint: null,
    symptoms: [],
    hpiDetails: [],
    safety: { allergies: null, medicines: null, conditions: null, pregnancy: null },
    readbackStatus: readbackStatus || 'not_done',
    needsCheck: [],
  };

  // Chief complaint
  if (answers.chief_complaint) {
    note.chiefComplaint = {
      originalTamil: answers.chief_complaint.originalTamil || '',
      english: answers.chief_complaint.english || answers.chief_complaint.value || '',
      transliteration: answers.chief_complaint.transliteration || '',
      literalGloss: answers.chief_complaint.literalGloss || '',
      colloquial: answers.chief_complaint.colloquial || [],
      flags: answers.chief_complaint.flags || [],
      hasAudio: !!answers.chief_complaint.audioClip,
      status: answers.chief_complaint.confirmationStatus || 'not_confirmed',
      sourceQuestionId: 'chief_complaint',
    };
  }

  // Symptoms
  if (confirmedSymptoms) {
    note.symptoms = confirmedSymptoms.map(s => ({
      id: s,
      status: answers.symptom_selection?.confirmationStatus || 'not_confirmed',
    }));
  }

  // HPI details from each answered question
  for (const [qId, ans] of Object.entries(answers)) {
    if (['consent', 'chief_complaint', 'symptom_selection'].includes(qId)) continue;
    const q = allQuestions.get(qId);
    if (!q) continue;

    const isDeclined = ans.value === 'declined' || ans.status === 'declined';
    const isSafety = q.stage === 'safety';

    const detail = {
      questionId: qId,
      sourceQuestionId: qId,
      questionEnglish: q.english,
      originalTamil: ans.originalTamil || '',
      english: ans.english || String(ans.value),
      transliteration: ans.transliteration || '',
      literalGloss: ans.literalGloss || '',
      colloquial: ans.colloquial || [],
      flags: ans.flags || [],
      hasAudio: !!ans.audioClip,
      value: ans.value,
      originalValue: ans.originalValue || null,
      originalTamilBefore: ans.originalTamil_before || null,
      translationProvider: ans.translationProvider || 'local',
      disagreement: ans.disagreement || null,
      status: isDeclined ? 'declined'
        : (ans.status === 'not_understood' ? 'unknown'
        : (ans.confirmationStatus || 'not_confirmed')),
    };

    if (isSafety) {
      if (qId === 'safety_allergies') note.safety.allergies = detail;
      else if (qId === 'safety_medicines') note.safety.medicines = detail;
      else if (qId === 'safety_conditions') note.safety.conditions = detail;
      else if (qId === 'safety_pregnancy') note.safety.pregnancy = detail;
    } else {
      note.hpiDetails.push(detail);
    }

    // Flag items that need doctor's check
    if (ans.status === 'unsure' || ans.status === 'not_understood' || ans.confirmationStatus === 'patient_corrected') {
      note.needsCheck.push({
        questionId: qId,
        reason: ans.status === 'not_understood' ? 'Could not understand patient answer'
          : ans.confirmationStatus === 'patient_corrected' ? 'Patient corrected this item'
          : 'Low confidence in interpretation',
        originalTamil: ans.originalTamil || '',
        english: ans.english || '',
      });
    }

    // Flag colloquial phrases
    if (ans.colloquial && ans.colloquial.length > 0) {
      note.needsCheck.push({
        questionId: qId,
        reason: 'Contains colloquial phrases',
        originalTamil: ans.originalTamil || '',
        english: ans.english || '',
        colloquial: ans.colloquial,
      });
    }

    // Flag Gemini vs local parser disagreement or translation discrepancy
    if (ans.disagreement) {
      note.needsCheck.push({
        questionId: qId,
        reason: `Parser vs AI disagreement: ${ans.disagreement}`,
        originalTamil: ans.originalTamil || '',
        english: ans.english || '',
      });
    }
  }

  if (session.soapSubjective) {
    note.soapSubjective = session.soapSubjective;
  }

  return note;
}
