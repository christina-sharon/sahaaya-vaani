import { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Volume2,
  XCircle,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import { DoctorNote, DoctorNoteDetail, RedFlag, getAnswerAudio } from '../../lib/api';
import { transliterateTamil } from '../../lib/translit';
import { StatusBadge } from '../../components/StatusBadge';
import { DoctorP2Panel } from './DoctorP2Panel';

interface Props {
  sessionId: string;
  doctorToken: string;
  currentStage: string;
  note: DoctorNote | null;
  redFlagTriggered: boolean;
  redFlagDetails: RedFlag[] | null;
  redFlagAcknowledged: boolean;
  teachbackAnswer: string | null;
  teachbackReviewed: boolean;
  teachbackUnderstood?: boolean;
  onTeachbackReviewed: (understood: boolean) => void;
  onAcknowledgeRedFlag: () => void;
  onEndSession: () => void;
  onResetDemo: () => void;
}

interface SourceItem {
  id: string;
  label: string;
  originalTamil: string;
  english: string;
  literalGloss: string;
  colloquial: Array<{ phrase: string; literal: string; meaning: string }>;
  flags?: Array<{ type: string; word: string; meanings?: string[] }>;
  hasAudio?: boolean;
  status: string;
  originalTamilBefore?: string | null;
  translationProvider?: string;
}

function renderColloquialHighlighted(
  text: string,
  colloquial: Array<{ phrase: string; literal: string; meaning: string }>
) {
  if (!text) return <span className="italic text-slate-secondary">(empty)</span>;
  if (!colloquial || colloquial.length === 0) return <span>{text}</span>;

  // Highlight matching colloquial phrases in amber with meaning in brackets
  let segments: Array<{ text: string; meaning?: string }> = [{ text }];
  for (const col of colloquial) {
    const nextSegments: Array<{ text: string; meaning?: string }> = [];
    for (const seg of segments) {
      if (seg.meaning || !seg.text.includes(col.phrase)) {
        nextSegments.push(seg);
        continue;
      }
      const parts = seg.text.split(col.phrase);
      parts.forEach((part, idx) => {
        if (part) nextSegments.push({ text: part });
        if (idx < parts.length - 1) {
          nextSegments.push({ text: col.phrase, meaning: col.meaning });
        }
      });
    }
    segments = nextSegments;
  }

  return (
    <span>
      {segments.map((seg, i) =>
        seg.meaning ? (
          <mark
            key={i}
            className="rounded bg-amber-highlight/30 px-1 py-0.5 text-slate-text font-semibold"
          >
            {seg.text} <span className="text-xs font-normal text-amber-900">[{seg.meaning}]</span>
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </span>
  );
}

export function ClinicalDashboard({
  sessionId,
  doctorToken,
  currentStage,
  note,
  redFlagTriggered,
  redFlagDetails,
  redFlagAcknowledged,
  teachbackAnswer,
  teachbackReviewed,
  teachbackUnderstood,
  onTeachbackReviewed,
  onAcknowledgeRedFlag,
  onEndSession,
  onResetDemo,
}: Props) {
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>('chief_complaint');
  const [expandedGlossIds, setExpandedGlossIds] = useState<Record<string, boolean>>({});
  const [inlineSourceId, setInlineSourceId] = useState<string | null>(null);

  const toggleGloss = (id: string) => {
    setExpandedGlossIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const playClip = async (questionId: string) => {
    try {
      const { audioClip } = await getAnswerAudio(sessionId, doctorToken, questionId);
      const audio = new Audio(audioClip);
      await audio.play();
    } catch {
      // ignore if clip unavailable
    }
  };

  // Collect all source items from the note
  const sourceItems: SourceItem[] = [];
  if (note?.chiefComplaint) {
    sourceItems.push({
      id: 'chief_complaint',
      label: 'Chief Complaint',
      originalTamil: note.chiefComplaint.originalTamil,
      english: note.chiefComplaint.english,
      literalGloss: note.chiefComplaint.literalGloss,
      colloquial: note.chiefComplaint.colloquial,
      flags: note.chiefComplaint.flags,
      hasAudio: note.chiefComplaint.hasAudio,
      status: note.chiefComplaint.status,
    });
  }
  const pushDetail = (detail: DoctorNoteDetail | null, fallbackLabel?: string) => {
    if (!detail) return;
    sourceItems.push({
      id: detail.questionId,
      label: fallbackLabel || detail.questionEnglish,
      originalTamil: detail.originalTamil,
      english: detail.english,
      literalGloss: detail.literalGloss,
      colloquial: detail.colloquial,
      flags: detail.flags,
      hasAudio: detail.hasAudio,
      status: detail.status,
      originalTamilBefore: detail.originalTamilBefore,
      translationProvider: detail.translationProvider,
    });
  };
  note?.hpiDetails.forEach(d => pushDetail(d));
  pushDetail(note?.safety.allergies || null, 'Allergies');
  pushDetail(note?.safety.medicines || null, 'Current Medicines');
  pushDetail(note?.safety.conditions || null, 'Past Medical History');
  pushDetail(note?.safety.pregnancy || null, 'Pregnancy');

  const selectedSource = sourceItems.find(s => s.id === selectedSourceId) || sourceItems[0] || null;

  const renderSourceCard = (item: SourceItem) => {
    const glossOpen = !!expandedGlossIds[item.id];
    const translit = transliterateTamil(item.originalTamil);

    return (
      <div
        key={item.id}
        className={`rounded-xl border p-4 space-y-2 transition ${
          selectedSourceId === item.id
            ? 'border-teal-primary bg-teal-50/40 ring-1 ring-teal-primary/30'
            : 'border-slate-border bg-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-teal-primary">
            {item.label}
          </span>
          <div className="flex items-center gap-2">
            {item.hasAudio && (
              <button
                type="button"
                onClick={() => playClip(item.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-border bg-white px-2.5 py-1 text-xs font-semibold text-teal-primary hover:bg-slate-50"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Play Audio</span>
              </button>
            )}
            <StatusBadge status={item.status} />
          </div>
        </div>

        <p className="text-lg font-semibold text-slate-text">
          {renderColloquialHighlighted(item.originalTamil, item.colloquial)}
        </p>

        {item.originalTamilBefore && (
          <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1">
            Original before correction: {item.originalTamilBefore}
          </p>
        )}

        {translit && (
          <p className="text-sm italic text-slate-secondary">
            Transliteration: {translit}
          </p>
        )}

        <p className="text-sm font-medium text-slate-text">
          English: {item.english || '—'}
          {item.translationProvider === 'gemini_fallback' && (
            <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
              Gemini fallback
            </span>
          )}
          {item.translationProvider === 'bhashini' && (
            <span className="ml-2 rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-primary">
              BHASHINI
            </span>
          )}
        </p>

        {item.flags && item.flags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {item.flags.map((f, idx) => (
              <span
                key={idx}
                className="rounded-md border border-amber-highlight/50 bg-amber-50 px-2 py-0.5 text-xs text-amber-900"
              >
                Ambiguous &ldquo;{f.word}&rdquo;: {f.meanings?.join(' / ')}
              </span>
            ))}
          </div>
        )}

        {item.literalGloss && (
          <div>
            <button
              type="button"
              onClick={() => toggleGloss(item.id)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-primary hover:underline"
            >
              {glossOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span>{glossOpen ? 'Hide literal word-by-word gloss' : 'Show literal word-by-word gloss'}</span>
            </button>
            {glossOpen && (
              <p className="mt-1 rounded-lg bg-slate-light px-3 py-2 text-xs text-slate-secondary border border-slate-border">
                {item.literalGloss}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-light flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-border bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-bold text-teal-primary">Sahaaya Vaani</h1>
            <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold tracking-wider text-slate-text">
              {sessionId}
            </span>
            <span className="text-xs font-medium text-slate-secondary">Tamil → English</span>
            <span className="rounded-full border border-slate-border bg-slate-light px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-text">
              {currentStage.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetDemo}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-border bg-white px-3 py-2 text-xs font-semibold text-slate-secondary hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={onEndSession}
              className="inline-flex items-center gap-1 rounded-lg border border-red-alert/40 bg-red-50 px-3 py-2 text-xs font-semibold text-red-alert hover:bg-red-100"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>End Session</span>
            </button>
          </div>
        </div>
      </header>

      {/* Red Flag Banner */}
      {redFlagTriggered && (
        <div className="border-b border-red-alert bg-red-alert px-4 py-3 text-white">
          <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <AlertOctagon className="h-6 w-6 shrink-0" />
              <div>
                <p className="text-sm font-bold">
                  RED FLAG DETECTED — Patient intake halted
                </p>
                <p className="text-xs text-red-100">
                  {redFlagDetails?.map(f => `${f.english} (${f.tamil})`).join(', ') || 'Urgent symptom reported'}
                </p>
              </div>
            </div>
            {redFlagAcknowledged ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-xs font-bold">
                <CheckCircle2 className="h-4 w-4" />
                Acknowledged
              </span>
            ) : (
              <button
                type="button"
                onClick={onAcknowledgeRedFlag}
                className="rounded-lg bg-white px-4 py-2 text-sm font-bold text-red-alert hover:bg-red-50"
              >
                Acknowledge Alert
              </button>
            )}
          </div>
        </div>
      )}

      {/* Needs Your Check Strip */}
      {note && note.needsCheck.length > 0 && (
        <div className="border-b border-amber-highlight/40 bg-amber-50 px-4 py-3">
          <div className="mx-auto max-w-7xl space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-highlight" />
              <span>Needs your check ({note.needsCheck.length})</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {note.needsCheck.map((item, idx) => (
                <button
                  key={`${item.questionId}-${idx}`}
                  type="button"
                  onClick={() => setSelectedSourceId(item.questionId)}
                  className="rounded-lg border border-amber-highlight/50 bg-white px-3 py-1.5 text-left text-xs hover:bg-amber-100/50"
                >
                  <span className="font-bold text-amber-900">{item.reason}:</span>{' '}
                  <span className="text-slate-text">{item.originalTamil || item.english}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content: Split screen >= 768px, horizontal snap swipe on phones */}
      <main className="mx-auto w-full max-w-7xl flex-1 p-4">
        {!note ? (
          <div className="rounded-2xl border border-slate-border bg-white p-8 text-center text-slate-secondary">
            Waiting for patient responses... Structured note will appear here live as the patient answers.
          </div>
        ) : (
          <div className="flex md:grid md:grid-cols-2 gap-4 overflow-x-auto snap-x-container">
            {/* Left: Structured Summary */}
            <section className="min-w-full md:min-w-0 snap-x-panel rounded-2xl border border-slate-border bg-white p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-border pb-3">
                <h2 className="text-base font-bold text-slate-text">Structured Clinical Summary</h2>
                <span className="text-xs text-slate-secondary">Tap any line for source</span>
              </div>

              {/* P1 SOAP (S) Subjective Note when Gemini is active */}
              {note.soapSubjective && (
                <div className="rounded-xl border border-teal-primary/30 bg-teal-50/40 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-primary">
                      SOAP — Subjective (S)
                    </span>
                    <span className="text-[11px] font-semibold text-teal-primary">Gemini (O/A/P doctor-only)</span>
                  </div>
                  {note.soapSubjective.hpi && (
                    <p className="text-sm text-slate-text">{note.soapSubjective.hpi}</p>
                  )}
                  {note.soapSubjective.sources?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {note.soapSubjective.sources.map((src, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setSelectedSourceId(src.questionId)}
                          className="rounded border border-teal-primary/30 bg-white px-2 py-0.5 text-xs text-teal-primary hover:bg-teal-50"
                        >
                          {src.fact} ({src.questionId})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Chief Complaint */}
              {note.chiefComplaint && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSourceId('chief_complaint');
                      setInlineSourceId(prev => (prev === 'chief_complaint' ? null : 'chief_complaint'));
                    }}
                    className={`w-full text-left rounded-xl border p-3 transition ${
                      selectedSourceId === 'chief_complaint'
                        ? 'border-teal-primary bg-teal-50/50'
                        : 'border-slate-border hover:bg-slate-light'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase text-slate-secondary">Chief Complaint</span>
                      <StatusBadge status={note.chiefComplaint.status} />
                    </div>
                    <p className="mt-1 text-base font-semibold text-slate-text">
                      {note.chiefComplaint.english || note.chiefComplaint.originalTamil}
                    </p>
                  </button>
                  {inlineSourceId === 'chief_complaint' && selectedSource && (
                    <div className="md:hidden pl-2">{renderSourceCard(selectedSource)}</div>
                  )}
                </div>
              )}

              {/* Symptoms */}
              {note.symptoms.length > 0 && (
                <div className="rounded-xl border border-slate-border p-3 space-y-1.5">
                  <span className="text-xs font-bold uppercase text-slate-secondary">Confirmed Symptoms</span>
                  <div className="flex flex-wrap gap-2">
                    {note.symptoms.map(s => (
                      <span
                        key={s.id}
                        className="rounded-lg bg-teal-primary/10 px-2.5 py-1 text-xs font-semibold capitalize text-teal-primary"
                      >
                        {s.id.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* HPI Details */}
              {note.hpiDetails.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-secondary">
                    History of Present Illness
                  </h3>
                  {note.hpiDetails.map(detail => {
                    const src = sourceItems.find(s => s.id === detail.questionId);
                    return (
                      <div key={detail.questionId} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSourceId(detail.questionId);
                            setInlineSourceId(prev =>
                              prev === detail.questionId ? null : detail.questionId
                            );
                          }}
                          className={`w-full text-left rounded-xl border p-3 transition ${
                            selectedSourceId === detail.questionId
                              ? 'border-teal-primary bg-teal-50/50'
                              : 'border-slate-border hover:bg-slate-light'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-secondary">
                              {detail.questionEnglish}
                            </span>
                            <StatusBadge status={detail.status} />
                          </div>
                          <p className="mt-1 text-sm font-semibold text-slate-text">
                            {detail.english || detail.originalTamil}
                          </p>
                        </button>
                        {inlineSourceId === detail.questionId && src && (
                          <div className="md:hidden pl-2">{renderSourceCard(src)}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Safety / Background */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-secondary">
                  Safety &amp; Background
                </h3>
                {[
                  { label: 'Allergies', detail: note.safety.allergies },
                  { label: 'Current Medicines', detail: note.safety.medicines },
                  { label: 'Past Medical History', detail: note.safety.conditions },
                  { label: 'Pregnancy', detail: note.safety.pregnancy },
                ]
                  .filter(row => row.detail !== null)
                  .map(row => {
                    const d = row.detail!;
                    const src = sourceItems.find(s => s.id === d.questionId);
                    return (
                      <div key={d.questionId} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSourceId(d.questionId);
                            setInlineSourceId(prev => (prev === d.questionId ? null : d.questionId));
                          }}
                          className={`w-full text-left rounded-xl border p-3 transition ${
                            selectedSourceId === d.questionId
                              ? 'border-teal-primary bg-teal-50/50'
                              : 'border-slate-border hover:bg-slate-light'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-secondary">{row.label}</span>
                            <StatusBadge status={d.status} />
                          </div>
                          <p className="mt-1 text-sm font-semibold text-slate-text">
                            {d.english || d.originalTamil}
                          </p>
                        </button>
                        {inlineSourceId === d.questionId && src && (
                          <div className="md:hidden pl-2">{renderSourceCard(src)}</div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </section>

            {/* Right: Source Panel */}
            <section className="min-w-full md:min-w-0 snap-x-panel rounded-2xl border border-slate-border bg-white p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-border pb-3">
                <h2 className="text-base font-bold text-slate-text">Patient Source Utterances</h2>
                <span className="text-xs text-slate-secondary">Tamil · Translit · Literal Gloss</span>
              </div>

              <div className="space-y-3">
                {sourceItems.map(item => renderSourceCard(item))}
              </div>
            </section>
          </div>
        )}
      </main>

      <DoctorP2Panel
        sessionId={sessionId}
        doctorToken={doctorToken}
        teachbackAnswer={teachbackAnswer}
        teachbackReviewed={teachbackReviewed}
        teachbackUnderstood={teachbackUnderstood}
        onTeachbackReviewed={onTeachbackReviewed}
      />
    </div>
  );
}
