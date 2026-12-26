# LIKKU AI — Personal Multimodal AI Assistant

A full-stack multimodal AI workspace built with React, Vite, Tailwind CSS, Express, WebSockets, Firebase Auth/Firestore, and the Google Gemini API (`@google/genai`).

## Features
- **AI Chat & Photo Vision**: Streaming responses with Stop/Regenerate/Edit/Copy/Share/Read Aloud, drag-and-drop image/file uploads, and live camera capture.
- **Live AI (Real-Time Voice & Camera)**: Bidirectional WebSocket session bridged to `gemini-4-live` (16 kHz PCM input, 24 kHz gapless audio output, 1 FPS JPEG camera streaming, barge-in interruption handling, live transcript).
- **Voice Assistant**: Push-to-talk speech recognition (`gemini-3.5-transcribe`), conversational AI replies, and WAV speech synthesis (`gemini-3.8-flash-lite-tts`) with voice and speed controls.
- **AI Photo Editor**: Real generative image editing (`/api/images/edit`) with variations, download, gallery saving, and before/after comparison slider.
- **AI Image Studio**: Text-to-image and image-to-image generation (`/api/images/generate`) with aspect ratio, quality, style, and variation controls.
- **AI Video Studio**: Text-to-video and image-to-video animation powered by `gemini-omni-1.2-flash`, plus an integrated Gemini TTS voiceover generator.
- **Document & File Analysis**: Supports PDF, DOCX, XLSX, CSV, TXT, images, and source code files.
- **AI Coding Studio**: Generate, explain, debug, and optimize code with syntax highlighting, copy, download, and gallery save.
- **Personal AI Gallery**: Searchable, filterable collection with rename, download, and delete.
- **User Accounts & Sync**: Google sign-in and email/password authentication backed by Firebase Auth and owner-isolated Firestore rules.

## Environment Variables
Configure in **Settings > Secrets** (or local `.env` based on `.env.example`):
- `GEMINI_API_KEY`: Server-side Gemini API key (never exposed to browser code).
- `APP_URL`: Public application URL (auto-injected in AI Studio).
- `PORT`: Server port (default `3000`).

## Model & Tier Availability
- **Standard Gemini API Key**: Chat/Vision/Documents/Coding (`gemini-helium`, `gemini-3.5-flash-lite`), Live AI (`gemini-4-live`), Voice TTS (`gemini-3.8-flash-lite-tts`), and Transcription (`gemini-3.5-transcribe`).
- **Billing-Enabled (Paid) Gemini API Key**: Advanced reasoning (`gemini-4-neon`, `gemini-4-carbon`), AI Image Studio & Photo Editor (`gemini-3.1-flash-lite-image`, `gemini-nano-banana-3`), and AI Video Studio (`gemini-omni-1.2-flash`).

## Firebase Setup Notes
- Google Sign-In works immediately via `firebase-applet-config.json`.
- To enable Email/Password registration and password reset, toggle **Email/Password** on in the Firebase Console under **Authentication > Sign-in method**.
- Please review and test `firestore.rules` before sharing broadly.

## Scripts
- `npm run dev` — Runs Express + Vite middleware + Live WebSocket server on port 3000.
- `npm run build` — Builds client bundle (`dist/`) and server bundle (`dist/server.mjs`).
- `npm run start` — Starts the production server.
- `npm run lint` — Runs TypeScript type checks (`tsc --noEmit`).
