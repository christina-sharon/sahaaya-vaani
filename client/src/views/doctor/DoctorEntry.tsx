import { Mic, Stethoscope, RotateCcw } from 'lucide-react';
import { useAppState } from '../../state/AppContext';
import { ProviderBadges } from '../../components/ProviderBadges';
import { resetDemo } from '../../lib/api';

interface Props {
  onEnter: () => void;
}

export function DoctorEntry({ onEnter }: Props) {
  const { state, dispatch } = useAppState();

  const handleReset = async () => {
    try {
      await resetDemo();
      dispatch({ type: 'RESET' });
    } catch {
      dispatch({ type: 'RESET' });
    }
  };

  return (
    <div className="min-h-screen bg-slate-light flex items-center justify-center p-4">
      <div className="max-w-xl w-full rounded-2xl border border-slate-border bg-white p-8 shadow-sm space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-primary text-white">
            <Mic className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-text">Sahaaya Vaani</h1>
            <p className="text-sm text-slate-secondary">Voice-First Tamil → English Clinical Intake</p>
          </div>
        </div>

        <p className="text-base text-slate-text leading-relaxed">
          A communication bridge between Tamil-speaking patients and English-speaking doctors.
          Patients describe symptoms by voice in Tamil; doctors receive a patient-reviewed structured note
          with source Tamil, transliteration, literal gloss, and colloquial highlights.
        </p>

        <div className="rounded-xl border border-slate-border bg-slate-light p-4 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-secondary">
            Active Capabilities
          </p>
          <ProviderBadges capabilities={state.capabilities} />
          {state.capabilities &&
            !state.capabilities.wispr &&
            !state.capabilities.gemini &&
            !state.capabilities.bhashini &&
            !state.capabilities.googleTts && (
              <p className="text-xs font-medium text-amber-800 pt-1">
                API keys unavailable — running in keyless demo mode (browser speech, local Tamil lexicon, and pre-written templates).
              </p>
            )}
        </div>

        <div className="rounded-xl border border-amber-highlight/40 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Safety Notice:</strong> Supports communication only. Never diagnoses, prescribes, or
          replaces clinical judgment. Demo-grade local parser when API keys are not set.
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onEnter}
            className="min-h-[56px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-primary px-6 py-3 text-lg font-bold text-white hover:bg-teal-800"
          >
            <Stethoscope className="h-5 w-5" />
            <span>Enter Demo</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[56px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-border bg-white px-4 py-3 text-base font-semibold text-slate-secondary hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  );
}
