import React, { useEffect, useRef, useState } from 'react';
import { Film, ImagePlus, Download, Loader2, AlertCircle, X, Volume2 } from 'lucide-react';
import { fileToDataUrl, downloadDataUrl } from '../lib/mediaUtils';
import { makeId } from '../lib/storage';
import type { GalleryItem } from '../types';

interface VideoRecord {
  id: string;
  url: string;
  prompt: string;
  duration: string;
  aspectRatio: string;
  resolution: string;
  createdAt: number;
}

interface VideoStudioProps {
  voiceName: string;
  onSaveToGallery: (item: GalleryItem) => Promise<void>;
}

export function VideoStudio({ voiceName, onSaveToGallery }: VideoStudioProps) {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [duration, setDuration] = useState<'5s' | '8s' | '10s' | '15s'>('8s');
  const [resolution, setResolution] = useState<'360p' | '720p' | '1080p'>('720p');
  const [startImage, setStartImage] = useState<{ name: string; mimeType: string; data: string } | null>(null);
  const [voiceoverText, setVoiceoverText] = useState('');
  const [voiceoverUrl, setVoiceoverUrl] = useState('');
  const [voLoading, setVoLoading] = useState(false);

  const [history, setHistory] = useState<VideoRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loading) {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(timer);
  }, [loading]);

  const handleImage = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const data = await fileToDataUrl(file);
    setStartImage({ name: file.name, mimeType: file.type, data });
  };

  const handleGenerateVideo = async () => {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/videos/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          aspectRatio,
          duration,
          resolution,
          imageData: startImage?.data,
          imageMimeType: startImage?.mimeType,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Video generation failed.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const record: VideoRecord = {
        id: makeId('vid'),
        url,
        prompt: prompt.trim(),
        duration,
        aspectRatio,
        resolution,
        createdAt: Date.now(),
      };
      setHistory((prev) => [record, ...prev]);

      await onSaveToGallery({
        id: makeId('gal'),
        title: `Video — ${prompt.trim().slice(0, 48)}`,
        prompt: prompt.trim().slice(0, 1800),
        type: 'video',
        model: 'gemini-omni-1.2-flash',
        aspectRatio,
        mimeType: blob.type || 'video/mp4',
        notes: `Duration: ${duration} · Resolution: ${resolution}`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate video.');
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateVoiceover = async () => {
    if (!voiceoverText.trim() || voLoading) return;
    setVoLoading(true);
    setError('');
    try {
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: voiceoverText.trim(),
          voice: voiceName,
          language: 'en-US',
          style: 'Clear, engaging commercial narrator',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Voiceover generation failed.');
      }
      const blob = await res.blob();
      if (voiceoverUrl) URL.revokeObjectURL(voiceoverUrl);
      setVoiceoverUrl(URL.createObjectURL(blob));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate voiceover.');
    } finally {
      setVoLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">AI Video Studio</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Generate cinematic clips or animate photos with Gemini Omni Flash, plus create matching AI voiceovers.
            </p>
          </div>
          <p className="text-xs text-amber-700 dark:text-[#E8C96A]">
            Requires a billing-enabled Gemini API key in Settings &gt; Secrets · Typical render: 30–180s
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 space-y-4">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Scene Prompt</label>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={4}
                  placeholder="Slow cinematic tracking shot of a luxury gold watch rotating on dark wet basalt under warm amber spotlights..."
                  className="mt-1.5 w-full p-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Aspect</span>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16')}
                    className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
                  >
                    <option value="16:9">16:9 Landscape</option>
                    <option value="9:16">9:16 Vertical</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Duration</span>
                  <select
                    value={duration}
                    onChange={(e) => setDuration(e.target.value as '5s' | '8s' | '10s' | '15s')}
                    className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] tabular-nums"
                  >
                    <option value="5s">5 sec</option>
                    <option value="8s">8 sec</option>
                    <option value="10s">10 sec</option>
                    <option value="15s">15 sec</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Resolution</span>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as '360p' | '720p' | '1080p')}
                    className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
                  >
                    <option value="360p">360p</option>
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                  </select>
                </label>
              </div>

              <div>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Animate Image (optional Image-to-Video)
                </span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImage(f);
                    e.target.value = '';
                  }}
                />
                {startImage ? (
                  <div className="mt-1.5 flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30]">
                    <img src={startImage.data} alt={startImage.name} className="w-12 h-12 rounded object-cover" />
                    <span className="text-xs truncate flex-1">{startImage.name}</span>
                    <button type="button" onClick={() => setStartImage(null)} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="mt-1.5 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 hover:border-[#D4AF37] hover:text-[#D4AF37]"
                  >
                    <ImagePlus className="w-4 h-4" />
                    Upload starting photo
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleGenerateVideo}
                disabled={loading || !prompt.trim()}
                className="w-full py-2.5 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-sm font-semibold transition-colors disabled:opacity-45 inline-flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
                {loading ? `Generating (${elapsed}s)...` : 'Generate Video'}
              </button>
            </div>

            {/* AI Voiceover Helper */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Volume2 className="w-4 h-4 text-[#D4AF37]" />
                <span>AI Voiceover Generator</span>
              </div>
              <textarea
                value={voiceoverText}
                onChange={(e) => setVoiceoverText(e.target.value)}
                rows={2}
                placeholder="Write narration script for your video..."
                className="w-full p-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
              />
              <button
                type="button"
                onClick={handleGenerateVoiceover}
                disabled={!voiceoverText.trim() || voLoading}
                className="w-full py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#D4AF37] text-xs font-medium disabled:opacity-45 inline-flex items-center justify-center gap-2"
              >
                {voLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Generate Voiceover Audio (WAV)
              </button>
              {voiceoverUrl && (
                <div className="space-y-2">
                  <audio src={voiceoverUrl} controls className="w-full h-9" />
                  <button
                    type="button"
                    onClick={() => downloadDataUrl(voiceoverUrl, `likku-voiceover-${Date.now()}.wav`)}
                    className="text-xs text-[#D4AF37] hover:underline"
                  >
                    Download WAV voiceover
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Preview & History */}
          <div className="lg:col-span-7 space-y-4">
            {history.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-10 min-h-[360px] flex flex-col items-center justify-center text-center">
                <Film className="w-9 h-9 text-[#D4AF37]/70 mb-3" />
                <h2 className="text-base font-semibold">Video Preview Canvas</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-sm">
                  Generated videos from Gemini Omni Flash appear here with playback, download, and session history.
                </p>
              </div>
            ) : (
              history.map((vid) => (
                <div
                  key={vid.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] overflow-hidden"
                >
                  <video src={vid.url} controls playsInline className="w-full max-h-[420px] bg-black" />
                  <div className="p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{vid.prompt}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {vid.duration} · {vid.resolution} · {vid.aspectRatio}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadDataUrl(vid.url, `likku-video-${vid.id}.mp4`)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#050A14] text-xs font-semibold shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
