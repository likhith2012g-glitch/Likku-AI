import React, { useEffect, useRef, useState } from 'react';
import {
  ImagePlus,
  Download,
  BookmarkPlus,
  RotateCcw,
  Loader2,
  X,
  AlertCircle,
  Check,
} from 'lucide-react';
import { BRAND_ASSETS, IMAGE_MODELS, type GalleryItem } from '../types';
import { compressImageThumbnail, downloadDataUrl, fileToDataUrl } from '../lib/mediaUtils';
import { makeId } from '../lib/storage';

const ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;
const STYLES = ['None', 'Photorealistic', 'Cinematic', 'Royal Editorial', 'Architectural', 'Digital Art', 'Minimalist Studio', 'Oil Painting', '3D Render'];

interface GeneratedResult {
  id: string;
  url: string;
  mimeType: string;
  prompt: string;
  model: string;
  aspectRatio: string;
  saved?: boolean;
}

interface ImageStudioProps {
  onSaveToGallery: (item: GalleryItem) => Promise<void>;
}

export function ImageStudio({ onSaveToGallery }: ImageStudioProps) {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState(IMAGE_MODELS[0].id);
  const [aspectRatio, setAspectRatio] = useState<string>('1:1');
  const [imageSize, setImageSize] = useState<'1K' | '2K' | '4K'>('1K');
  const [style, setStyle] = useState('Photorealistic');
  const [count, setCount] = useState(1);
  const [refImage, setRefImage] = useState<{ name: string; mimeType: string; data: string } | null>(null);
  const [results, setResults] = useState<GeneratedResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openaiConfigured, setOpenaiConfigured] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h: { openaiConfigured?: boolean }) => {
        const hasOpenAI = Boolean(h.openaiConfigured);
        setOpenaiConfigured(hasOpenAI);
        if (!hasOpenAI) {
          setModel((prev) => (prev.startsWith('openai:') ? 'gemini-3.1-flash-lite-image' : prev));
        }
      })
      .catch(() => {});
  }, []);

  const handleUploadRef = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const data = await fileToDataUrl(file);
    setRefImage({ name: file.name, mimeType: file.type, data });
  };

  const handleGenerate = async (overridePrompt?: string) => {
    const activePrompt = (overridePrompt ?? prompt).trim();
    if (!activePrompt || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/images/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: activePrompt,
          model,
          aspectRatio,
          imageSize,
          style,
          count,
          referenceImage: refImage ? { mimeType: refImage.mimeType, data: refImage.data } : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Image generation failed.');
      }
      const next: GeneratedResult[] = (data.images ?? []).map((img: { url: string; mimeType: string; model: string }) => ({
        id: makeId('img'),
        url: img.url,
        mimeType: img.mimeType,
        prompt: activePrompt,
        model: img.model,
        aspectRatio,
      }));
      setResults((prev) => [...next, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate image.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (item: GeneratedResult) => {
    const thumbnailData = await compressImageThumbnail(item.url);
    await onSaveToGallery({
      id: makeId('gal'),
      title: item.prompt.slice(0, 60) || 'Generated Image',
      prompt: item.prompt.slice(0, 1800),
      type: 'image',
      model: item.model,
      aspectRatio: item.aspectRatio,
      mimeType: item.mimeType,
      thumbnailData,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setResults((prev) => prev.map((r) => (r.id === item.id ? { ...r, saved: true } : r)));
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">AI Image Studio</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Text-to-image and image-to-image generation powered by Gemini image models.
            </p>
          </div>
          <p className="text-xs text-amber-700 dark:text-[#E8C96A]">
            Requires a billing-enabled Gemini API key in Settings &gt; Secrets
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls */}
          <div className="lg:col-span-4 space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 h-fit">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Prompt</label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                placeholder="Generate a futuristic golden robot standing in a rain-lit modernist courtyard..."
                className="mt-1.5 w-full p-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Model</span>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1 w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
                >
                  {IMAGE_MODELS.map((m) => {
                    const needsOpenAI = m.id.startsWith('openai:') && !openaiConfigured;
                    return (
                      <option key={m.id} value={m.id} disabled={needsOpenAI}>
                        {m.label}{needsOpenAI ? ' (Add OPENAI_API_KEY in Secrets)' : ''}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Style</span>
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  className="mt-1 w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
                >
                  {STYLES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Ratio</span>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
                >
                  {ASPECT_RATIOS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Quality</span>
                <select
                  value={imageSize}
                  onChange={(e) => setImageSize(e.target.value as '1K' | '2K' | '4K')}
                  disabled={model !== 'gemini-nano-banana-3'}
                  className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] disabled:opacity-50"
                >
                  <option value="1K">1K</option>
                  <option value="2K">2K</option>
                  <option value="4K">4K</option>
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Count</span>
                <select
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] tabular-nums"
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Reference Image (Image-to-Image) */}
            <div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Reference Image (optional)
              </span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadRef(f);
                  e.target.value = '';
                }}
              />
              {refImage ? (
                <div className="mt-1.5 relative flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30]">
                  <img src={refImage.data} alt={refImage.name} className="w-12 h-12 rounded object-cover" />
                  <span className="text-xs truncate flex-1">{refImage.name}</span>
                  <button
                    type="button"
                    onClick={() => setRefImage(null)}
                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="mt-1.5 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 hover:border-[#D4AF37]/60 hover:text-[#D4AF37] transition-colors"
                >
                  <ImagePlus className="w-4 h-4" />
                  Upload reference for image-to-image
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleGenerate()}
              disabled={loading || !prompt.trim()}
              className="w-full py-2.5 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-sm font-semibold transition-colors disabled:opacity-45 inline-flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? 'Generating...' : 'Generate Image'}
            </button>

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Results & Inspiration */}
          <div className="lg:col-span-8 space-y-5">
            {results.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {results.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] overflow-hidden"
                  >
                    <img
                      src={item.url}
                      alt={item.prompt}
                      referrerPolicy="no-referrer"
                      className="w-full aspect-square object-cover bg-slate-950"
                    />
                    <div className="p-3 space-y-2">
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{item.prompt}</p>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-400">{item.aspectRatio} · {item.model}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleGenerate(item.prompt)}
                            title="Regenerate"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSave(item)}
                            title="Save to Gallery"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {item.saved ? <Check className="w-3.5 h-3.5 text-[#D4AF37]" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadDataUrl(item.url, `likku-image-${item.id}.png`)}
                            title="Download"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] overflow-hidden">
                  <img
                    src={BRAND_ASSETS.goldenRobot}
                    alt="Golden robot showcase"
                    referrerPolicy="no-referrer"
                    className="w-full h-64 object-cover"
                  />
                  <div className="p-4 flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      Royal brushed-gold humanoid sculpture in a modernist dusk courtyard
                    </p>
                    <button
                      type="button"
                      onClick={() => setPrompt('Cinematic photograph of a futuristic royal brushed-gold and deep navy humanoid robot standing in a modernist courtyard at dusk.')}
                      className="text-xs font-medium text-[#D4AF37] hover:underline whitespace-nowrap shrink-0"
                    >
                      Use Prompt
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] overflow-hidden">
                  <img
                    src={BRAND_ASSETS.royalArt}
                    alt="Liquid gold and sapphire silk showcase"
                    referrerPolicy="no-referrer"
                    className="w-full h-64 object-cover"
                  />
                  <div className="p-4 flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      Liquid gold silk and deep sapphire glass ribbons on dark obsidian
                    </p>
                    <button
                      type="button"
                      onClick={() => setPrompt('Fine art studio photograph of flowing liquid gold silk and deep cobalt sapphire glass ribbons against a dark obsidian navy background.')}
                      className="text-xs font-medium text-[#D4AF37] hover:underline whitespace-nowrap shrink-0"
                    >
                      Use Prompt
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
