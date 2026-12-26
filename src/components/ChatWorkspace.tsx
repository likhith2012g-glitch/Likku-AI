import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Square,
  ImagePlus,
  Camera,
  Paperclip,
  X,
  Copy,
  Check,
  RotateCcw,
  Pencil,
  Share2,
  Volume2,
  VolumeX,
  Loader2,
  FileText,
  Sparkles,
} from 'lucide-react';
import {
  BRAND_ASSETS,
  TEXT_MODELS,
  type AttachmentItem,
  type ChatMessage,
  type ChatMode,
} from '../types';
import { filesToAttachments, formatBytes, streamChat } from '../lib/mediaUtils';
import { makeId } from '../lib/storage';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  onMessagesChange: (next: ChatMessage[]) => void;
  onPersistTurn: (userMsg: ChatMessage, assistantMsg: ChatMessage, isFirstTurn: boolean) => Promise<void>;
  model: string;
  onModelChange: (model: string) => void;
  mode?: ChatMode;
  voiceName: string;
  language: string;
  onQuickNavigate?: (target: 'image-studio' | 'photo-editor' | 'video-studio' | 'live-ai') => void;
}

const STARTER_PROMPTS = [
  { label: 'Analyze a photo', prompt: 'Upload an image using the camera or photo button and ask me to identify objects, read text, or explain diagrams.' },
  { label: 'Write clean code', prompt: 'Build a responsive React dashboard card with TypeScript and Tailwind CSS.' },
  { label: 'Solve math step by step', prompt: 'Solve the integral of x * e^(2x) dx step by step and verify by differentiating.' },
  { label: 'Draft an executive brief', prompt: 'Write a concise product launch announcement for a multimodal AI assistant.' },
];

export function ChatWorkspace({
  messages,
  onMessagesChange,
  onPersistTurn,
  model,
  onModelChange,
  mode = 'chat',
  voiceName,
  language,
  onQuickNavigate,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [responseSpeed, setResponseSpeed] = useState<'minimal' | 'medium' | 'high'>('minimal');
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [providers, setProviders] = useState<{ openai: boolean; groq: boolean }>({ openai: false, groq: false });
  const [healthLoaded, setHealthLoaded] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        const openai = Boolean(data.openaiConfigured);
        const groq = Boolean(data.groqConfigured);
        setProviders({ openai, groq });
        setHealthLoaded(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!healthLoaded) return;
    if ((model.startsWith('openai:') && !providers.openai) || (model.startsWith('groq:') && !providers.groq)) {
      onModelChange('gemini-3.5-flash-lite');
    }
  }, [healthLoaded, model, providers.openai, providers.groq, onModelChange]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopCamera();
      stopSpeaking();
    };
  }, []);

  const stopSpeaking = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setSpeakingId(null);
    setTtsLoadingId(null);
  };

  const handleSpeak = async (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    setTtsLoadingId(msg.id);
    setError('');
    try {
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: msg.text.slice(0, 4000),
          voice: voiceName,
          language: language === 'English' ? 'en-US' : 'en-US',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Voice playback failed.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      setSpeakingId(msg.id);
      setTtsLoadingId(null);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeakingId(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setSpeakingId(null);
      };
      await audio.play();
    } catch (err) {
      setTtsLoadingId(null);
      setError(err instanceof Error ? err.message : 'Unable to generate speech.');
    }
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    setError('');
    try {
      const added = await filesToAttachments(files);
      setAttachments((prev) => [...prev, ...added].slice(0, 6));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach file.');
    }
  };

  const openCamera = async () => {
    setError('');
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      setCameraOpen(false);
      setError(err instanceof Error ? `Camera unavailable: ${err.message}` : 'Camera permission denied.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setAttachments((prev) =>
      [
        ...prev,
        {
          id: makeId('cam'),
          name: `camera-capture-${Date.now()}.jpg`,
          mimeType: 'image/jpeg',
          size: Math.round((dataUrl.length * 3) / 4),
          data: dataUrl,
          previewUrl: dataUrl,
        },
      ].slice(0, 6)
    );
    stopCamera();
  };

  const sendMessage = async (
    overridePrompt?: string,
    overrideHistory?: ChatMessage[],
    overrideAttachments?: AttachmentItem[]
  ) => {
    const text = (overridePrompt ?? input).trim();
    const activeAttachments = overrideAttachments ?? attachments;
    if ((!text && activeAttachments.length === 0) || isStreaming) return;

    setError('');
    const baseHistory = overrideHistory ?? messages;
    const isFirstTurn = baseHistory.length === 0;
    const convId = baseHistory[0]?.conversationId || makeId('conv');

    const userMsg: ChatMessage = {
      id: makeId('msg'),
      conversationId: convId,
      role: 'user',
      text: text || 'Please analyze the attached file(s).',
      attachmentNames: activeAttachments.map((a) => a.name),
      localAttachments: activeAttachments,
      createdAt: Date.now(),
    };

    const assistantMsg: ChatMessage = {
      id: makeId('msg'),
      conversationId: convId,
      role: 'assistant',
      text: '',
      model,
      createdAt: Date.now(),
    };

    if (!overridePrompt) setInput('');
    if (!overrideAttachments) setAttachments([]);

    const workingMessages = [...baseHistory, userMsg, assistantMsg];
    onMessagesChange(workingMessages);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    let assembled = '';
    try {
      await streamChat({
        model,
        mode,
        prompt: userMsg.text,
        history: baseHistory.slice(-12).map((m) => ({ role: m.role, text: m.text })),
        attachments: activeAttachments,
        thinkingLevel: responseSpeed,
        signal: controller.signal,
        onDelta: (chunk) => {
          assembled += chunk;
          onMessagesChange([
            ...baseHistory,
            userMsg,
            { ...assistantMsg, text: assembled },
          ]);
        },
      });

      const finalAssistant = { ...assistantMsg, text: assembled || 'No text returned.' };
      onMessagesChange([...baseHistory, userMsg, finalAssistant]);
      await onPersistTurn(userMsg, finalAssistant, isFirstTurn);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (assembled) {
          const stoppedAssistant = { ...assistantMsg, text: assembled };
          onMessagesChange([...baseHistory, userMsg, stoppedAssistant]);
          await onPersistTurn(userMsg, stoppedAssistant, isFirstTurn);
        }
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to reach Gemini API.';
        setError(msg);
        onMessagesChange([...baseHistory, userMsg]);
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleRegenerate = async (assistantIndex: number) => {
    if (isStreaming) return;
    const prevUserIndex = assistantIndex - 1;
    if (prevUserIndex < 0) return;
    const targetUser = messages[prevUserIndex];
    const priorHistory = messages.slice(0, prevUserIndex);
    await sendMessage(targetUser.text, priorHistory, targetUser.localAttachments ?? []);
  };

  const handleSaveEdit = async (userIndex: number) => {
    if (!editDraft.trim() || isStreaming) return;
    const priorHistory = messages.slice(0, userIndex);
    const originalAtts = messages[userIndex]?.localAttachments ?? [];
    setEditingId(null);
    await sendMessage(editDraft.trim(), priorHistory, originalAtts);
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleShare = async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'LIKKU AI Response', text });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(text);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="flex flex-col h-full relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={onDrop}
    >
      {/* Drag overlay */}
      {isDragging && (
        <div className="absolute inset-3 z-30 rounded-xl border-2 border-dashed border-[#D4AF37] bg-[#050A14]/80 flex flex-col items-center justify-center text-white pointer-events-none">
          <ImagePlus className="w-8 h-8 text-[#D4AF37] mb-2" />
          <p className="text-sm font-medium">Drop images or documents to ask LIKKU AI</p>
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-6">
        {messages.length === 0 ? (
          <div className="max-w-3xl mx-auto flex flex-col items-center justify-center min-h-[60vh] text-center space-y-6">
            <div className="w-full relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#070E1D]">
              <img
                src={BRAND_ASSETS.studioBackdrop}
                alt="LIKKU AI Workspace"
                referrerPolicy="no-referrer"
                className="w-full h-44 sm:h-52 object-cover opacity-55"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050A14] via-[#050A14]/55 to-transparent" />
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
                <img
                  src={BRAND_ASSETS.logo}
                  alt="LIKKU AI Emblem"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-cover border border-[#D4AF37]/55 mb-3 shadow-lg"
                />
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide likku-gold-text">
                  LIKKU AI
                </h1>
                <p className="mt-1 text-sm text-slate-300 max-w-md">
                  Ask anything, upload photos for analysis, inspect documents, write code, or talk live.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-left">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => setInput(item.prompt)}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] hover:border-[#D4AF37]/55 transition-colors text-left"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.label}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{item.prompt}</p>
                </button>
              ))}
            </div>

            {onQuickNavigate && (
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
                <button type="button" onClick={() => onQuickNavigate('live-ai')} className="hover:text-[#D4AF37] transition-colors">
                  Open Live AI Camera &amp; Voice
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" onClick={() => onQuickNavigate('photo-editor')} className="hover:text-[#D4AF37] transition-colors">
                  Edit a Photograph
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" onClick={() => onQuickNavigate('image-studio')} className="hover:text-[#D4AF37] transition-colors">
                  Generate Images
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" onClick={() => onQuickNavigate('video-studio')} className="hover:text-[#D4AF37] transition-colors">
                  Generate Video
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6 pb-4">
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 likku-animate-in ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <img
                      src={BRAND_ASSETS.logo}
                      alt="LIKKU AI"
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-cover border border-[#D4AF37]/40 shrink-0 mt-0.5"
                    />
                  )}

                  <div className={`max-w-[88%] sm:max-w-[82%] min-w-0 ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
                    {/* Attached images / files preview */}
                    {isUser && msg.localAttachments && msg.localAttachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-2 mb-2">
                        {msg.localAttachments.map((att) =>
                          att.previewUrl ? (
                            <img
                              key={att.id}
                              src={att.previewUrl}
                              alt={att.name}
                              className="w-28 h-28 object-cover rounded-lg border border-slate-300 dark:border-slate-700"
                            />
                          ) : (
                            <div
                              key={att.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#101A30] border border-slate-200 dark:border-slate-700 text-xs"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                              <span className="truncate max-w-[160px]">{att.name}</span>
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {/* Attachment names when loaded from Firestore */}
                    {isUser && (!msg.localAttachments || msg.localAttachments.length === 0) && msg.attachmentNames && msg.attachmentNames.length > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Attached: {msg.attachmentNames.join(' · ')}
                      </div>
                    )}

                    {editingId === msg.id ? (
                      <div className="w-full min-w-[260px] space-y-2">
                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={3}
                          className="w-full p-3 text-sm rounded-xl border border-[#D4AF37]/50 bg-white dark:bg-[#0B1222] focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(idx)}
                            className="px-3 py-1.5 text-xs rounded-lg bg-[#D4AF37] text-[#050A14] font-semibold"
                          >
                            Save &amp; Resend
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`rounded-2xl px-4 py-3 text-sm ${
                          isUser
                            ? 'bg-blue-700 text-white dark:bg-[#152445] dark:text-slate-100 border border-transparent dark:border-[#D4AF37]/25'
                            : 'bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-slate-800/90 text-slate-900 dark:text-slate-100 w-full'
                        }`}
                      >
                        {isUser ? (
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        ) : msg.text ? (
                          <MarkdownRenderer content={msg.text} />
                        ) : (
                          <div className="flex items-center gap-2 text-slate-400 text-xs py-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4AF37]" />
                            Thinking...
                          </div>
                        )}
                      </div>
                    )}

                    {/* Message Actions */}
                    <div className={`flex items-center gap-1 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 ${isUser ? 'justify-end' : 'justify-start'}`}>
                      {isUser && !isStreaming && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(msg.id);
                            setEditDraft(msg.text);
                          }}
                          className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                          title="Edit prompt"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!isUser && msg.text && !isStreaming && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                            title="Copy response"
                          >
                            {copiedId === msg.id ? <Check className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(idx)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                            title="Regenerate response"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Regenerate</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSpeak(msg)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                            title="Read aloud"
                          >
                            {ttsLoadingId === msg.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4AF37]" />
                            ) : speakingId === msg.id ? (
                              <VolumeX className="w-3.5 h-3.5 text-[#D4AF37]" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                            <span>{speakingId === msg.id ? 'Stop' : 'Listen'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShare(msg.text)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                            title="Share"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          {msg.model && (
                            <span className="ml-2 text-slate-400">· {msg.model}</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mx-4 md:mx-auto md:max-w-3xl w-auto mb-2 flex items-start justify-between gap-3 px-4 py-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="shrink-0 opacity-80 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-[#050A14]/90 backdrop-blur px-4 md:px-6 py-3 shrink-0">
        <div className="max-w-3xl mx-auto space-y-2.5">
          {/* Attachment Previews */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="relative flex items-center gap-2 p-1.5 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D162B]"
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="w-10 h-10 rounded object-cover"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded bg-blue-600/10 dark:bg-[#D4AF37]/15 flex items-center justify-center">
                      <FileText className="w-4 h-4 text-[#D4AF37]" />
                    </div>
                  )}
                  <div className="min-w-0 max-w-[140px]">
                    <p className="text-xs font-medium truncate">{att.name}</p>
                    <p className="text-[10px] text-slate-500 tabular-nums">{formatBytes(att.size)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                    className="absolute right-1 top-1 p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    aria-label="Remove attachment"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Input Box */}
          <div className="rounded-xl border border-slate-300 dark:border-slate-700/90 bg-white dark:bg-[#0B1222] focus-within:border-[#D4AF37] transition-colors">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              rows={2}
              placeholder="Ask LIKKU AI anything, or upload a photo to analyze..."
              className="w-full px-4 pt-3 pb-1 text-sm bg-transparent resize-none focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <div className="flex items-center justify-between px-2.5 pb-2.5 pt-1 gap-2 flex-wrap">
              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={docInputRef}
                  type="file"
                  accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,.js,.ts,.tsx,.jsx,.py,.java,.cpp,.c,.html,.css,image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload photo"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <ImagePlus className="w-4 h-4 text-[#D4AF37]" />
                  <span className="hidden sm:inline">Photo</span>
                </button>
                <button
                  type="button"
                  onClick={openCamera}
                  title="Capture with camera"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  title="Attach document or code"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                  <span className="hidden sm:inline">File</span>
                </button>

                <select
                  value={model}
                  onChange={(e) => onModelChange(e.target.value)}
                  className="ml-1 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30] text-slate-700 dark:text-slate-300 focus:outline-none"
                  aria-label="Select AI model"
                >
                  {TEXT_MODELS.map((m) => {
                    const missingOpenai = healthLoaded && m.id.startsWith('openai:') && !providers.openai;
                    const missingGroq = healthLoaded && m.id.startsWith('groq:') && !providers.groq;
                    const unavailable = missingOpenai || missingGroq;
                    return (
                      <option key={m.id} value={m.id} disabled={unavailable}>
                        {m.label}
                        {missingOpenai
                          ? ' (Add OPENAI_API_KEY in Secrets)'
                          : missingGroq
                          ? ' (Add GROQ_API_KEY in Secrets)'
                          : m.tier === 'Paid Key'
                          ? ' (Paid Key)'
                          : ''}
                      </option>
                    );
                  })}
                </select>

                <select
                  value={responseSpeed}
                  onChange={(e) => setResponseSpeed(e.target.value as 'minimal' | 'medium' | 'high')}
                  className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30] text-slate-700 dark:text-slate-300 focus:outline-none"
                  aria-label="Response speed"
                >
                  <option value="minimal">Fast</option>
                  <option value="medium">Balanced</option>
                  <option value="high">Deep</option>
                </select>
              </div>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() && attachments.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-xs font-semibold transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] text-center text-slate-400">
            <Sparkles className="w-3 h-3 inline-block mr-1 opacity-70" />
            Designed by LIKHITH SV · PSSEMR School · Verify critical details.
          </p>
        </div>
      </div>

      {/* Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0B1222] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 text-slate-100">
              <span className="text-sm font-medium">Capture Photo for Analysis</span>
              <button type="button" onClick={stopCamera} className="p-1 rounded hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <video ref={videoRef} autoPlay playsInline muted className="w-full aspect-video bg-black object-cover" />
            <div className="flex items-center justify-end gap-2 p-3 border-t border-slate-800">
              <button type="button" onClick={stopCamera} className="px-4 py-2 text-xs rounded-lg border border-slate-700 text-slate-300">
                Cancel
              </button>
              <button type="button" onClick={capturePhoto} className="px-4 py-2 text-xs rounded-lg bg-[#D4AF37] text-[#050A14] font-semibold">
                Capture Photo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
