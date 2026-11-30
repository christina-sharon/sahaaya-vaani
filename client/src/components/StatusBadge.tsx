import { CheckCircle2, AlertTriangle, HelpCircle, MinusCircle, Edit3 } from 'lucide-react';

interface Props {
  status: string;
}

const STATUS_CONFIG: Record<string, { label: string; classes: string; Icon: typeof CheckCircle2 }> = {
  patient_confirmed: {
    label: 'Patient confirmed',
    classes: 'border-teal-primary/30 bg-teal-primary/10 text-teal-primary',
    Icon: CheckCircle2,
  },
  patient_corrected: {
    label: 'Patient corrected',
    classes: 'border-amber-highlight/40 bg-amber-highlight/10 text-amber-800',
    Icon: Edit3,
  },
  not_confirmed: {
    label: 'Not confirmed',
    classes: 'border-slate-border bg-slate-100 text-slate-700',
    Icon: AlertTriangle,
  },
  unknown: {
    label: 'Unknown',
    classes: 'border-amber-highlight/40 bg-amber-highlight/10 text-amber-800',
    Icon: HelpCircle,
  },
  declined: {
    label: 'Declined',
    classes: 'border-slate-border bg-slate-100 text-slate-600',
    Icon: MinusCircle,
  },
};

export function StatusBadge({ status }: Props) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.not_confirmed;
  const Icon = cfg.Icon;

  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${cfg.classes}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
