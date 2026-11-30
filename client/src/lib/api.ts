/**
 * API client for Sahaaya Vaani backend.
 */

export interface Capabilities {
  wispr: boolean;
  gemini: boolean;
  geminiModel: string | null;
  geminiStatus?: string;
  googleTts: boolean;
  bhashini: boolean;
  translationProvider: string;
}

export interface QuestionOption {
  tamil: string;
  english: string;
  value: string;
}

export interface Question {
  id: string;
  stage: string;
  tamil: string;
  english: string;
  inputType: 'voice' | 'choice' | 'number' | 'yesno';
  options?: QuestionOption[];
  canDecline?: boolean;
  required?: boolean;
  reviewed?: boolean;
}

export interface ColloquialMatch {
  phrase: string;
  literal: string;
  meaning: string;
}

export interface ParsedAnswer {
  value: unknown;
  status: 'understood' | 'unsure' | 'unknown' | 'not_understood' | 'declined';
  confidence: number;
  flags: Array<{ type: string; word: string; meanings?: string[] }>;
  originalTamil: string;
  english: string;
  literalGloss: string;
  transliteration: string;
  colloquial: ColloquialMatch[];
}

export interface RedFlag {
  id: string;
  tamil: string;
  english: string;
  transliteration: string;
  severity: string;
}

export interface ReadbackItem {
  id: string;
  tamil: string;
  english: string;
  value: unknown;
  status: string;
}

export interface DoctorNoteDetail {
  questionId: string;
  sourceQuestionId: string;
  questionEnglish: string;
  originalTamil: string;
  english: string;
  transliteration: string;
  literalGloss: string;
  colloquial: ColloquialMatch[];
  flags?: Array<{ type: string; word: string; meanings?: string[] }>;
  hasAudio?: boolean;
  value: unknown;
  originalValue?: unknown;
  originalTamilBefore?: string | null;
  translationProvider?: string;
  disagreement?: string | null;
  status: string;
}

export interface SoapSubjective {
  chiefComplaint: string;
  hpi: string;
  reviewOfSystems: string;
  pastHistory: string;
  medications: string;
  allergies: string;
  sources: Array<{ fact: string; questionId: string }>;
}

export interface DoctorNote {
  chiefComplaint: {
    originalTamil: string;
    english: string;
    transliteration: string;
    literalGloss: string;
    colloquial: ColloquialMatch[];
    flags?: Array<{ type: string; word: string; meanings?: string[] }>;
    hasAudio?: boolean;
    status: string;
    sourceQuestionId: string;
  } | null;
  symptoms: Array<{ id: string; status: string }>;
  hpiDetails: DoctorNoteDetail[];
  safety: {
    allergies: DoctorNoteDetail | null;
    medicines: DoctorNoteDetail | null;
    conditions: DoctorNoteDetail | null;
    pregnancy: DoctorNoteDetail | null;
  };
  readbackStatus: string;
  soapSubjective?: SoapSubjective;
  needsCheck: Array<{
    questionId: string;
    reason: string;
    originalTamil: string;
    english: string;
    colloquial?: ColloquialMatch[];
  }>;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Request failed: ${res.status}`);
  }
  return data as T;
}

export function getCapabilities(): Promise<Capabilities> {
  return request('/capabilities');
}

export function createSession(params: {
  patientLanguage: string;
  doctorLanguage: string;
  ageBand: 'child' | 'adult' | 'elderly';
  sex: 'female' | 'male' | 'prefer_not_to_say';
}): Promise<{
  sessionId: string;
  doctorToken: string;
  patientToken: string;
  patientUrl: string;
}> {
  return request('/session', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function getSessionInfo(sessionId: string, token: string, role: 'doctor' | 'patient') {
  const headerKey = role === 'doctor' ? 'x-doctor-token' : 'x-patient-token';
  return request<{
    sessionId: string;
    patientLanguage: string;
    doctorLanguage: string;
    patientAgeBand: string;
    patientSex: string;
    patientConnected: boolean;
    consentGiven: boolean;
    currentStage: string;
    redFlagTriggered: boolean;
    redFlagDetails: RedFlag[] | null;
    redFlagAcknowledged: boolean;
    staffAlertDelivered: boolean;
    readbackStatus: string;
    ended: boolean;
    explanationApproved?: boolean;
    approvedExplanation?: DraftedExplanation | null;
    teachbackAnswer?: string | null;
    teachbackReviewed?: boolean;
    teachbackUnderstood?: boolean;
    patientUrl?: string;
  }>(`/session/${sessionId}`, {
    headers: { [headerKey]: token },
  });
}

export function endSession(sessionId: string, doctorToken: string) {
  return request<{ ok: boolean }>(`/session/${sessionId}/end`, {
    method: 'POST',
    headers: { 'x-doctor-token': doctorToken },
  });
}

export function joinSession(sessionId: string, patientToken: string) {
  return request<{
    ok: boolean;
    sessionId: string;
    patientLanguage: string;
    doctorLanguage: string;
    firstQuestion: Question;
  }>(`/session/${sessionId}/join`, {
    method: 'POST',
    headers: { 'x-patient-token': patientToken },
  });
}

export function submitConsent(sessionId: string, patientToken: string, agreed: boolean) {
  return request<{ ok: boolean; nextQuestion: Question | null; stage: string }>(
    `/session/${sessionId}/consent`,
    {
      method: 'POST',
      headers: { 'x-patient-token': patientToken },
      body: JSON.stringify({ agreed }),
    }
  );
}

export function submitAnswer(
  sessionId: string,
  patientToken: string,
  payload: {
    questionId: string;
    transcript?: string;
    value?: unknown;
    inputType?: string;
    audioClip?: string;
    declined?: boolean;
    forceNotUnderstood?: boolean;
  }
) {
  return request<{
    parsed: ParsedAnswer;
    redFlags: { detected: boolean; flags: RedFlag[] };
    staffAlertDelivered?: boolean;
    nextQuestion: Question | null;
    stage: string;
    isReadback: boolean;
    emergencyMessage?: { tamil: string; english: string };
  }>(`/session/${sessionId}/answer`, {
    method: 'POST',
    headers: { 'x-patient-token': patientToken },
    body: JSON.stringify(payload),
  });
}

export function fetchReadback(sessionId: string, token: string, role: 'doctor' | 'patient' = 'patient') {
  const headerKey = role === 'doctor' ? 'x-doctor-token' : 'x-patient-token';
  return request<{
    items: ReadbackItem[];
    readbackQuestion: { tamil: string; english: string };
  }>(`/session/${sessionId}/readback`, {
    method: 'POST',
    headers: { [headerKey]: token },
  });
}

export function confirmReadback(
  sessionId: string,
  patientToken: string,
  items: Array<{
    id: string;
    status: 'patient_confirmed' | 'patient_corrected' | 'not_confirmed';
    correctedValue?: string;
    correctedTamil?: string;
  }>
) {
  return request<{ ok: boolean; note: DoctorNote }>(`/session/${sessionId}/readback/confirm`, {
    method: 'POST',
    headers: { 'x-patient-token': patientToken },
    body: JSON.stringify({ items }),
  });
}

export function getDoctorNote(sessionId: string, doctorToken: string) {
  return request<DoctorNote>(`/session/${sessionId}/note`, {
    headers: { 'x-doctor-token': doctorToken },
  });
}

export function acknowledgeRedFlag(sessionId: string, doctorToken: string) {
  return request<{ ok: boolean }>(`/session/${sessionId}/redflag/acknowledge`, {
    method: 'POST',
    headers: { 'x-doctor-token': doctorToken },
  });
}

export function getAnswerAudio(sessionId: string, doctorToken: string, questionId: string) {
  return request<{ audioClip: string }>(`/session/${sessionId}/audio/${questionId}`, {
    headers: { 'x-doctor-token': doctorToken },
  });
}

export function resetDemo() {
  return request<{ ok: boolean }>('/demo/reset', { method: 'POST' });
}

export function transcribeAudio(wavBase64: string) {
  return request<{ text: string; language: string; provider: string }>('/stt', {
    method: 'POST',
    body: JSON.stringify({ audio: wavBase64 }),
  });
}

export interface ExplanationTemplate {
  id: string;
  title: string;
  english: string;
  tamil: string;
  reviewed?: boolean;
}

export interface MedicineRow {
  name: string;
  dose: string;
  frequency: string;
  duration: string;
}

export interface DraftedExplanation {
  type: 'template' | 'freetext';
  templateId?: string;
  title?: string;
  english: string;
  tamil: string | null;
  backTranslation?: string | null;
  differences?: string[];
  verificationStatus?: string;
  translationProvider?: string;
  medicines?: MedicineRow[];
  followUp?: string;
  returnIf?: string;
  medicinesTamil?: string;
  approved: boolean;
}

export function getTemplates() {
  return request<{ templates: ExplanationTemplate[] }>('/templates');
}

export function saveAssessment(
  sessionId: string,
  doctorToken: string,
  assessment: { vitals?: string; examFindings?: string; diagnosis?: string; plan?: string }
) {
  return request<{ ok: boolean }>(`/session/${sessionId}/assessment`, {
    method: 'POST',
    headers: { 'x-doctor-token': doctorToken },
    body: JSON.stringify(assessment),
  });
}

export function draftExplanation(
  sessionId: string,
  doctorToken: string,
  payload: {
    templateId?: string;
    freeText?: string;
    medicines?: MedicineRow[];
    followUp?: string;
    returnIf?: string;
  }
) {
  return request<{ explanation?: DraftedExplanation; error?: string; message?: string }>(
    `/session/${sessionId}/explanation/draft`,
    {
      method: 'POST',
      headers: { 'x-doctor-token': doctorToken },
      body: JSON.stringify(payload),
    }
  );
}

export function approveExplanation(sessionId: string, doctorToken: string) {
  return request<{ ok: boolean; explanation: DraftedExplanation }>(
    `/session/${sessionId}/explanation/approve`,
    {
      method: 'POST',
      headers: { 'x-doctor-token': doctorToken },
    }
  );
}

export function submitTeachback(sessionId: string, patientToken: string, transcript: string) {
  return request<{ ok: boolean }>(`/session/${sessionId}/teachback`, {
    method: 'POST',
    headers: { 'x-patient-token': patientToken },
    body: JSON.stringify({ transcript }),
  });
}

export function reviewTeachback(sessionId: string, doctorToken: string, understood: boolean) {
  return request<{ ok: boolean; understood: boolean }>(
    `/session/${sessionId}/teachback/review`,
    {
      method: 'POST',
      headers: { 'x-doctor-token': doctorToken },
      body: JSON.stringify({ understood }),
    }
  );
}

export function synthesizeSpeech(text: string) {
  return request<{ audioContent: string; provider: string }>('/tts', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}
