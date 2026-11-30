import { Capabilities } from '../lib/api';

interface Props {
  capabilities: Capabilities | null;
  compact?: boolean;
}

export function ProviderBadges({ capabilities, compact = false }: Props) {
  if (!capabilities) return null;

  const isKeyless =
    !capabilities.wispr &&
    !capabilities.gemini &&
    !capabilities.bhashini &&
    !capabilities.googleTts;

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-border bg-white px-2.5 py-1 text-xs font-medium text-slate-secondary">
        <span className={`h-2 w-2 rounded-full ${isKeyless ? 'bg-amber-highlight' : 'bg-teal-primary'}`} />
        {isKeyless ? 'Keys unavailable (Keyless Demo)' : 'Keyed Mode (P1/P2)'}
      </span>
    );
  }

  const items = [
    { label: 'STT: Wispr Flow', active: capabilities.wispr, fallback: 'keys unavailable · Browser / Demo' },
    { label: 'Translation: BHASHINI', active: capabilities.bhashini, fallback: capabilities.gemini ? 'Gemini fallback' : 'keys unavailable · Local Lexicon' },
    { label: 'Extraction: Gemini', active: capabilities.gemini, fallback: capabilities.geminiStatus || 'key not set' },
    { label: 'TTS: Google Tamil', active: capabilities.googleTts, fallback: 'keys unavailable · Browser / MP3' },
  ];

  return (
    <div className="flex flex-wrap gap-2">
      {items.map(item => (
        <span
          key={item.label}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
            item.active
              ? 'border-teal-primary/30 bg-teal-primary/10 text-teal-primary'
              : 'border-slate-border bg-white text-slate-secondary'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${item.active ? 'bg-teal-primary' : 'bg-slate-400'}`} />
          {item.label}: {item.active ? 'Active' : item.fallback}
        </span>
      ))}
    </div>
  );
}
