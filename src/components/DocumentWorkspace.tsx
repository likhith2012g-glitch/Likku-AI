import React, { useRef, useState } from 'react';
import { Upload, FileText, X, Loader2, Square, BookmarkPlus, Check } from 'lucide-react';
import { filesToAttachments, formatBytes, streamChat } from '../lib/mediaUtils';
import { makeId } from '../lib/storage';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { AttachmentItem, GalleryItem } from '../types';

const QUICK_ACTIONS = [
  { label: 'Summarize', prompt: 'Provide a clear executive summary with key takeaways and action items from the attached file(s).' },
  { label: 'Extract Key Data', prompt: 'Extract structured facts, figures, tables, dates, and key entities from the attached file(s).' },
  { label: 'Explain Simply', prompt: 'Explain the contents of the attached file(s) in plain, easy-to-understand language.' },
  { label: 'Spot Risks & Issues', prompt: 'Review the attached document(s) for ambiguities, risks, inconsistencies, or errors.' },
];

interface DocumentWorkspaceProps {
  model: string;
  onSaveToGallery: (item: GalleryItem) => Promise<void>;
}

export function DocumentWorkspace({ model, onSaveToGallery }: DocumentWorkspaceProps) {
  const [files, setFiles] = useState<AttachmentItem[]>([]);
  const [question, setQuestion] = useState('');
  const [output, setOutput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleFiles = async (selected: FileList | File[]) => {
    setError('');
    try {
      const added = await filesToAttachments(selected);
      setFiles((prev) => [...prev, ...added].slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read selected file.');
    }
  };

  const runAnalysis = async (promptText: string) => {
    if (files.length === 0) {
      setError('Upload at least one document or file first.');
      return;
    }
    setError('');
    setOutput('');
    setSaved(false);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    let assembled = '';
    try {
      await streamChat({
        model,
        mode: 'document',
        prompt: promptText || 'Summarize and explain the uploaded document(s).',
        history: [],
        attachments: files,
        signal: controller.signal,
        onDelta: (chunk) => {
          assembled += chunk;
          setOutput(assembled);
        },
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Document analysis failed.');
      }
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  };

  const handleSave = async () => {
    if (!output.trim()) return;
    await onSaveToGallery({
      id: makeId('gal'),
      title: `Analysis — ${files[0]?.name || 'Document'}`,
      prompt: question.slice(0, 1800) || 'Document analysis',
      type: 'document',
      model,
      notes: output.slice(0, 3800),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
          <h1 className="font-display text-2xl font-bold tracking-wide">Document &amp; File Analysis</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Upload PDF, DOCX, XLSX, CSV, TXT, images, or source code files for summaries, Q&amp;A, and data extraction.
          </p>
        </div>

        {/* Upload Zone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
          }}
          className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1222] p-6 text-center"
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,.js,.ts,.tsx,.py,.java,.cpp,.html,.css,image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Upload className="w-7 h-7 mx-auto text-[#D4AF37] mb-2" />
          <p className="text-sm font-medium">Drag and drop files here, or browse from your device</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Supports PDF · DOCX · XLSX · CSV · TXT · Images · Source code (up to 15 MB each)
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-4 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-xs font-semibold transition-colors"
          >
            Select Files
          </button>

          {files.length > 0 && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {files.map((f) => (
                <div
                  key={f.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30] text-xs"
                >
                  <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span className="max-w-[180px] truncate">{f.name}</span>
                  <span className="text-slate-400 tabular-nums">{formatBytes(f.size)}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((item) => item.id !== f.id))}
                    className="p-0.5 hover:text-rose-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Actions & Question */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {QUICK_ACTIONS.map((a) => (
              <button
                key={a.label}
                type="button"
                disabled={loading || files.length === 0}
                onClick={() => runAnalysis(a.prompt)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30] text-xs font-medium hover:border-[#D4AF37]/60 disabled:opacity-45 transition-colors"
              >
                {a.label}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !loading) runAnalysis(question);
              }}
              placeholder="Ask a specific question about your uploaded file(s)..."
              className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
            />
            {loading ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => runAnalysis(question)}
                disabled={files.length === 0}
                className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-xs font-semibold disabled:opacity-45 shrink-0"
              >
                Analyze
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-500">
            {error}
          </div>
        )}

        {(output || loading) && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Analysis Result</span>
              {output && (
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {saved ? <Check className="w-3.5 h-3.5 text-[#D4AF37]" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                  {saved ? 'Saved to Gallery' : 'Save'}
                </button>
              )}
            </div>
            {output ? (
              <MarkdownRenderer content={output} />
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
                <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" />
                Reading and analyzing document(s)...
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
