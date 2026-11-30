import { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Trash2, Send, ThumbsUp, RotateCcw } from 'lucide-react';
import {
  getTemplates,
  saveAssessment,
  draftExplanation,
  approveExplanation,
  reviewTeachback,
  ExplanationTemplate,
  MedicineRow,
  DraftedExplanation,
} from '../../lib/api';
import { useAppState } from '../../state/AppContext';

interface Props {
  sessionId: string;
  doctorToken: string;
  teachbackAnswer: string | null;
  teachbackReviewed: boolean;
  teachbackUnderstood?: boolean;
  onTeachbackReviewed: (understood: boolean) => void;
}

const DOSE_OPTIONS = ['250 mg', '500 mg', '650 mg', '5 ml', '10 ml', '1 tablet', '2 tablets'];
const FREQ_OPTIONS = [
  'Once daily (morning)',
  'Once daily (night)',
  'Twice daily (morning & night)',
  'Three times daily',
  'As needed for fever/pain',
];
const DURATION_OPTIONS = ['3 days', '5 days', '7 days', '14 days'];

export function DoctorP2Panel({
  sessionId,
  doctorToken,
  teachbackAnswer,
  teachbackReviewed,
  teachbackUnderstood,
  onTeachbackReviewed,
}: Props) {
  const { state } = useAppState();
  const [templates, setTemplates] = useState<ExplanationTemplate[]>([]);

  // Assessment (doctor-entered only)
  const [vitals, setVitals] = useState('');
  const [examFindings, setExamFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [plan, setPlan] = useState('');
  const [assessmentSaved, setAssessmentSaved] = useState(false);

  // Explanation & Medicines
  const [selectedTemplateId, setSelectedTemplateId] = useState('tmpl_viral_fever');
  const [freeText, setFreeText] = useState('');
  const [useFreeText, setUseFreeText] = useState(false);
  const [medicines, setMedicines] = useState<MedicineRow[]>([
    { name: '', dose: '500 mg', frequency: 'Twice daily (morning & night)', duration: '3 days' },
  ]);
  const [followUp, setFollowUp] = useState('After 3 days if fever persists');
  const [returnIf, setReturnIf] = useState('High fever, breathlessness, or chest pain');

  const [drafted, setDrafted] = useState<DraftedExplanation | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);

  const hasTranslationKey = !!(state.capabilities?.bhashini || state.capabilities?.gemini);

  useEffect(() => {
    getTemplates()
      .then(res => setTemplates(res.templates))
      .catch(() => {});
  }, []);

  const handleSaveAssessment = async () => {
    await saveAssessment(sessionId, doctorToken, { vitals, examFindings, diagnosis, plan });
    setAssessmentSaved(true);
    setTimeout(() => setAssessmentSaved(false), 2500);
  };

  const handleDraft = async () => {
    setDraftError(null);
    setApproved(false);
    try {
      const res = await draftExplanation(sessionId, doctorToken, {
        templateId: useFreeText ? undefined : selectedTemplateId,
        freeText: useFreeText ? freeText : undefined,
        medicines: medicines.filter(m => m.name.trim()),
        followUp,
        returnIf,
      });
      if (res.error === 'key_not_set') {
        setDraftError(res.message || 'Translation key not set. Use a template instead.');
        return;
      }
      if (res.explanation) setDrafted(res.explanation);
    } catch (err) {
      setDraftError((err as Error).message);
    }
  };

  const handleApprove = async () => {
    if (!drafted) return;
    const res = await approveExplanation(sessionId, doctorToken);
    setDrafted(res.explanation);
    setApproved(true);
  };

  const handleTeachbackReview = async (understood: boolean) => {
    await reviewTeachback(sessionId, doctorToken, understood);
    onTeachbackReviewed(understood);
  };

  return (
    <section className="mx-auto w-full max-w-7xl px-4 pb-8 space-y-4">
      <div className="grid md:grid-cols-2 gap-4">
        {/* 1. Doctor Assessment (Doctor-entered only) */}
        <div className="rounded-2xl border border-slate-border bg-white p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-border pb-2">
            <h2 className="text-base font-bold text-slate-text">Doctor Assessment (O / A / P)</h2>
            <span className="text-xs font-semibold text-slate-secondary">Doctor-entered only</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            <input
              type="text"
              value={vitals}
              onChange={e => setVitals(e.target.value)}
              placeholder="Vitals (e.g. Temp 100.4°F, BP 120/80, SpO2 98%)"
              className="rounded-lg border border-slate-border px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={examFindings}
              onChange={e => setExamFindings(e.target.value)}
              placeholder="Exam findings (e.g. Mild pharyngeal erythema, chest clear)"
              className="rounded-lg border border-slate-border px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={diagnosis}
              onChange={e => setDiagnosis(e.target.value)}
              placeholder="Clinical diagnosis (e.g. Acute viral fever)"
              className="rounded-lg border border-slate-border px-3 py-2 text-sm"
            />
            <textarea
              rows={2}
              value={plan}
              onChange={e => setPlan(e.target.value)}
              placeholder="Management plan..."
              className="rounded-lg border border-slate-border px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={handleSaveAssessment}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-primary px-4 py-2 text-sm font-bold text-white hover:bg-teal-800"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{assessmentSaved ? 'Assessment Saved ✓' : 'Save Assessment'}</span>
          </button>
        </div>

        {/* 2. Structured Medicines & Discharge Card */}
        <div className="rounded-2xl border border-slate-border bg-white p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-border pb-2">
            <h2 className="text-base font-bold text-slate-text">Structured Medicines &amp; Discharge</h2>
            <span className="text-xs font-semibold text-teal-primary">Fixed Tamil templates</span>
          </div>

          <div className="space-y-2">
            {medicines.map((med, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  type="text"
                  value={med.name}
                  onChange={e => {
                    const next = [...medicines];
                    next[idx] = { ...med, name: e.target.value };
                    setMedicines(next);
                  }}
                  placeholder="Medicine name"
                  className="col-span-4 rounded-lg border border-slate-border px-2 py-1.5 text-xs"
                />
                <select
                  value={med.dose}
                  onChange={e => {
                    const next = [...medicines];
                    next[idx] = { ...med, dose: e.target.value };
                    setMedicines(next);
                  }}
                  className="col-span-2 rounded-lg border border-slate-border px-1 py-1.5 text-xs bg-white"
                >
                  {DOSE_OPTIONS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                <select
                  value={med.frequency}
                  onChange={e => {
                    const next = [...medicines];
                    next[idx] = { ...med, frequency: e.target.value };
                    setMedicines(next);
                  }}
                  className="col-span-3 rounded-lg border border-slate-border px-1 py-1.5 text-xs bg-white"
                >
                  {FREQ_OPTIONS.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
                <select
                  value={med.duration}
                  onChange={e => {
                    const next = [...medicines];
                    next[idx] = { ...med, duration: e.target.value };
                    setMedicines(next);
                  }}
                  className="col-span-2 rounded-lg border border-slate-border px-1 py-1.5 text-xs bg-white"
                >
                  {DURATION_OPTIONS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => setMedicines(medicines.filter((_, i) => i !== idx))}
                  className="col-span-1 text-red-alert hover:bg-red-50 rounded p-1"
                  aria-label="Remove medicine"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setMedicines([
                  ...medicines,
                  { name: '', dose: '500 mg', frequency: 'Once daily (night)', duration: '3 days' },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-primary hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add medicine row</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 pt-1">
            <input
              type="text"
              value={followUp}
              onChange={e => setFollowUp(e.target.value)}
              placeholder="Follow-up instructions"
              className="rounded-lg border border-slate-border px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={returnIf}
              onChange={e => setReturnIf(e.target.value)}
              placeholder="Return immediately if..."
              className="rounded-lg border border-slate-border px-3 py-1.5 text-xs"
            />
          </div>
        </div>
      </div>

      {/* 3. Explanation & Approve */}
      <div className="rounded-2xl border border-slate-border bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-border pb-2">
          <h2 className="text-base font-bold text-slate-text">Patient Explanation &amp; Approval</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUseFreeText(false)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                !useFreeText ? 'bg-teal-primary text-white' : 'bg-slate-100 text-slate-secondary'
              }`}
            >
              Template (Keyless)
            </button>
            <button
              type="button"
              onClick={() => setUseFreeText(true)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                useFreeText ? 'bg-teal-primary text-white' : 'bg-slate-100 text-slate-secondary'
              }`}
            >
              Free-text {!hasTranslationKey ? '(key not set)' : '(BHASHINI/Gemini)'}
            </button>
          </div>
        </div>

        {!useFreeText ? (
          <select
            value={selectedTemplateId}
            onChange={e => setSelectedTemplateId(e.target.value)}
            className="w-full rounded-lg border border-slate-border px-3 py-2 text-sm bg-white"
          >
            {templates.map(t => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>
        ) : (
          <div className="space-y-2">
            {!hasTranslationKey && (
              <p className="rounded-lg border border-amber-highlight/50 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                BHASHINI / Gemini key not set. Free-text translation requires a key; switch to Template above.
              </p>
            )}
            <textarea
              rows={3}
              value={freeText}
              onChange={e => setFreeText(e.target.value)}
              placeholder="Write plain English instructions for the patient..."
              className="w-full rounded-lg border border-slate-border px-3 py-2 text-sm"
            />
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDraft}
            className="rounded-xl border border-teal-primary bg-white px-4 py-2 text-sm font-bold text-teal-primary hover:bg-teal-50"
          >
            Preview Tamil Explanation &amp; Card
          </button>
          {drafted && (
            <button
              type="button"
              onClick={handleApprove}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-primary px-5 py-2 text-sm font-bold text-white hover:bg-teal-800"
            >
              <Send className="h-4 w-4" />
              <span>{approved ? 'Approved & Sent to Patient ✓' : 'Approve and Speak to Patient'}</span>
            </button>
          )}
        </div>

        {draftError && (
          <p className="text-xs font-semibold text-red-alert">{draftError}</p>
        )}

        {drafted && (
          <div className="grid md:grid-cols-2 gap-3 rounded-xl border border-slate-border bg-slate-light p-4">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase text-slate-secondary">English</span>
              <p className="text-sm text-slate-text">{drafted.english}</p>
              {drafted.backTranslation && (
                <p className="text-xs text-slate-secondary pt-1">
                  <strong>Back-translation:</strong> {drafted.backTranslation}
                </p>
              )}
              <p className="text-[11px] font-semibold text-slate-secondary pt-1">
                {drafted.verificationStatus || 'Verification skipped (no key)'}
              </p>
            </div>
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase text-teal-primary">Tamil (sent only after Approve)</span>
              <p className="text-base font-semibold text-slate-text">{drafted.tamil}</p>
              {drafted.medicinesTamil && (
                <pre className="whitespace-pre-wrap rounded-lg bg-white border border-slate-border p-2.5 text-xs text-slate-text font-sans">
                  {drafted.medicinesTamil}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4. Teach-back Review */}
      <div className="rounded-2xl border border-slate-border bg-white p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-border pb-2">
          <h2 className="text-base font-bold text-slate-text">Patient Teach-back Review</h2>
          <span className="text-xs text-slate-secondary">Doctor judgment only (no AI score)</span>
        </div>
        {!teachbackAnswer ? (
          <p className="text-sm text-slate-secondary">
            Waiting for patient teach-back response after you approve the explanation...
          </p>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-border bg-slate-light p-3">
              <span className="text-xs font-bold text-slate-secondary">Patient said (Tamil):</span>
              <p className="mt-1 text-base font-semibold text-slate-text">{teachbackAnswer}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleTeachbackReview(true)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold ${
                  teachbackReviewed && teachbackUnderstood
                    ? 'bg-teal-primary text-white'
                    : 'border border-teal-primary bg-white text-teal-primary hover:bg-teal-50'
                }`}
              >
                <ThumbsUp className="h-4 w-4" />
                <span>Understood</span>
              </button>
              <button
                type="button"
                onClick={() => handleTeachbackReview(false)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold ${
                  teachbackReviewed && teachbackUnderstood === false
                    ? 'bg-amber-highlight text-slate-900'
                    : 'border border-amber-highlight bg-white text-amber-900 hover:bg-amber-50'
                }`}
              >
                <RotateCcw className="h-4 w-4" />
                <span>Needs repeat</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
