import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, VolumeX, Loader2, AlertCircle, Volume2 } from 'lucide-react';
import { streamChat } from '../lib/mediaUtils';

const VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

interface Turn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface VoiceAssistantViewProps {
  model: string;
  voiceName: string;
  onVoiceChange: (v: string) => void;
  speechRate: number;
  onSpeechRateChange: (r: number) => void;
  language: string;
}

const LANGUAGE_LOCALES: Record<string, string> = {
  English: 'en-US',
  Hindi: 'hi-IN',
  Kannada: 'kn-IN',
  Spanish: 'es-ES',
  French: 'fr-FR',
  German: 'de-DE',
  Japanese: 'ja-JP',
  Arabic: 'ar-SA',
};

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

export function VoiceAssistantView({
  model,
  voiceName,
  onVoiceChange,
  speechRate,
  onSpeechRateChange,
  language,
}: VoiceAssistantViewProps) {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    return () => {
      stopAudio();
      mediaRecorderRef.current?.stream?.getTracks().forEach((t) => t.stop());
      playbackCtxRef.current?.close().catch(() => {});
      playbackCtxRef.current = null;
    };
  }, []);

  const ensurePlaybackCtx = () => {
    if (!playbackCtxRef.current) {
      playbackCtxRef.current = new AudioContext();
    }
    if (playbackCtxRef.current.state === 'suspended') {
      playbackCtxRef.current.resume().catch(() => {});
    }
    return playbackCtxRef.current;
  };

  const stopAudio = () => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
      } catch {
        // ignore
      }
      activeSourceRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setSpeaking(false);
  };

  const startRecording = async () => {
    setError('');
    stopAudio();
    // Unlock audio playback synchronously inside the user gesture
    ensurePlaybackCtx();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const preferredMime = pickRecorderMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        if (blob.size < 256) {
          setError('Recording was too short or empty. Tap the mic, speak a sentence, then tap again.');
          return;
        }
        await handleRecordedAudio(blob, cleanMime);
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? `Microphone error: ${err.message}` : 'Microphone access denied.');
    }
  };

  const stopRecording = () => {
    // Re-unlock playback on the stop gesture as well
    ensurePlaybackCtx();
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  };

  const handleRecordedAudio = async (blob: Blob, cleanMime: string) => {
    setProcessing(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read audio recording.'));
        reader.readAsDataURL(blob);
      });

      // 1. Transcribe with Gemini 3.5 Transcribe
      const trRes = await fetch('/api/audio/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioData: dataUrl, mimeType: cleanMime }),
      });
      const trJson = await trRes.json();
      if (!trRes.ok) throw new Error(trJson.error || 'Transcription failed.');
      const spokenText = (trJson.text || '').trim();
      if (!spokenText) {
        setError('No speech detected. Try speaking a bit closer to your microphone.');
        return;
      }

      const userTurn: Turn = { id: `u_${Date.now()}`, role: 'user', text: spokenText };
      const historyForApi = turns.slice(-10).map((t) => ({ role: t.role, text: t.text }));
      setTurns((prev) => [...prev, userTurn]);

      // 2. Get AI response
      let reply = '';
      await streamChat({
        model,
        mode: 'voice',
        prompt: spokenText,
        history: historyForApi,
        thinkingLevel: 'minimal',
        systemInstruction: `Reply concisely and conversationally in ${language}, suited for spoken audio playback. Avoid markdown symbols.`,
        onDelta: (chunk) => {
          reply += chunk;
        },
      });

      const assistantTurn: Turn = { id: `a_${Date.now()}`, role: 'assistant', text: reply.trim() };
      setTurns((prev) => [...prev, assistantTurn]);

      // 3. Speak via Gemini TTS
      if (reply.trim()) {
        await speakText(reply.trim());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice request failed.');
    } finally {
      setProcessing(false);
    }
  };

  const speakText = async (text: string) => {
    stopAudio();
    const locale = LANGUAGE_LOCALES[language] || 'en-US';
    const res = await fetch('/api/audio/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 4000), voice: voiceName, language: locale }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Speech synthesis failed.');
    }
    const arrayBuffer = await res.arrayBuffer();
    try {
      const ctx = ensurePlaybackCtx();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.playbackRate.value = speechRate;
      src.connect(ctx.destination);
      activeSourceRef.current = src;
      setSpeaking(true);
      src.onended = () => {
        if (activeSourceRef.current === src) activeSourceRef.current = null;
        setSpeaking(false);
      };
      src.start(0);
    } catch {
      const blob = new Blob([arrayBuffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = speechRate;
      audioRef.current = audio;
      setSpeaking(true);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      await audio.play();
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">AI Voice Assistant</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Push-to-talk speech recognition, Gemini reasoning, and natural spoken WAV playback.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="text-slate-500">Voice</span>
              <select
                value={voiceName}
                onChange={(e) => onVoiceChange(e.target.value)}
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1222]"
              >
                {VOICES.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-slate-500">Speed</span>
              <input
                type="range"
                min={0.75}
                max={1.5}
                step={0.05}
                value={speechRate}
                onChange={(e) => onSpeechRateChange(Number(e.target.value))}
                className="w-20 accent-[#D4AF37]"
              />
              <span className="tabular-nums w-8">{speechRate.toFixed(2)}x</span>
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-8 flex flex-col items-center gap-5 text-center">
          <button
            type="button"
            disabled={processing}
            onClick={recording ? stopRecording : startRecording}
            className={`w-24 h-24 rounded-full flex items-center justify-center transition-all ${
              recording
                ? 'bg-rose-600 text-white scale-105'
                : 'bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14]'
            } disabled:opacity-50`}
            aria-label={recording ? 'Stop recording' : 'Start recording'}
          >
            {processing ? (
              <Loader2 className="w-8 h-8 animate-spin" />
            ) : recording ? (
              <Square className="w-8 h-8 fill-current" />
            ) : (
              <Mic className="w-9 h-9" />
            )}
          </button>

          <p className="text-sm font-medium">
            {processing
              ? 'Transcribing and generating spoken reply...'
              : recording
              ? 'Recording — tap again when finished speaking'
              : 'Tap the microphone to ask LIKKU AI a question'}
          </p>

          {speaking && (
            <button
              type="button"
              onClick={stopAudio}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:border-rose-500 hover:text-rose-500"
            >
              <VolumeX className="w-4 h-4" />
              Stop Speaking
            </button>
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-500">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 space-y-3">
          <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Conversation Transcript</h2>
          {turns.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No voice turns yet.</p>
          ) : (
            <div className="space-y-3">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`p-3 rounded-lg text-sm flex items-start justify-between gap-3 ${
                    turn.role === 'user'
                      ? 'bg-blue-600/10 dark:bg-[#152445]'
                      : 'bg-slate-50 dark:bg-[#070D19]'
                  }`}
                >
                  <div>
                    <span className="block text-[11px] font-semibold text-slate-400 mb-0.5">
                      {turn.role === 'user' ? 'You' : 'LIKKU AI'}
                    </span>
                    <p>{turn.text}</p>
                  </div>
                  {turn.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => speakText(turn.text).catch((e) => setError(e.message))}
                      className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 shrink-0"
                      title="Replay speech"
                    >
                      <Volume2 className="w-4 h-4 text-[#D4AF37]" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
