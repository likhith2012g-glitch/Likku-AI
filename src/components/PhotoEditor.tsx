import React, { useRef, useState } from 'react';
import { Upload, Wand2, Download, BookmarkPlus, Loader2, AlertCircle, Check } from 'lucide-react';
import { IMAGE_MODELS, type GalleryItem } from '../types';
import { compressImageThumbnail, downloadDataUrl, fileToDataUrl } from '../lib/mediaUtils';
import { makeId } from '../lib/storage';

const EDIT_PRESETS = [
  'Remove the background cleanly and leave a crisp neutral studio backdrop',
  'Change the background to a serene golden-hour tropical beach',
  'Give this photo cinematic film lighting with rich navy shadows and warm gold highlights',
  'Restore this old photograph, improve sharpness, and remove scratches',
  'Make this portrait look like a high-end magazine studio photograph',
  'Change the main clothing color to royal deep navy blue',
];

interface PhotoEditorProps {
  onSaveToGallery: (item: GalleryItem) => Promise<void>;
}

export function PhotoEditor({ onSaveToGallery }: PhotoEditorProps) {
  const [originalUrl, setOriginalUrl] = useState<string>('');
  const [originalMime, setOriginalMime] = useState('image/png');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState(IMAGE_MODELS[0].id);
  const [variations, setVariations] = useState(1);
  const [editedList, setEditedList] = useState<Array<{ id: string; url: string; mimeType: string; saved?: boolean }>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [comparePos, setComparePos] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Please upload a valid image file (PNG, JPG, WebP).');
      return;
    }
    setError('');
    const dataUrl = await fileToDataUrl(file);
    setOriginalUrl(dataUrl);
    setOriginalMime(file.type);
    setEditedList([]);
    setActiveIndex(0);
  };

  const handleApplyEdit = async () => {
    if (!originalUrl || !prompt.trim() || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/images/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          model,
          imageData: originalUrl,
          mimeType: originalMime,
          variations,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI photo editing failed.');
      }
      const next = (data.results ?? []).map((r: { url: string; mimeType: string }) => ({
        id: makeId('edit'),
        url: r.url,
        mimeType: r.mimeType,
      }));
      setEditedList(next);
      setActiveIndex(0);
      setComparePos(50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to edit photo.');
    } finally {
      setLoading(false);
    }
  };

  const activeEdited = editedList[activeIndex];

  const handleSave = async () => {
    if (!activeEdited) return;
    const thumbnailData = await compressImageThumbnail(activeEdited.url);
    await onSaveToGallery({
      id: makeId('gal'),
      title: `Edit — ${prompt.slice(0, 48)}`,
      prompt: prompt.slice(0, 1800),
      type: 'edit',
      model,
      mimeType: activeEdited.mimeType,
      thumbnailData,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setEditedList((prev) => prev.map((it, idx) => (idx === activeIndex ? { ...it, saved: true } : it)));
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">AI Photo Editor</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Edit uploaded photographs using natural language prompts with real AI image editing and before/after comparison.
            </p>
          </div>
          <p className="text-xs text-amber-700 dark:text-[#E8C96A]">
            Requires a billing-enabled Gemini API key in Settings &gt; Secrets
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls */}
          <div className="lg:col-span-4 space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 h-fit">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors"
            >
              <Upload className="w-4 h-4" />
              {originalUrl ? 'Replace Photograph' : 'Upload Photograph'}
            </button>

            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Edit Instruction</label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                placeholder="Describe exactly what to change, remove, add, relight, or restore..."
                className="mt-1.5 w-full p-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Model</span>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
                >
                  {IMAGE_MODELS.filter((m) => !m.id.startsWith('openai:')).map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Variations</span>
                <select
                  value={variations}
                  onChange={(e) => setVariations(Number(e.target.value))}
                  className="mt-1 w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] tabular-nums"
                >
                  {[1, 2, 3].map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">Quick Edit Ideas</p>
              <div className="flex flex-col gap-1">
                {EDIT_PRESETS.slice(0, 4).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPrompt(preset)}
                    className="text-left px-2.5 py-1.5 rounded-lg text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#101A30] transition-colors truncate"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleApplyEdit}
              disabled={!originalUrl || !prompt.trim() || loading}
              className="w-full py-2.5 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-sm font-semibold transition-colors disabled:opacity-45 inline-flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              {loading ? 'Editing Photo...' : 'Apply AI Edit'}
            </button>

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Preview Canvas */}
          <div className="lg:col-span-8 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 min-h-[420px] flex flex-col">
              {!originalUrl ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleFile(f);
                  }}
                  className="flex-1 flex flex-col items-center justify-center text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-8"
                >
                  <Upload className="w-8 h-8 text-[#D4AF37] mb-3" />
                  <p className="text-sm font-medium">Upload or drag a photo to start editing</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                    Your edits are processed by a real generative image model—never CSS filter simulations.
                  </p>
                </div>
              ) : activeEdited ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Drag slider to compare Original vs. Edited
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSave}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs hover:border-[#D4AF37]"
                      >
                        {activeEdited.saved ? <Check className="w-3.5 h-3.5 text-[#D4AF37]" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                        {activeEdited.saved ? 'Saved' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadDataUrl(activeEdited.url, `likku-edited-${activeEdited.id}.png`)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#050A14] text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>
                    </div>
                  </div>

                  {/* Before / After Slider */}
                  <div className="relative w-full overflow-hidden rounded-lg bg-slate-950 select-none aspect-[4/3]">
                    <img
                      src={activeEdited.url}
                      alt="Edited result"
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                    >
                      <img
                        src={originalUrl}
                        alt="Original photo"
                        className="absolute inset-0 w-full h-full object-contain"
                      />
                    </div>
                    <div
                      className="absolute inset-y-0 w-0.5 bg-[#D4AF37] pointer-events-none"
                      style={{ left: `${comparePos}%` }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={comparePos}
                      onChange={(e) => setComparePos(Number(e.target.value))}
                      aria-label="Before and after comparison"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                    />
                  </div>

                  {editedList.length > 1 && (
                    <div className="flex items-center gap-2 pt-1">
                      {editedList.map((item, idx) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveIndex(idx)}
                          className={`rounded-lg overflow-hidden border-2 transition-colors ${
                            idx === activeIndex ? 'border-[#D4AF37]' : 'border-transparent opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={item.url} alt={`Variation ${idx + 1}`} className="w-16 h-16 object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col">
                  <span className="text-xs text-slate-500 dark:text-slate-400 mb-2">Original Photograph</span>
                  <img
                    src={originalUrl}
                    alt="Original upload"
                    className="w-full max-h-[420px] object-contain rounded-lg bg-slate-950"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
