import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { createSession } from '../../lib/api';

interface Props {
  onCreated: (session: {
    sessionId: string;
    doctorToken: string;
    patientToken: string;
    patientUrl: string;
  }) => void;
  onBack: () => void;
}

export function CreateSession({ onCreated, onBack }: Props) {
  const [ageBand, setAgeBand] = useState<'child' | 'adult' | 'elderly'>('adult');
  const [sex, setSex] = useState<'female' | 'male' | 'prefer_not_to_say'>('prefer_not_to_say');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await createSession({
        patientLanguage: 'ta',
        doctorLanguage: 'en',
        ageBand,
        sex,
      });
      onCreated(res);
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-light flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl border border-slate-border bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-text">Start New Patient Session</h2>
          <button
            type="button"
            onClick={onBack}
            className="text-sm font-semibold text-slate-secondary hover:text-slate-text"
          >
            Back
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-border bg-slate-light p-3">
            <span className="text-xs font-semibold text-slate-secondary">Patient Language</span>
            <p className="text-base font-bold text-slate-text">Tamil (தமிழ்)</p>
          </div>
          <div className="rounded-xl border border-slate-border bg-slate-light p-3">
            <span className="text-xs font-semibold text-slate-secondary">Doctor Language</span>
            <p className="text-base font-bold text-slate-text">English</p>
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-semibold text-slate-text">Patient Age Band</label>
          <div className="grid grid-cols-3 gap-2">
            {(['child', 'adult', 'elderly'] as const).map(band => (
              <button
                key={band}
                type="button"
                onClick={() => setAgeBand(band)}
                className={`min-h-[48px] rounded-xl border px-3 py-2 text-sm font-semibold capitalize transition ${
                  ageBand === band
                    ? 'border-teal-primary bg-teal-primary text-white'
                    : 'border-slate-border bg-white text-slate-text hover:bg-slate-50'
                }`}
              >
                {band}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-semibold text-slate-text">
            Patient Sex <span className="text-xs font-normal text-slate-secondary">(determines pregnancy question)</span>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'female' as const, label: 'Female' },
              { id: 'male' as const, label: 'Male' },
              { id: 'prefer_not_to_say' as const, label: 'Prefer not' },
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSex(opt.id)}
                className={`min-h-[48px] rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                  sex === opt.id
                    ? 'border-teal-primary bg-teal-primary text-white'
                    : 'border-slate-border bg-white text-slate-text hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-alert/30 bg-red-50 p-3 text-sm text-red-alert">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={handleStart}
          className="min-h-[56px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-primary px-6 py-3 text-lg font-bold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          <span>{submitting ? 'Creating Session...' : 'Start Session'}</span>
          <ArrowRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
