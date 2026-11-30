import { useEffect, useState, useCallback } from 'react';
import { useAppState } from '../../state/AppContext';
import {
  getSessionInfo,
  getDoctorNote,
  endSession,
  acknowledgeRedFlag,
  resetDemo,
  DoctorNote,
  RedFlag,
} from '../../lib/api';
import { DoctorEntry } from './DoctorEntry';
import { CreateSession } from './CreateSession';
import { WaitingView } from './WaitingView';
import { ClinicalDashboard } from './ClinicalDashboard';

type DoctorScreen = 'entry' | 'create' | 'waiting' | 'dashboard';

export function DoctorApp() {
  const { state, dispatch } = useAppState();
  const [screen, setScreen] = useState<DoctorScreen>('entry');
  const [patientConnected, setPatientConnected] = useState(false);
  const [consentGiven, setConsentGiven] = useState(false);
  const [currentStage, setCurrentStage] = useState('waiting');
  const [redFlagTriggered, setRedFlagTriggered] = useState(false);
  const [redFlagDetails, setRedFlagDetails] = useState<RedFlag[] | null>(null);
  const [redFlagAcknowledged, setRedFlagAcknowledged] = useState(false);
  const [note, setNote] = useState<DoctorNote | null>(null);
  const [teachbackAnswer, setTeachbackAnswer] = useState<string | null>(null);
  const [teachbackReviewed, setTeachbackReviewed] = useState(false);
  const [teachbackUnderstood, setTeachbackUnderstood] = useState<boolean | undefined>(undefined);

  const session = state.doctorSession;

  const refreshSessionAndNote = useCallback(async () => {
    if (!session) return;
    try {
      const info = await getSessionInfo(session.sessionId, session.doctorToken, 'doctor');
      setPatientConnected(info.patientConnected);
      setConsentGiven(info.consentGiven);
      setCurrentStage(info.currentStage);
      setRedFlagTriggered(info.redFlagTriggered);
      setRedFlagDetails(info.redFlagDetails);
      setRedFlagAcknowledged(info.redFlagAcknowledged);
      if (info.teachbackAnswer) setTeachbackAnswer(info.teachbackAnswer);
      if (info.teachbackReviewed !== undefined) setTeachbackReviewed(info.teachbackReviewed);
      if (info.teachbackUnderstood !== undefined) setTeachbackUnderstood(info.teachbackUnderstood);

      if (info.consentGiven && (screen === 'waiting' || info.readbackStatus === 'done' || info.redFlagTriggered)) {
        if (info.readbackStatus === 'done' || info.redFlagTriggered) {
          setScreen('dashboard');
        }
      }

      if (info.consentGiven) {
        try {
          const n = await getDoctorNote(session.sessionId, session.doctorToken);
          setNote(n);
        } catch {
          // Note may not have answers yet
        }
      }
    } catch {
      // ignore transient errors
    }
  }, [session, screen]);

  // Subscribe to SSE + 2s polling fallback
  useEffect(() => {
    if (!session) return;
    let closed = false;
    let pollId: number | null = null;

    const es = new EventSource(`/api/session/${session.sessionId}/events`);
    const handleEvent = () => {
      refreshSessionAndNote();
    };

    es.addEventListener('patient_connected', handleEvent);
    es.addEventListener('consent', handleEvent);
    es.addEventListener('progress', handleEvent);
    es.addEventListener('red_flag', () => {
      setScreen('dashboard');
      refreshSessionAndNote();
    });
    es.addEventListener('readback_done', () => {
      setScreen('dashboard');
      refreshSessionAndNote();
    });
    es.addEventListener('note_ready', () => {
      setScreen('dashboard');
      refreshSessionAndNote();
    });
    es.addEventListener('teachback_answer', handleEvent);
    es.addEventListener('ended', handleEvent);

    es.onerror = () => {
      if (!pollId && !closed) {
        pollId = window.setInterval(refreshSessionAndNote, 2000);
      }
    };

    return () => {
      closed = true;
      es.close();
      if (pollId) window.clearInterval(pollId);
    };
  }, [session, refreshSessionAndNote]);

  const handleEndSession = async () => {
    if (!session) return;
    try {
      await endSession(session.sessionId, session.doctorToken);
    } catch {
      // ignore
    }
    dispatch({ type: 'RESET' });
    setNote(null);
    setRedFlagTriggered(false);
    setRedFlagDetails(null);
    setRedFlagAcknowledged(false);
    setScreen('entry');
  };

  const handleResetDemo = async () => {
    try {
      await resetDemo();
    } catch {
      // ignore
    }
    dispatch({ type: 'RESET' });
    setNote(null);
    setRedFlagTriggered(false);
    setRedFlagDetails(null);
    setRedFlagAcknowledged(false);
    setScreen('entry');
  };

  const handleAcknowledgeRedFlag = async () => {
    if (!session) return;
    try {
      await acknowledgeRedFlag(session.sessionId, session.doctorToken);
      setRedFlagAcknowledged(true);
    } catch {
      // ignore
    }
  };

  if (screen === 'entry') {
    return <DoctorEntry onEnter={() => setScreen('create')} />;
  }

  if (screen === 'create') {
    return (
      <CreateSession
        onBack={() => setScreen('entry')}
        onCreated={created => {
          dispatch({ type: 'SET_DOCTOR_SESSION', payload: created });
          setPatientConnected(false);
          setConsentGiven(false);
          setCurrentStage('waiting');
          setRedFlagTriggered(false);
          setRedFlagDetails(null);
          setRedFlagAcknowledged(false);
          setNote(null);
          setScreen('waiting');
        }}
      />
    );
  }

  if (screen === 'waiting' && session) {
    return (
      <WaitingView
        sessionId={session.sessionId}
        patientUrl={session.patientUrl}
        patientConnected={patientConnected}
        consentGiven={consentGiven}
        currentStage={currentStage}
        onEndSession={handleEndSession}
        onOpenDashboard={() => {
          refreshSessionAndNote();
          setScreen('dashboard');
        }}
      />
    );
  }

  if (screen === 'dashboard' && session) {
    return (
      <ClinicalDashboard
        sessionId={session.sessionId}
        doctorToken={session.doctorToken}
        currentStage={currentStage}
        note={note}
        redFlagTriggered={redFlagTriggered}
        redFlagDetails={redFlagDetails}
        redFlagAcknowledged={redFlagAcknowledged}
        teachbackAnswer={teachbackAnswer}
        teachbackReviewed={teachbackReviewed}
        teachbackUnderstood={teachbackUnderstood}
        onTeachbackReviewed={understood => {
          setTeachbackReviewed(true);
          setTeachbackUnderstood(understood);
        }}
        onAcknowledgeRedFlag={handleAcknowledgeRedFlag}
        onEndSession={handleEndSession}
        onResetDemo={handleResetDemo}
      />
    );
  }

  return <DoctorEntry onEnter={() => setScreen('create')} />;
}
