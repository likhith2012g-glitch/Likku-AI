import React, { useRef, useState } from 'react';
import { Code2, Play, Square, BookmarkPlus, Download, Loader2, Check } from 'lucide-react';
import { streamChat, downloadTextFile } from '../lib/mediaUtils';
import { MarkdownRenderer } from './MarkdownRenderer';
import { makeId } from '../lib/storage';
import type { GalleryItem } from '../types';

const LANGUAGES = ['TypeScript', 'JavaScript', 'React', 'Node.js', 'Python', 'HTML', 'CSS', 'Java', 'C++'];
const TASKS = [
  { id: 'generate', label: 'Generate Code' },
  { id: 'explain', label: 'Explain' },
  { id: 'debug', label: 'Debug & Fix' },
  { id: 'optimize', label: 'Optimize' },
] as const;

interface CodingWorkspaceProps {
  model: string;
  onSaveToGallery: (item: GalleryItem) => Promise<void>;
}

export function CodingWorkspace({ model, onSaveToGallery }: CodingWorkspaceProps) {
  const [language, setLanguage] = useState('TypeScript');
  const [task, setTask] = useState<'generate' | 'explain' | 'debug' | 'optimize'>('generate');
  const [prompt, setPrompt] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [output, setOutput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const handleRun = async () => {
    if (!prompt.trim() && !codeInput.trim()) return;
    setError('');
    setOutput('');
    setSaved(false);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const taskDirective =
      task === 'generate'
        ? `Generate clean, idiomatic ${language} code for the following request.`
        : task === 'explain'
        ? `Explain the following ${language} code clearly section by section, including time/space complexity.`
        : task === 'debug'
        ? `Identify all bugs, errors, and edge cases in this ${language} code and provide a corrected version.`
        : `Optimize this ${language} code for performance, readability, and maintainability.`;

    const fullPrompt = [
      taskDirective,
      prompt.trim() ? `Request:\n${prompt.trim()}` : '',
      codeInput.trim() ? `Source Code:\n\`\`\`${language.toLowerCase()}\n${codeInput.trim()}\n\`\`\`` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    let assembled = '';
    try {
      await streamChat({
        model,
        mode: 'code',
        prompt: fullPrompt,
        history: [],
        signal: controller.signal,
        onDelta: (chunk) => {
          assembled += chunk;
          setOutput(assembled);
        },
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Coding request failed.');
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
      title: `${language} — ${prompt.slice(0, 40) || task}`,
      prompt: prompt.slice(0, 1800) || task,
      type: 'code',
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
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">AI Coding Studio</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Generate, explain, debug, and optimize production code with syntax highlighting.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1222] border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {TASKS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTask(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  task === t.id
                    ? 'bg-white dark:bg-[#152445] text-slate-900 dark:text-[#F0D57C]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Input Pane */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#D4AF37]" />
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101A30]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder={
                task === 'generate'
                  ? 'Describe the component, API, algorithm, or script you want to build...'
                  : 'Optional context, error message, or goal...'
              }
              className="w-full p-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
            />

            <textarea
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              rows={12}
              placeholder={task === 'generate' ? 'Optional starter code or interface...' : 'Paste your source code here...'}
              className="w-full flex-1 p-3 text-[13px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-[#070D19] text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] resize-y"
            />

            <div className="flex items-center justify-end gap-2">
              {loading ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRun}
                  disabled={!prompt.trim() && !codeInput.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-xs font-semibold disabled:opacity-45"
                >
                  <Play className="w-3.5 h-3.5" />
                  Run {TASKS.find((t) => t.id === task)?.label}
                </button>
              )}
            </div>
          </div>

          {/* Output Pane */}
          <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-4 min-h-[380px]">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5 mb-3">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Output · {model}
              </span>
              {output && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSave}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {saved ? <Check className="w-3.5 h-3.5 text-[#D4AF37]" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                    {saved ? 'Saved' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(output, `likku-code-${Date.now()}.md`, 'text/markdown')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="p-3 mb-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500">
                {error}
              </div>
            )}

            <div className="flex-1 overflow-y-auto">
              {output ? (
                <MarkdownRenderer content={output} />
              ) : loading ? (
                <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" />
                  Generating solution...
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 text-sm p-6">
                  <Code2 className="w-8 h-8 opacity-40 mb-2" />
                  <p>Your code solution, explanation, or debug report will stream here.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
