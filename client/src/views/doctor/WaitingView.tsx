import { QRCodeSVG } from 'qrcode.react';
import { ExternalLink, CheckCircle2, Clock, XCircle } from 'lucide-react';

interface Props {
  sessionId: string;
  patientUrl: string;
  patientConnected: boolean;
  consentGiven: boolean;
  currentStage: string;
  onEndSession: () => void;
  onOpenDashboard: () => void;
}

export function WaitingView({
  sessionId,
  patientUrl,
  patientConnected,
  consentGiven,
  currentStage,
  onEndSession,
  onOpenDashboard,
}: Props) {
  const localPatientPath = (() => {
    try {
      const u = new URL(patientUrl);
      return `${window.location.origin}${u.pathname}${u.search}`;
    } catch {
      return patientUrl;
    }
  })();

  const openPatientWindow = () => {
    window.open(localPatientPath, '_blank', 'noopener,noreferrer,width=440,height=840');
  };

  return (
    <div className="min-h-screen bg-slate-light flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl border border-slate-border bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-border pb-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-secondary">
              Session Code
            </span>
            <h2 className="text-3xl font-extrabold tracking-widest text-teal-primary">
              {sessionId}
            </h2>
          </div>
          <div className="text-right">
            <span className="text-xs font-medium text-slate-secondary">Languages</span>
            <p className="text-sm font-bold text-slate-text">Tamil → English</p>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-border bg-slate-light p-6 space-y-3">
          <div className="rounded-xl bg-white p-3 shadow-sm">
            <QRCodeSVG value={patientUrl} size={180} />
          </div>
          <p className="text-xs text-center text-slate-secondary">
            Scan on patient device (HTTPS/localhost required for mic) or open in a new window below.
          </p>
          <button
            type="button"
            onClick={openPatientWindow}
            className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border border-teal-primary bg-white px-4 py-2 text-sm font-bold text-teal-primary hover:bg-teal-50"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Open patient view in new window</span>
          </button>
        </div>

        <div className="space-y-2 rounded-xl border border-slate-border p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-secondary">Patient connected</span>
            <span className={`inline-flex items-center gap-1 font-semibold ${patientConnected ? 'text-teal-primary' : 'text-slate-500'}`}>
              {patientConnected ? <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
              {patientConnected ? 'Connected' : 'Waiting...'}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-secondary">Consent status</span>
            <span className={`inline-flex items-center gap-1 font-semibold ${consentGiven ? 'text-teal-primary' : 'text-slate-500'}`}>
              {consentGiven ? <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
              {consentGiven ? 'Agreed' : 'Pending'}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-secondary">Intake stage</span>
            <span className="font-semibold text-slate-text capitalize">{currentStage.replace(/_/g, ' ')}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onOpenDashboard}
            className="min-h-[56px] flex-1 rounded-xl bg-teal-primary px-4 py-3 text-base font-bold text-white hover:bg-teal-800"
          >
            Open Clinical Dashboard
          </button>
          <button
            type="button"
            onClick={onEndSession}
            className="min-h-[56px] inline-flex items-center gap-1.5 rounded-xl border border-red-alert/40 bg-red-50 px-4 py-3 text-base font-semibold text-red-alert hover:bg-red-100"
          >
            <XCircle className="h-5 w-5" />
            <span>End Session</span>
          </button>
        </div>
      </div>
    </div>
  );
}
