# Sahaaya Vaani ("a helping voice")

Sahaaya Vaani is a voice-first clinical intake communication web application designed for **Tamil-speaking patients** and **English-speaking doctors**. Patients describe their symptoms by voice in Tamil; doctors receive a patient-reviewed structured summary linked to the original Tamil utterances, transliteration, literal word-by-word gloss, and colloquial phrase highlights.

> **Not a Medical Device / Clinical Disclaimer:** Sahaaya Vaani supports communication only. It never diagnoses, prescribes, recommends treatment, or replaces clinical judgment. All clinical decisions rest solely with the treating clinician.

> **Tamil Text Review Status:** All Tamil strings in `server/data/` carry `"reviewed": false`. **Tamil text pending native-speaker review.**

> **Local Parser Notice:** When running without API keys, the local lexicon parser (`server/src/engine/lexicon.js`) is **demo-grade, not clinical**. Unknown phrases remain marked as unknown rather than guessed.

---

## Quick Start (Windows 11 + Docker Desktop, Zero Keys Required)

From a clean clone with **no `.env` file and no API keys**, the app starts in **Keyless Mode (P0)** on `http://localhost:3000`:

```powershell
git clone <repo-url>
cd <repo-folder>
docker compose up --build
# Open http://localhost:3000
```

Optional — to enable P1 keyed providers (Wispr Flow, BHASHINI, Gemini, Google Cloud TTS):

```powershell
copy .env.example .env
# Edit .env and fill in your API keys, then re-run:
docker compose up --build

# Optional one-time audio generation for question prompts (needs GOOGLE_TTS_API_KEY in .env):
docker run --rm -v "${PWD}:/work" -w /work --env-file .env node:22-alpine node server/scripts/generate-question-audio.mjs

# Stop containers:
docker compose down
```

---

## Keyless Mode (P0) vs Keyed Mode (P1)

| Capability | Keyless Mode (P0, Zero Keys) | Keyed Mode (P1, Optional) |
| --- | --- | --- |
| **Speech-to-Text** | Browser `SpeechRecognition` (`ta-IN`, Chrome) + editable text box + Demo script buttons | Wispr Flow Voice API (`WISPR_API_KEY`) |
| **Translation / Extraction** | Local closed-vocabulary lexicon parser + `colloquial.json` + pre-written English | BHASHINI (`ta` → `en`) + Gemini structured extraction & SOAP (S) note |
| **Spoken Tamil Prompts** | Pre-generated `/audio/ta/<questionId>.mp3` if present, else browser `speechSynthesis` (`ta-IN`), else visible text note | Google Cloud TTS (`GOOGLE_TTS_API_KEY`) |
| **Doctor Explanation (P2)** | Pre-written bilingual templates (`templates.json`) | BHASHINI English → Tamil + back-translation verification |

Missing keys never crash the app; `/api/capabilities` reports active providers and the UI displays `"key not set"` / fallback badges.

---

## Environment Variables

See `.env.example` for all variables:

- `PORT`: Server port (default `3000`)
- `PUBLIC_BASE_URL`: Base URL encoded in patient QR codes (default `http://localhost:3000`)
- `WISPR_API_KEY`: Wispr Flow STT API key (optional)
- `GEMINI_API_KEY`: Google Gemini API key (optional)
- `GEMINI_MODEL`: Gemini model name — no hardcoded default (optional)
- `GOOGLE_TTS_API_KEY`: Google Cloud TTS API key (optional)
- `GOOGLE_TTS_VOICE`: Override Tamil TTS voice name (optional)
- `TRANSLATION_PROVIDER`: `bhashini` (default) or `gemini`
- `BHASHINI_USER_ID`, `BHASHINI_ULCA_API_KEY`: BHASHINI ULCA credentials (optional)

---

## Architecture

- **Frontend (`client/`):** React 18, Vite 5, TypeScript, Tailwind CSS v3.4, `lucide-react`, `qrcode.react`. Routing via `window.location.pathname` (`/` for Doctor, `/p/:code?t=<token>` for Patient). State managed with React Context + `useReducer`.
- **Backend (`server/`):** Node 22, Express 4 (plain ESM JavaScript, no compile step), `zod` validation, in-memory `Map` session store (2-hour TTL), SSE (`/api/session/:id/events`) with 2-second polling fallback, and static serving of `client/dist`.
- **Safety & Privacy:**
  - Deterministic red-flag detection (`server/data/redflags.json`) runs locally on every transcript **before** any AI call.
  - Patient privacy banner: *"Audio is not stored for model training or long-term use."*
  - Consent notice: *"Speech and text may be processed by external speech and AI services to produce transcripts and translations."*
  - Temporary in-memory audio clips are cleared when the session ends or resets.

---

## Browser Notes & Known Limitations

- **Microphone Access:** Browsers require `localhost` or `HTTPS` for microphone access. A phone scanning the QR code over plain `http://<LAN-IP>` will not get microphone access; use **"Open patient view in new window"** on `localhost`, or serve over HTTPS / a tunnel.
- **Browser Speech Recognition:** Keyless `SpeechRecognition` (`ta-IN`) works in **Chrome** only. Other browsers automatically fall back to editable text input and Demo Mode sample buttons.
- **No Persistent Database:** Sessions live in server memory and expire after 2 hours (or on Reset / End Session).
