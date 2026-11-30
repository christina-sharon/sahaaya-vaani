import React, { createContext, useContext, useReducer, useEffect } from 'react';
import { Capabilities, getCapabilities } from '../lib/api';

export interface AppState {
  capabilities: Capabilities | null;
  demoMode: boolean;
  doctorSession: {
    sessionId: string;
    doctorToken: string;
    patientToken: string;
    patientUrl: string;
  } | null;
}

type Action =
  | { type: 'SET_CAPABILITIES'; payload: Capabilities }
  | { type: 'SET_DEMO_MODE'; payload: boolean }
  | { type: 'SET_DOCTOR_SESSION'; payload: AppState['doctorSession'] }
  | { type: 'RESET' };

const initialState: AppState = {
  capabilities: null,
  demoMode: false,
  doctorSession: null,
};

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_CAPABILITIES':
      return { ...state, capabilities: action.payload };
    case 'SET_DEMO_MODE':
      return { ...state, demoMode: action.payload };
    case 'SET_DOCTOR_SESSION':
      return { ...state, doctorSession: action.payload };
    case 'RESET':
      return { ...state, doctorSession: null };
    default:
      return state;
  }
}

const AppContext = createContext<{
  state: AppState;
  dispatch: React.Dispatch<Action>;
} | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);

  useEffect(() => {
    getCapabilities()
      .then(caps => dispatch({ type: 'SET_CAPABILITIES', payload: caps }))
      .catch(() => {
        dispatch({
          type: 'SET_CAPABILITIES',
          payload: {
            wispr: false,
            gemini: false,
            geminiModel: null,
            googleTts: false,
            bhashini: false,
            translationProvider: 'bhashini',
          },
        });
      });
  }, []);

  return (
    <AppContext.Provider value={{ state, dispatch }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppState must be used within AppProvider');
  return ctx;
}
