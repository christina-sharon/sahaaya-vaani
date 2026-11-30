import { synthesizeSpeech } from './api';

/**
 * Browser SpeechRecognition & speechSynthesis helpers + P1 Google TTS fallback.
 */

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string; confidence: number };
  }>;
}

export function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function hasTamilVoice(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const voices = window.speechSynthesis.getVoices();
  return voices.some(v => v.lang.toLowerCase().startsWith('ta'));
}

/**
 * Play spoken Tamil prompt:
 * 1. Try pre-generated /audio/ta/<questionId>.mp3
 * 2. If useGoogleTts is true, call /api/tts (Google Cloud TTS)
 * 3. Fallback to browser speechSynthesis (ta-IN) if Tamil voice exists
 * 4. Return 'text_only' if none is available
 */
export async function playQuestionAudio(
  questionId: string | undefined,
  tamilText: string,
  useGoogleTts = false
): Promise<'mp3' | 'google_tts' | 'tts' | 'text_only'> {
  if (questionId) {
    try {
      const url = `/audio/ta/${questionId}.mp3`;
      const res = await fetch(url, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('audio')) {
        const audio = new Audio(url);
        await audio.play();
        return 'mp3';
      }
    } catch {
      // Fall through to Google TTS or speechSynthesis
    }
  }

  if (useGoogleTts && tamilText) {
    try {
      const { audioContent } = await synthesizeSpeech(tamilText);
      if (audioContent) {
        const audio = new Audio(`data:audio/mp3;base64,${audioContent}`);
        await audio.play();
        return 'google_tts';
      }
    } catch {
      // Fall through to browser speechSynthesis
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const voices = window.speechSynthesis.getVoices();
    const tamilVoice = voices.find(v => v.lang.toLowerCase().startsWith('ta'));
    if (tamilVoice) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(tamilText);
      utterance.lang = 'ta-IN';
      utterance.voice = tamilVoice;
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
      return 'tts';
    }
  }

  return 'text_only';
}
