import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Mic,
  Square,
  Volume2,
  Edit3,
  Check,
  RotateCcw,
  PhoneCall,
  AlertOctagon,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import {
  joinSession,
  submitConsent,
  submitAnswer,
  fetchReadback,
  confirmReadback,
  getSessionInfo,
  transcribeAudio,
  submitTeachback,
  Question,
  ParsedAnswer,
  RedFlag,
  ReadbackItem,
  DraftedExplanation,
} from '../../lib/api';
import { getSpeechRecognitionCtor, playQuestionAudio, SpeechRecognitionLike } from '../../lib/speech';
import { blobToWavBase64 } from '../../lib/wav';
import { useAppState } from '../../state/AppContext';
import { ProviderBadges } from '../../components/ProviderBadges';

const AUTO_ADVANCE_MS = 1500;

interface Props {
  sessionCode: string;
  patientToken: string;
}

type MicState = 'idle' | 'listening' | 'processing' | 'complete' | 'error';

const DEMO_SCRIPTS: Record<string, { label: string; text: string }[]> = {
  chief_complaint: [
    { label: 'Fever & cough (3 days)', text: 'மூணு நாளா காய்ச்சல் இருமல் இருக்கு.' },
    { label: 'Mixed Tamil-English ("gas")', text: 'வயித்துல gas இருக்கு, ரொம்ப நாளா.' },
    { label: 'Red flag (Chest pain)', text: 'திடீரா நெஞ்சு வலி இருக்கு.' },
  ],
  fever_duration: [{ label: '3 days', text: 'மூணு நாளா' }],
  fever_temperature: [{ label: '101 degrees', text: '101 இருந்தது' }],
  cough_duration: [{ label: '3 days', text: 'மூணு நாளா' }],
  pain_location: [{ label: 'Stomach', text: 'வயிற்று வலி' }],
  pain_onset: [{ label: 'Yesterday', text: 'நேத்து காலையில' }],
  pain_radiation: [{ label: 'No spread', text: 'இல்ல' }],
  pain_trigger: [{ label: 'After eating', text: 'சாப்பிடும்போது' }],
  safety_allergies: [{ label: 'No allergies', text: 'இல்ல' }],
  safety_medicines: [{ label: 'Paracetamol tablet', text: 'tablet' }],
  safety_conditions: [{ label: 'BP and sugar', text: 'BP, sugar இருக்கு' }],
  bg_duration_overall: [{ label: '3 days', text: 'மூணு நாளா' }],
  _unclear: [{ label: 'Noisy/unclear turn', text: 'ம்ம்... சரியா தெரியல' }],
};

export function PatientView({ sessionCode, patientToken }: Props) {
  const { state, dispatch } = useAppState();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<string>('joining');
  const [question, setQuestion] = useState<Question | null>(null);
  const [questionNumber, setQuestionNumber] = useState(1);

  const [responseText, setResponseText] = useState('');
  const [micState, setMicState] = useState<MicState>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [audioModeNote, setAudioModeNote] = useState<string | null>(null);

  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);
  const [parsedChip, setParsedChip] = useState<ParsedAnswer | null>(null);
  const [pendingNext, setPendingNext] = useState<{
    nextQuestion: Question | null;
    stage: string;
    isReadback: boolean;
  } | null>(null);
  const [countdownMs, setCountdownMs] = useState<number | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [didYouSayPrompt, setDidYouSayPrompt] = useState<string | null>(null);

  const [redFlags, setRedFlags] = useState<RedFlag[]>([]);
  const [staffAlertDelivered, setStaffAlertDelivered] = useState(false);
  const [redFlagAcknowledged, setRedFlagAcknowledged] = useState(false);
  const [staffCallClicked, setStaffCallClicked] = useState(false);

  const [readbackItems, setReadbackItems] = useState<ReadbackItem[]>([]);
  const [readbackQuestion, setReadbackQuestion] = useState<{ tamil: string; english: string } | null>(null);
  const [readbackEditing, setReadbackEditing] = useState(false);
  const [corrections, setCorrections] = useState<Record<string, string>>({});

  // P2: Approved explanation + Teach-back
  const [approvedExplanation, setApprovedExplanation] = useState<DraftedExplanation | null>(null);
  const [teachbackText, setTeachbackText] = useState('');
  const [teachbackSubmitted, setTeachbackSubmitted] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [recordedAudioClip, setRecordedAudioClip] = useState<string | undefined>(undefined);
  const silenceTimerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    if (countdownIntervalRef.current) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setCountdownMs(null);
  }, []);

  const speakCurrentQuestion = useCallback(async (q: Question | null) => {
    if (!q) return;
    const mode = await playQuestionAudio(q.id, q.tamil, !!state.capabilities?.googleTts);
    if (mode === 'text_only') {
      setAudioModeNote('No Tamil voice on this device');
    } else {
      setAudioModeNote(null);
    }
  }, [state.capabilities?.googleTts]);

  // Join session on mount
  useEffect(() => {
    let active = true;
    joinSession(sessionCode, patientToken)
      .then(res => {
        if (!active) return;
        setQuestion(res.firstQuestion);
        setStage(res.firstQuestion?.stage || 'consent');
        setLoading(false);
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'Unable to join session');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionCode, patientToken]);

  // SSE + 2s polling fallback for session end / red flag acknowledgement
  useEffect(() => {
    if (!sessionCode || !patientToken) return;
    let closed = false;
    let pollId: number | null = null;
    const es = new EventSource(`/api/session/${sessionCode}/events`);

    es.addEventListener('ended', () => {
      setStage('ended');
    });
    es.addEventListener('red_flag_acknowledged', () => {
      setRedFlagAcknowledged(true);
      setStaffAlertDelivered(true);
    });
    es.addEventListener('explanation_approved', event => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as DraftedExplanation;
        setApprovedExplanation(data);
        setStage('explanation');
        const toSpeak = [data.tamil, data.medicinesTamil].filter(Boolean).join('. ');
        if (toSpeak) {
          playQuestionAudio(undefined, toSpeak, !!state.capabilities?.googleTts);
        }
      } catch {
        // ignore parse error
      }
    });
    es.onerror = () => {
      if (!pollId && !closed) {
        pollId = window.setInterval(() => {
          getSessionInfo(sessionCode, patientToken, 'patient')
            .then(info => {
              if (info.ended) setStage('ended');
              if (info.redFlagAcknowledged) {
                setRedFlagAcknowledged(true);
                setStaffAlertDelivered(true);
              }
              if (info.explanationApproved && info.approvedExplanation && !approvedExplanation) {
                setApprovedExplanation(info.approvedExplanation);
                setStage('explanation');
              }
            })
            .catch(() => {});
        }, 2000);
      }
    };

    return () => {
      closed = true;
      es.close();
      if (pollId) window.clearInterval(pollId);
    };
  }, [sessionCode, patientToken]);

  // Speak question whenever it changes (after consent)
  useEffect(() => {
    if (question && stage !== 'consent') {
      speakCurrentQuestion(question);
    }
  }, [question, stage, speakCurrentQuestion]);

  const loadReadback = useCallback(async () => {
    try {
      const rb = await fetchReadback(sessionCode, patientToken, 'patient');
      setReadbackItems(rb.items);
      setReadbackQuestion(rb.readbackQuestion);
      setStage('readback');
      setQuestion(null);
      await playQuestionAudio(undefined, rb.readbackQuestion.tamil, !!state.capabilities?.googleTts);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [sessionCode, patientToken, state.capabilities?.googleTts]);

  const advanceToNext = useCallback(
    (next: { nextQuestion: Question | null; stage: string; isReadback: boolean }) => {
      clearAutoAdvance();
      setParsedChip(null);
      setPendingNext(null);
      setDidYouSayPrompt(null);
      setRetryCount(0);
      setResponseText('');
      setRecordedAudioClip(undefined);
      setSelectedChoices([]);
      setMicState('idle');

      if (next.isReadback || next.stage === 'readback') {
        loadReadback();
      } else if (next.nextQuestion) {
        setQuestion(next.nextQuestion);
        setStage(next.stage);
        setQuestionNumber(n => n + 1);
      } else {
        setStage(next.stage);
      }
    },
    [clearAutoAdvance, loadReadback]
  );

  const handleConsent = async (agreed: boolean) => {
    try {
      const res = await submitConsent(sessionCode, patientToken, agreed);
      if (agreed && res.nextQuestion) {
        setQuestion(res.nextQuestion);
        setStage(res.stage);
        setQuestionNumber(1);
      } else {
        setStage('denied');
        setQuestion(null);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const stopDictation = useCallback(() => {
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    if (maxTimerRef.current) window.clearTimeout(maxTimerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setMicState(prev => (prev === 'listening' ? 'complete' : prev));
  }, []);

  const startBrowserSpeechRecognition = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicState('error');
      setMicError('Browser speech recognition unavailable (Chrome required). Type below or use Demo mode.');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'ta-IN';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;

      const resetSilence = () => {
        if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = window.setTimeout(() => {
          stopDictation();
        }, 2000);
      };

      rec.onresult = event => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + ' ';
        }
        setResponseText(combined.trim());
        resetSilence();
      };

      rec.onerror = event => {
        setMicState('error');
        setMicError(
          event.error === 'no-speech'
            ? "I couldn't hear you, please speak closer"
            : `Mic error: ${event.error}. You can type your answer below.`
        );
      };

      rec.onend = () => {
        setMicState(prev => (prev === 'listening' ? 'complete' : prev));
      };

      recognitionRef.current = rec;
      rec.start();
      setMicState('listening');
      resetSilence();
      maxTimerRef.current = window.setTimeout(() => stopDictation(), 30000);
    } catch {
      setMicState('error');
      setMicError('Could not start microphone. Type below or use Demo mode.');
    }
  };

  const startDictation = async () => {
    clearAutoAdvance();
    setMicError(null);

    // P1: Wispr Flow via MediaRecorder -> 16 kHz mono WAV -> /api/stt
    if (state.capabilities?.wispr && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];

        recorder.ondataavailable = e => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach(t => t.stop());
          mediaStreamRef.current = null;
          mediaRecorderRef.current = null;
          setMicState('processing');
          try {
            const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
            const wavBase64 = await blobToWavBase64(blob);
            setRecordedAudioClip(`data:audio/wav;base64,${wavBase64}`);
            const sttRes = await transcribeAudio(wavBase64);
            setResponseText(sttRes.text || '');
            setMicState('complete');
          } catch {
            // Fall back to browser speech recognition or manual text
            setMicState('error');
            setMicError('Wispr Flow STT failed; you can edit text below or retry.');
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
        setMicState('listening');
        maxTimerRef.current = window.setTimeout(() => stopDictation(), 30000);
        return;
      } catch {
        // Fall back to browser SpeechRecognition
      }
    }

    startBrowserSpeechRecognition();
  };

  const handleSubmitAnswer = async (opts?: {
    overrideText?: string;
    overrideValue?: unknown;
    declined?: boolean;
    forceNotUnderstood?: boolean;
  }) => {
    if (!question) return;
    clearAutoAdvance();
    setMicState('processing');

    try {
      const payload = {
        questionId: question.id,
        transcript: opts?.overrideText ?? responseText,
        value: opts?.overrideValue,
        inputType: question.inputType,
        audioClip: recordedAudioClip,
        declined: opts?.declined,
        forceNotUnderstood: opts?.forceNotUnderstood,
      };

      const res = await submitAnswer(sessionCode, patientToken, payload);

      if (res.redFlags.detected) {
        setRedFlags(res.redFlags.flags);
        setStaffAlertDelivered(!!res.staffAlertDelivered);
        setStage('red_flag');
        setQuestion(null);
        setMicState('idle');
        return;
      }

      if (opts?.declined || opts?.forceNotUnderstood || question.inputType === 'choice' || question.inputType === 'yesno') {
        advanceToNext({
          nextQuestion: res.nextQuestion,
          stage: res.stage,
          isReadback: res.isReadback,
        });
        return;
      }

      setParsedChip(res.parsed);
      setMicState('complete');

      if (res.parsed.status === 'understood') {
        const nextObj = {
          nextQuestion: res.nextQuestion,
          stage: res.stage,
          isReadback: res.isReadback,
        };
        setPendingNext(nextObj);

        if (AUTO_ADVANCE_MS > 0) {
          setCountdownMs(AUTO_ADVANCE_MS);
          const startedAt = Date.now();
          countdownIntervalRef.current = window.setInterval(() => {
            const left = Math.max(0, AUTO_ADVANCE_MS - (Date.now() - startedAt));
            setCountdownMs(left);
          }, 100);
          autoAdvanceTimerRef.current = window.setTimeout(() => {
            advanceToNext(nextObj);
          }, AUTO_ADVANCE_MS);
        }
      } else {
        // unsure or unknown
        if (retryCount >= 1) {
          // Second failed attempt -> store not_understood and move on
          const fallbackRes = await submitAnswer(sessionCode, patientToken, {
            questionId: question.id,
            transcript: payload.transcript,
            forceNotUnderstood: true,
          });
          advanceToNext({
            nextQuestion: fallbackRes.nextQuestion,
            stage: fallbackRes.stage,
            isReadback: fallbackRes.isReadback,
          });
        } else {
          setPendingNext({
            nextQuestion: res.nextQuestion,
            stage: res.stage,
            isReadback: res.isReadback,
          });
          setDidYouSayPrompt(res.parsed.originalTamil || responseText || 'this');
        }
      }
    } catch (err) {
      setMicState('error');
      setMicError((err as Error).message);
    }
  };

  const handleConfirmReadbackAll = async () => {
    try {
      await confirmReadback(
        sessionCode,
        patientToken,
        readbackItems.map(item => ({
          id: item.id,
          status: 'patient_confirmed',
        }))
      );
      setStage('complete');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSubmitCorrections = async () => {
    try {
      await confirmReadback(
        sessionCode,
        patientToken,
        readbackItems.map(item => {
          const corrected = corrections[item.id]?.trim();
          if (corrected) {
            return {
              id: item.id,
              status: 'patient_corrected',
              correctedValue: corrected,
              correctedTamil: corrected,
            };
          }
          return {
            id: item.id,
            status: 'patient_confirmed',
          };
        })
      );
      setStage('complete');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const micLabel =
    micState === 'listening'
      ? 'Listening...'
      : micState === 'processing'
      ? 'Processing...'
      : micState === 'complete'
      ? 'Dictation complete'
      : micState === 'error'
      ? 'Error'
      : 'Ready';

  const demoOptions = question
    ? [...(DEMO_SCRIPTS[question.id] || []), ...DEMO_SCRIPTS._unclear]
    : [];

  return (
    <div className="min-h-screen bg-slate-light py-4 px-3">
      <div className="mx-auto max-w-md rounded-2xl border border-slate-border bg-white shadow-sm overflow-hidden">
        {/* Header */}
        <header className="border-b border-slate-border bg-teal-primary px-4 py-3 text-white">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold tracking-tight">Sahaaya Vaani</h1>
              <p className="text-xs text-teal-100">Doctor: English · Patient: Tamil</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">
                Patient session
              </span>
              {stage !== 'consent' && stage !== 'joining' && stage !== 'readback' && stage !== 'complete' && stage !== 'red_flag' && (
                <span className="text-xs text-teal-100">Q{questionNumber}</span>
              )}
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <ProviderBadges capabilities={state.capabilities} compact />
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_DEMO_MODE', payload: !state.demoMode })}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                state.demoMode ? 'bg-amber-highlight text-slate-900' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {state.demoMode ? 'Demo Mode: ON' : 'Demo Mode'}
            </button>
          </div>
        </header>

        <main className="p-4 space-y-4">
          {loading && (
            <div className="py-12 text-center text-slate-secondary">Connecting to session {sessionCode}...</div>
          )}

          {error && (
            <div className="rounded-xl border border-red-alert/30 bg-red-50 p-4 text-red-alert text-sm">
              {error}
            </div>
          )}

          {/* Consent Screen */}
          {!loading && stage === 'consent' && question && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-border bg-slate-light p-4 space-y-3">
                <span className="inline-block rounded-md bg-teal-primary/10 px-2.5 py-1 text-xs font-semibold text-teal-primary">
                  Consent / ஒப்புதல்
                </span>
                <p className="text-2xl font-semibold leading-snug text-slate-text">{question.tamil}</p>
                <p className="text-sm text-slate-secondary">{question.english}</p>
                <p className="text-xs text-slate-secondary border-t border-slate-border pt-2">
                  Speech and text may be processed by external speech and AI services to produce transcripts and translations.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  onClick={() => handleConsent(true)}
                  className="min-h-[56px] w-full rounded-xl bg-teal-primary px-4 py-3 text-lg font-semibold text-white hover:bg-teal-800"
                >
                  ஆமா, சரி · Yes, I agree
                </button>
                <button
                  type="button"
                  onClick={() => handleConsent(false)}
                  className="min-h-[56px] w-full rounded-xl border border-slate-border bg-white px-4 py-3 text-lg font-semibold text-slate-text hover:bg-slate-50"
                >
                  வேண்டாம் · No, decline
                </button>
              </div>
            </div>
          )}

          {/* Denied or Ended */}
          {(stage === 'denied' || stage === 'ended') && (
            <div className="rounded-xl border border-slate-border bg-slate-light p-6 text-center space-y-2">
              <h2 className="text-xl font-bold text-slate-text">
                {stage === 'denied' ? 'Session Declined' : 'Session Ended'}
              </h2>
              <p className="text-sm text-slate-secondary">
                {stage === 'denied'
                  ? 'You declined to continue. Please speak with clinic staff directly.'
                  : 'This session has ended and temporary audio has been cleared.'}
              </p>
            </div>
          )}

          {/* Red-Flag Emergency Screen */}
          {stage === 'red_flag' && (
            <div className="rounded-xl border-2 border-red-alert bg-red-50 p-5 space-y-4">
              <div className="flex items-center gap-3 text-red-alert">
                <AlertOctagon className="h-8 w-8 shrink-0" />
                <div>
                  <h2 className="text-xl font-bold">அவசர கவனம் தேவை · Urgent Attention</h2>
                </div>
              </div>
              <p className="text-2xl font-semibold text-slate-text leading-snug">
                தயவுசெய்து அமைதியாக இருங்கள். உடனடியாக மருத்துவ ஊழியர்களை அணுகவும்.
              </p>
              <p className="text-sm text-slate-700">
                Please stay calm. Routine questions have stopped because a warning symptom was detected:
              </p>
              <ul className="list-disc pl-5 text-sm font-semibold text-red-alert">
                {redFlags.map(f => (
                  <li key={f.id}>
                    {f.tamil} ({f.english})
                  </li>
                ))}
              </ul>
              <div className="rounded-lg border border-red-alert/30 bg-white p-3 text-sm font-semibold">
                {redFlagAcknowledged
                  ? '✓ Doctor acknowledged alert / Staff alerted'
                  : staffAlertDelivered
                  ? '✓ Staff alerted on doctor dashboard'
                  : 'Please tap Call Staff or notify clinic staff immediately.'}
              </div>
              <button
                type="button"
                onClick={() => setStaffCallClicked(true)}
                className="min-h-[56px] w-full flex items-center justify-center gap-2 rounded-xl bg-red-alert px-4 py-3 text-lg font-bold text-white"
              >
                <PhoneCall className="h-5 w-5" />
                {staffCallClicked ? 'Calling Staff... / ஊழியர்களை அழைக்கிறது' : 'Call Staff / ஊழியர்களை அழைக்கவும்'}
              </button>
            </div>
          )}

          {/* Active Question Flow */}
          {!loading &&
            question &&
            !['consent', 'denied', 'ended', 'red_flag', 'readback', 'complete', 'explanation'].includes(stage) && (
              <div className="space-y-4">
                {/* Question Box */}
                <div className="rounded-xl border border-slate-border bg-slate-light p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-primary">
                      Question {String(questionNumber).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => speakCurrentQuestion(question)}
                      aria-label="Replay question"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-border bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-primary hover:bg-slate-50"
                    >
                      <Volume2 className="h-4 w-4" />
                      Repeat
                    </button>
                  </div>
                  <p className="text-[25px] font-semibold leading-snug text-slate-text">
                    {question.tamil}
                  </p>
                  <p className="text-sm text-slate-secondary">{question.english}</p>
                  {audioModeNote && (
                    <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                      {audioModeNote}
                    </p>
                  )}
                </div>

                {/* Choice / YesNo / Number non-voice buttons */}
                {(question.inputType === 'choice' || question.inputType === 'yesno') && question.options && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 gap-2">
                      {question.options.map(opt => {
                        const isMulti = question.id === 'symptom_selection';
                        const active = selectedChoices.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              if (isMulti) {
                                setSelectedChoices(prev =>
                                  prev.includes(opt.value)
                                    ? prev.filter(v => v !== opt.value)
                                    : [...prev, opt.value]
                                );
                              } else {
                                handleSubmitAnswer({
                                  overrideValue: opt.value,
                                  overrideText: opt.tamil,
                                });
                              }
                            }}
                            className={`min-h-[56px] w-full flex items-center justify-between rounded-xl border px-4 py-3 text-left text-lg font-semibold transition ${
                              active
                                ? 'border-teal-primary bg-teal-primary text-white'
                                : 'border-slate-border bg-white text-slate-text hover:bg-slate-50'
                            }`}
                          >
                            <span>{opt.tamil}</span>
                            <span className={`text-sm ${active ? 'text-teal-100' : 'text-slate-secondary'}`}>
                              {opt.english}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {question.id === 'symptom_selection' && (
                      <button
                        type="button"
                        disabled={selectedChoices.length === 0}
                        onClick={() =>
                          handleSubmitAnswer({
                            overrideValue: selectedChoices,
                            overrideText: selectedChoices.join(', '),
                          })
                        }
                        className="min-h-[56px] w-full rounded-xl bg-teal-primary px-4 py-3 text-lg font-bold text-white disabled:opacity-40"
                      >
                        Confirm Symptoms ({selectedChoices.length})
                      </button>
                    )}
                  </div>
                )}

                {question.inputType === 'number' && (
                  <div className="grid grid-cols-5 gap-2">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setResponseText(String(n));
                          handleSubmitAnswer({ overrideText: String(n) });
                        }}
                        className="min-h-[56px] rounded-xl border border-slate-border bg-white text-lg font-bold text-slate-text hover:border-teal-primary hover:bg-teal-primary/5"
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                )}

                {/* Patient Response Box */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-secondary">Your response (Tamil or text)</span>
                    <span
                      className={`rounded-full px-2 py-0.5 ${
                        micState === 'listening'
                          ? 'bg-red-100 text-red-alert'
                          : micState === 'error'
                          ? 'bg-red-100 text-red-alert'
                          : 'bg-slate-100 text-slate-secondary'
                      }`}
                    >
                      {micLabel}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={responseText}
                    onChange={e => {
                      clearAutoAdvance();
                      setResponseText(e.target.value);
                    }}
                    placeholder={responseText ? '' : 'தமிழில் பேசவும் அல்லது இங்கே தட்டச்சு செய்யவும்...'}
                    className="w-full rounded-xl border border-slate-border bg-white p-3 text-[21px] leading-snug text-slate-text focus:border-teal-primary focus:outline-none focus:ring-2 focus:ring-teal-primary/20"
                  />
                  {micError && <p className="text-xs font-medium text-red-alert">{micError}</p>}
                </div>

                {/* Parsed chip / Auto-advance countdown / Did you say */}
                {parsedChip && (
                  <div className="rounded-xl border border-slate-border bg-slate-light p-3 space-y-2">
                    {parsedChip.status === 'understood' ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-primary/10 px-3 py-1 text-sm font-semibold text-teal-primary">
                          <Check className="h-4 w-4" />
                          {parsedChip.english || String(parsedChip.value)} ✓
                        </span>
                        {countdownMs !== null && (
                          <span className="text-xs font-medium text-slate-secondary">
                            Continuing… tap Edit to change ({Math.ceil(countdownMs / 1000)}s)
                          </span>
                        )}
                      </div>
                    ) : didYouSayPrompt ? (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-slate-text">
                          Did you say &ldquo;{didYouSayPrompt}&rdquo;?
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => pendingNext && advanceToNext(pendingNext)}
                            className="min-h-[48px] flex-1 rounded-lg bg-teal-primary px-3 text-base font-semibold text-white"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRetryCount(c => c + 1);
                              setDidYouSayPrompt(null);
                              setParsedChip(null);
                              setResponseText('');
                            }}
                            className="min-h-[48px] flex-1 rounded-lg border border-slate-border bg-white px-3 text-base font-semibold text-slate-text"
                          >
                            No, retry
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDidYouSayPrompt(null);
                              setParsedChip(null);
                            }}
                            className="min-h-[48px] flex-1 rounded-lg border border-slate-border bg-white px-3 text-base font-semibold text-slate-text"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}

                {/* Large Mic Button */}
                <button
                  type="button"
                  onClick={micState === 'listening' ? stopDictation : startDictation}
                  className={`min-h-[64px] w-full flex items-center justify-center gap-3 rounded-xl px-4 py-4 text-lg font-bold text-white shadow-sm transition ${
                    micState === 'listening'
                      ? 'bg-red-alert animate-pulse'
                      : 'bg-teal-primary hover:bg-teal-800'
                  }`}
                >
                  {micState === 'listening' ? (
                    <>
                      <Square className="h-6 w-6 fill-current" />
                      <span>Tap to Stop Recording</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-6 w-6" />
                      <span>Tap to dictate · Speak naturally in Tamil</span>
                    </>
                  )}
                </button>

                {/* Demo Mode Quick Answer Buttons */}
                {(state.demoMode || !getSpeechRecognitionCtor()) && demoOptions.length > 0 && (
                  <div className="rounded-xl border border-amber-highlight/40 bg-amber-50 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <Sparkles className="h-4 w-4" />
                      <span>Play sample patient answer (Demo):</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {demoOptions.map(opt => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            clearAutoAdvance();
                            setResponseText(opt.text);
                          }}
                          className="rounded-lg border border-amber-highlight/50 bg-white px-3 py-1.5 text-xs font-semibold text-slate-text hover:bg-amber-100"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Buttons: Edit, Confirm, Repeat, Call Staff */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearAutoAdvance();
                      setParsedChip(null);
                      setPendingNext(null);
                    }}
                    className="min-h-[56px] flex items-center justify-center gap-2 rounded-xl border border-slate-border bg-white px-3 text-lg font-semibold text-slate-text hover:bg-slate-50"
                  >
                    <Edit3 className="h-5 w-5" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    disabled={!responseText.trim() || micState === 'processing'}
                    onClick={() => {
                      if (pendingNext) {
                        advanceToNext(pendingNext);
                      } else {
                        handleSubmitAnswer();
                      }
                    }}
                    className="min-h-[56px] flex items-center justify-center gap-2 rounded-xl bg-teal-primary px-3 text-lg font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
                  >
                    <Check className="h-5 w-5" />
                    <span>Confirm</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => speakCurrentQuestion(question)}
                    className="min-h-[56px] flex items-center justify-center gap-2 rounded-xl border border-slate-border bg-white px-3 text-lg font-semibold text-slate-text hover:bg-slate-50"
                  >
                    <RotateCcw className="h-5 w-5" />
                    <span>Repeat</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStaffCallClicked(true)}
                    className="min-h-[56px] flex items-center justify-center gap-2 rounded-xl border border-red-alert/40 bg-red-50 px-3 text-lg font-semibold text-red-alert hover:bg-red-100"
                  >
                    <PhoneCall className="h-5 w-5" />
                    <span>{staffCallClicked ? 'Staff Called' : 'Call Staff'}</span>
                  </button>
                </div>

                {question.canDecline && (
                  <button
                    type="button"
                    onClick={() => handleSubmitAnswer({ declined: true })}
                    className="min-h-[56px] w-full rounded-xl border border-slate-border bg-slate-50 px-4 text-lg font-medium text-slate-secondary hover:bg-slate-100"
                  >
                    சொல்ல விரும்பவில்லை · Prefer not to say
                  </button>
                )}
              </div>
            )}

          {/* Read-back Screen */}
          {stage === 'readback' && readbackQuestion && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-border bg-slate-light p-4 space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-primary">
                  Final Read-back
                </span>
                <p className="text-2xl font-semibold text-slate-text">{readbackQuestion.tamil}</p>
                <p className="text-sm text-slate-secondary">{readbackQuestion.english}</p>
              </div>

              <div className="space-y-2.5">
                {readbackItems.map(item => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-border bg-white p-3 space-y-2"
                  >
                    <p className="text-base font-semibold text-slate-text">{item.tamil}</p>
                    <p className="text-xs text-slate-secondary">{item.english}</p>
                    {readbackEditing && (
                      <input
                        type="text"
                        value={corrections[item.id] ?? ''}
                        onChange={e =>
                          setCorrections(prev => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Type correction in Tamil or English (leave blank if OK)"
                        className="w-full rounded-lg border border-amber-highlight bg-amber-50 px-3 py-2 text-base text-slate-text focus:outline-none"
                      />
                    )}
                  </div>
                ))}
              </div>

              {!readbackEditing ? (
                <div className="grid grid-cols-1 gap-3">
                  <button
                    type="button"
                    onClick={handleConfirmReadbackAll}
                    className="min-h-[56px] w-full rounded-xl bg-teal-primary px-4 py-3 text-lg font-bold text-white hover:bg-teal-800"
                  >
                    ஆமா, எல்லாம் சரி · Yes, all correct
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadbackEditing(true)}
                    className="min-h-[56px] w-full rounded-xl border border-amber-highlight bg-amber-50 px-4 py-3 text-lg font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    இல்ல, மாற்ற வேண்டும் · No, correct an item
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmitCorrections}
                  className="min-h-[56px] w-full rounded-xl bg-teal-primary px-4 py-3 text-lg font-bold text-white hover:bg-teal-800"
                >
                  Save Corrections &amp; Finish
                </button>
              )}
            </div>
          )}

          {/* Complete Screen (waiting for doctor explanation) */}
          {stage === 'complete' && (
            <div className="rounded-xl border border-teal-primary/30 bg-teal-50 p-6 text-center space-y-3">
              <ShieldCheck className="mx-auto h-10 w-10 text-teal-primary" />
              <h2 className="text-xl font-bold text-slate-text">நன்றி! · Thank you!</h2>
              <p className="text-sm text-slate-700">
                Your responses have been shared with your doctor. Please wait for the doctor&apos;s instructions.
              </p>
            </div>
          )}

          {/* P2: Doctor-Approved Explanation, Discharge Card & Teach-back */}
          {stage === 'explanation' && approvedExplanation && (
            <div className="space-y-4">
              <div className="rounded-xl border border-teal-primary/30 bg-teal-50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-teal-primary">
                    Doctor&apos;s Instructions
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      playQuestionAudio(
                        undefined,
                        [approvedExplanation.tamil, approvedExplanation.medicinesTamil].filter(Boolean).join('. '),
                        !!state.capabilities?.googleTts
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-primary/30 bg-white px-2.5 py-1 text-xs font-semibold text-teal-primary"
                  >
                    <Volume2 className="h-4 w-4" />
                    Speak
                  </button>
                </div>
                <p className="text-xl font-semibold leading-snug text-slate-text">
                  {approvedExplanation.tamil}
                </p>
                <p className="text-xs text-slate-secondary">{approvedExplanation.english}</p>

                {approvedExplanation.medicinesTamil && (
                  <pre className="whitespace-pre-wrap rounded-xl border border-slate-border bg-white p-3 text-sm font-semibold text-slate-text font-sans">
                    {approvedExplanation.medicinesTamil}
                  </pre>
                )}
              </div>

              {/* Teach-back Question */}
              <div className="rounded-xl border border-slate-border bg-white p-4 space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-primary">
                  Teach-back / புரிதல் சரிபார்ப்பு
                </span>
                <p className="text-xl font-semibold leading-snug text-slate-text">
                  மருத்துவர் சொன்னபடி மருந்துகளை எப்படி எடுத்துக்கொள்ள வேண்டும் என்று சொல்ல முடியுமா?
                </p>
                <p className="text-xs text-slate-secondary">
                  Can you tell me in your own words how you should take the medicines as the doctor explained?
                </p>

                {teachbackSubmitted ? (
                  <div className="rounded-lg bg-teal-50 border border-teal-primary/30 p-3 text-sm font-semibold text-teal-primary">
                    ✓ Teach-back sent to doctor for review. Thank you!
                  </div>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={teachbackText}
                      onChange={e => setTeachbackText(e.target.value)}
                      placeholder="தமிழில் தட்டச்சு செய்யவும் அல்லது பேசவும்..."
                      className="w-full rounded-xl border border-slate-border p-3 text-lg text-slate-text"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setTeachbackText('தினமும் காலை இரவு சாப்பாட்டுக்குப் பிறகு ஒரு மாத்திரை எடுத்துக்கொள்ளணும்.')
                        }
                        className="rounded-lg border border-amber-highlight/50 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900"
                      >
                        Play sample teach-back (Demo)
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!teachbackText.trim()}
                      onClick={async () => {
                        await submitTeachback(sessionCode, patientToken, teachbackText.trim());
                        setTeachbackSubmitted(true);
                      }}
                      className="min-h-[56px] w-full rounded-xl bg-teal-primary px-4 py-3 text-lg font-bold text-white hover:bg-teal-800 disabled:opacity-40"
                    >
                      Send Teach-back to Doctor
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {/* Always-visible Privacy Banner */}
        <footer className="border-t border-slate-border bg-slate-light px-4 py-3 text-center text-xs font-medium text-slate-secondary">
          Audio is not stored for model training or long-term use.
        </footer>
      </div>
    </div>
  );
}
