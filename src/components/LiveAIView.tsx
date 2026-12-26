import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  PhoneCall,
  PhoneOff,
  Send,
  AlertCircle,
  Radio,
} from 'lucide-react';
import { float32ToPcmBase64, pcmBase64ToAudioBuffer } from '../lib/mediaUtils';

interface TranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface LiveAIViewProps {
  voiceName: string;
  language: string;
}

/** Downsample arbitrary browser mic sampleRate (e.g. 48kHz / 44.1kHz) to exact 16kHz PCM for Gemini Live */
function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)];
  }
  return out;
}

export function LiveAIView({ voiceName, language }: LiveAIViewProps) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [micActive, setMicActive] = useState(true);
  const [camActive, setCamActive] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [textInput, setTextInput] = useState('');
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [error, setError] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const micActiveRef = useRef(micActive);
  const speakerMutedRef = useRef(speakerMuted);
  const readyRef = useRef(false);
  const userEndedRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    micActiveRef.current = micActive;
  }, [micActive]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
  }, [speakerMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  useEffect(() => {
    return () => {
      endSession();
    };
  }, []);

  const createSafeAudioContext = (preferredRate?: number): AudioContext => {
    if (preferredRate) {
      try {
        return new AudioContext({ sampleRate: preferredRate });
      } catch {
        // Fallback for browsers that reject custom sampleRate
      }
    }
    return new AudioContext();
  };

  const clearScheduledAudio = () => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;
    setAiSpeaking(false);
  };

  const appendTranscript = (role: 'user' | 'assistant', chunk: string) => {
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        return [...prev.slice(0, -1), { ...last, text: `${last.text}${chunk}` }];
      }
      return [...prev, { id: `${Date.now()}_${Math.random()}`, role, text: chunk }];
    });
  };

  const stopCamera = () => {
    if (frameIntervalRef.current) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamActive(false);
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      camStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);

      // Stream JPEG frames at max 1 FPS per Gemini Live API guidelines
      frameIntervalRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const ws = wsRef.current;
        if (!readyRef.current || !video || !canvas || !ws || ws.readyState !== WebSocket.OPEN) return;
        if (video.videoWidth === 0 || video.videoHeight === 0) return;

        const targetW = 512;
        const scale = targetW / video.videoWidth;
        canvas.width = targetW;
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        const base64 = dataUrl.split(',')[1];
        if (base64) {
          ws.send(JSON.stringify({ type: 'video', video: base64 }));
        }
      }, 1000);
    } catch (err) {
      setError(err instanceof Error ? `Camera error: ${err.message}` : 'Unable to access camera.');
    }
  };

  const toggleCamera = () => {
    if (camActive) {
      stopCamera();
    } else {
      startCamera();
    }
  };

  const playPcmChunk = (base64: string) => {
    if (speakerMutedRef.current) return;
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const buffer = pcmBase64ToAudioBuffer(ctx, base64, 24000);
      if (!buffer) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const startAt = Math.max(ctx.currentTime + 0.025, nextStartTimeRef.current);
      source.start(startAt);
      nextStartTimeRef.current = startAt + buffer.duration;
      setAiSpeaking(true);

      activeSourcesRef.current.push(source);
      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
        if (activeSourcesRef.current.length === 0) {
          setAiSpeaking(false);
        }
      };
    } catch {
      // Skip malformed chunk safely
    }
  };

  const startMicCapture = async (inputCtx: AudioContext, ws: WebSocket) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicActive(false);
      setError('Microphone is unavailable in this browser — Live AI voice output and text chat are still active.');
      return;
    }
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (wsRef.current !== ws || userEndedRef.current) {
        micStream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = micStream;
      await inputCtx.resume().catch(() => {});

      const source = inputCtx.createMediaStreamSource(micStream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      // Route through a muted GainNode so raw mic does not echo back out of the user's speakers
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      processorRef.current = processor;
      silentGainRef.current = silentGain;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
      setMicActive(true);

      processor.onaudioprocess = (e) => {
        const raw = e.inputBuffer.getChannelData(0);
        if (!micActiveRef.current) {
          setMicLevel(0);
          return;
        }
        let sumSq = 0;
        for (let i = 0; i < raw.length; i += 8) {
          sumSq += raw[i] * raw[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, raw.length / 8));
        setMicLevel(Math.min(1, rms * 6));

        const currentWs = wsRef.current;
        if (!readyRef.current || !currentWs || currentWs !== ws || currentWs.readyState !== WebSocket.OPEN) return;
        const pcm16k = downsampleTo16k(raw, inputCtx.sampleRate);
        const pcmBase64 = float32ToPcmBase64(pcm16k);
        currentWs.send(JSON.stringify({ type: 'audio', audio: pcmBase64 }));
      };
    } catch (err) {
      // Do NOT tear down the Live AI session if mic permission is denied or missing
      setMicActive(false);
      const reason = err instanceof Error ? err.message : 'permission denied';
      setError(`Microphone unavailable (${reason}). You can still type below, share your camera, and hear LIKKU AI speak out loud.`);
    }
  };

  const startSession = async () => {
    if (connected || connecting) return;
    setError('');
    setConnecting(true);
    userEndedRef.current = false;
    readyRef.current = false;

    try {
      // Unlock BOTH AudioContexts synchronously inside the user gesture so spoken replies play reliably
      const outputCtx = createSafeAudioContext(24000);
      const inputCtx = createSafeAudioContext();
      outputCtxRef.current = outputCtx;
      inputCtxRef.current = inputCtx;
      outputCtx.resume().catch(() => {});
      inputCtx.resume().catch(() => {});

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${protocol}//${window.location.host}/ws/live?voice=${encodeURIComponent(voiceName)}&language=${encodeURIComponent(language)}`
      );
      wsRef.current = ws;

      // Client-side keepalive ping every 20s
      pingIntervalRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            audio?: string;
            text?: string;
            error?: string;
          };
          if (msg.type === 'ready') {
            readyRef.current = true;
            setConnected(true);
            setConnecting(false);
            outputCtxRef.current?.resume().catch(() => {});
          } else if (msg.type === 'audio' && msg.audio) {
            playPcmChunk(msg.audio);
          } else if (msg.type === 'inputTranscript' && msg.text) {
            appendTranscript('user', msg.text);
          } else if (msg.type === 'outputTranscript' && msg.text) {
            appendTranscript('assistant', msg.text);
          } else if (msg.type === 'interrupted') {
            clearScheduledAudio();
          } else if (msg.type === 'error') {
            setError(msg.error || 'Live AI encountered an error.');
            setConnecting(false);
          } else if (msg.type === 'closed') {
            endSession();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setError('Could not establish a real-time WebSocket connection to Live AI. Please retry or use Voice Assistant.');
        endSession();
      };

      ws.onclose = (ev) => {
        if (wsRef.current !== ws) return;
        readyRef.current = false;
        setConnected(false);
        setConnecting(false);
        if (!userEndedRef.current && ev.code !== 1000 && ev.code !== 1005) {
          setError((prev) => prev || `Live AI disconnected (code ${ev.code}). Tap Start Live AI to reconnect.`);
        }
      };

      // Request microphone without blocking the Live AI connection
      startMicCapture(inputCtx, ws);
    } catch (err) {
      setError(err instanceof Error ? `Live AI failed to start: ${err.message}` : 'Unable to start Live AI.');
      endSession();
    }
  };

  const endSession = () => {
    userEndedRef.current = true;
    readyRef.current = false;
    if (pingIntervalRef.current) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    stopCamera();
    clearScheduledAudio();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      silentGainRef.current.disconnect();
      silentGainRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      const socket = wsRef.current;
      wsRef.current = null;
      try {
        socket.close(1000, 'User ended session');
      } catch {
        // ignore
      }
    }
    setConnected(false);
    setConnecting(false);
    setMicLevel(0);
  };

  const sendTextToLive = () => {
    const trimmed = textInput.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    outputCtxRef.current?.resume().catch(() => {});
    wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
    appendTranscript('user', trimmed);
    setTextInput('');
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">Live AI — Voice &amp; Camera</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Talk naturally with LIKKU AI out loud and show your camera in real time.
            </p>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Voice: {voiceName} · {connected ? (aiSpeaking ? 'Speaking' : 'Listening') : connecting ? 'Connecting...' : 'Idle'}
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Camera / Voice Stage */}
          <div className="lg:col-span-7 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-[#070D19] overflow-hidden min-h-[420px]">
            <div className="relative flex-1 flex items-center justify-center bg-black/90">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${camActive ? 'block' : 'hidden'}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {!camActive && (
                <div className="text-center p-8 space-y-4">
                  <div
                    className={`w-28 h-28 mx-auto rounded-full border-2 flex items-center justify-center transition-transform duration-150 ${
                      aiSpeaking
                        ? 'border-[#D4AF37] scale-110 bg-[#D4AF37]/20'
                        : connected
                        ? 'border-blue-500 bg-blue-500/10'
                        : 'border-slate-700 bg-slate-900'
                    }`}
                  >
                    <Radio className={`w-10 h-10 ${aiSpeaking ? 'text-[#D4AF37]' : connected ? 'text-blue-400' : 'text-slate-500'}`} />
                  </div>
                  <div className="text-slate-200 space-y-2">
                    <p className="font-medium text-sm">
                      {connected
                        ? aiSpeaking
                          ? 'LIKKU AI is speaking — talk anytime to interrupt'
                          : 'Listening — speak naturally into your microphone'
                        : 'Click Start Live AI to begin a spoken conversation'}
                    </p>
                    {connected && micActive && (
                      <div className="w-40 h-1.5 mx-auto rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#D4AF37] transition-all duration-75"
                          style={{ width: `${Math.round(micLevel * 100)}%` }}
                        />
                      </div>
                    )}
                    <p className="text-xs text-slate-400">
                      Microphone &amp; camera permissions are requested only after you start.
                    </p>
                  </div>
                </div>
              )}

              {camActive && connected && (
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between px-3 py-2 rounded-lg bg-black/60 backdrop-blur text-xs text-slate-100">
                  <span>{aiSpeaking ? 'LIKKU AI is speaking...' : 'Listening to your voice...'}</span>
                  <div className="w-20 h-1.5 rounded-full bg-slate-700 overflow-hidden">
                    <div className="h-full bg-[#D4AF37]" style={{ width: `${Math.round(micLevel * 100)}%` }} />
                  </div>
                </div>
              )}
            </div>

            {/* Live Control Bar */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 p-4 bg-[#0B1222] border-t border-slate-800">
              {!connected ? (
                <button
                  type="button"
                  onClick={startSession}
                  disabled={connecting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  <PhoneCall className="w-4 h-4" />
                  {connecting ? 'Connecting...' : 'Start Live AI'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setMicActive((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                      micActive ? 'bg-slate-800 text-slate-100 hover:bg-slate-700' : 'bg-rose-600/20 text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    {micActive ? 'Mute Mic' : 'Unmute Mic'}
                  </button>

                  <button
                    type="button"
                    onClick={toggleCamera}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                      camActive ? 'bg-[#D4AF37] text-[#050A14]' : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                    }`}
                  >
                    {camActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                    {camActive ? 'Stop Camera' : 'Start Camera'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextMuted = !speakerMuted;
                      setSpeakerMuted(nextMuted);
                      if (nextMuted) {
                        clearScheduledAudio();
                      } else {
                        outputCtxRef.current?.resume().catch(() => {});
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 text-slate-100 hover:bg-slate-700 text-xs font-medium"
                  >
                    {speakerMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
                    {speakerMuted ? 'Speaker Off' : 'Speaker On'}
                  </button>

                  <button
                    type="button"
                    onClick={endSession}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    <PhoneOff className="w-4 h-4" />
                    End Session
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Transcript */}
          <div className="lg:col-span-5 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] min-h-[420px]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold">Live Conversation Transcript</span>
              {transcript.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTranscript([])}
                  className="text-xs text-slate-400 hover:text-[#D4AF37]"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm max-h-[360px]">
              {transcript.length === 0 ? (
                <div className="text-xs text-slate-400 space-y-2 py-4">
                  <p>Just speak naturally — LIKKU AI talks back out loud! Try:</p>
                  <ul className="list-disc pl-4 space-y-1">
                    <li>&ldquo;Hey LIKKU AI, who designed you?&rdquo;</li>
                    <li>Show a flower or object and ask what it is.</li>
                    <li>Show a math problem and ask for a step-by-step explanation.</li>
                    <li>Hold up a page from a book for a quick spoken summary.</li>
                  </ul>
                </div>
              ) : (
                transcript.map((line) => (
                  <div
                    key={line.id}
                    className={`p-2.5 rounded-lg text-xs leading-relaxed ${
                      line.role === 'user'
                        ? 'bg-blue-600/10 dark:bg-[#152445] text-slate-900 dark:text-slate-100 ml-6'
                        : 'bg-slate-100 dark:bg-[#070D19] text-slate-800 dark:text-slate-200 mr-6'
                    }`}
                  >
                    <span className="block text-[10px] font-semibold text-slate-400 mb-0.5">
                      {line.role === 'user' ? 'You' : 'LIKKU AI'}
                    </span>
                    {line.text}
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>

            <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendTextToLive()}
                disabled={!connected}
                placeholder={connected ? 'Type a message for LIKKU AI to speak...' : 'Connect to talk with Live AI'}
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] disabled:opacity-50"
              />
              <button
                type="button"
                onClick={sendTextToLive}
                disabled={!connected || !textInput.trim()}
                className="p-2 rounded-lg bg-[#D4AF37] text-[#050A14] disabled:opacity-45"
                aria-label="Send text"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
