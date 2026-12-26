import React from 'react';
import {
  MessageSquare,
  Image as ImageIcon,
  Wand2,
  Film,
  Radio,
  Mic,
  Code2,
  FileText,
  ArrowRight,
} from 'lucide-react';
import type { WorkspaceView } from '../types';

const TOOLS: Array<{
  id: WorkspaceView;
  title: string;
  description: string;
  availability: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'chat',
    title: 'AI Chat & Photo Vision',
    description: 'Streaming conversations, math & writing assistance, photo uploads, drag-and-drop, and camera capture analysis.',
    availability: 'Ready · Standard Gemini Key',
    icon: MessageSquare,
  },
  {
    id: 'live-ai',
    title: 'Live AI Voice & Camera',
    description: 'Real-time two-way spoken conversation with live camera streaming and natural barge-in interruptions.',
    availability: 'Ready · Gemini 4 Live',
    icon: Radio,
  },
  {
    id: 'voice',
    title: 'Voice Assistant',
    description: 'Push-to-talk speech transcription paired with natural Gemini WAV speech synthesis and speed controls.',
    availability: 'Ready · Gemini TTS & Transcribe',
    icon: Mic,
  },
  {
    id: 'documents',
    title: 'Document & File Analysis',
    description: 'Inspect PDF, DOCX, XLSX, CSV, TXT, images, and code files with summaries and structured extraction.',
    availability: 'Ready · Standard Gemini Key',
    icon: FileText,
  },
  {
    id: 'coding',
    title: 'AI Coding Studio',
    description: 'Generate, explain, debug, and optimize HTML, CSS, JS, TS, React, Node.js, Python, Java, and C++ code.',
    availability: 'Ready · Standard Gemini Key',
    icon: Code2,
  },
  {
    id: 'photo-editor',
    title: 'AI Photo Editor',
    description: 'Natural language image editing with real generative outputs, variations, and before/after slider.',
    availability: 'Requires Paid Gemini API Key',
    icon: Wand2,
  },
  {
    id: 'image-studio',
    title: 'AI Image Studio',
    description: 'Text-to-image and image-to-image generation across aspect ratios, styles, and up to 4K quality.',
    availability: 'Requires Paid Gemini API Key',
    icon: ImageIcon,
  },
  {
    id: 'video-studio',
    title: 'AI Video Studio',
    description: 'Text-to-video and image-to-video generation with Gemini Omni Flash plus matching AI voiceovers.',
    availability: 'Requires Paid Gemini API Key',
    icon: Film,
  },
];

export function ExploreView({ onSelect }: { onSelect: (view: WorkspaceView) => void }) {
  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
          <h1 className="font-display text-2xl font-bold tracking-wide">Explore AI Tools</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Launch any LIKKU AI studio and review which capabilities require a billing-enabled Gemini API key.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelect(tool.id)}
                className="group text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] hover:border-[#D4AF37]/60 transition-colors flex flex-col gap-3"
              >
                <div className="w-10 h-10 rounded-lg bg-blue-600/10 dark:bg-[#D4AF37]/15 flex items-center justify-center text-blue-700 dark:text-[#D4AF37]">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tool.title}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {tool.description}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-400">
                  <span>{tool.availability}</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform text-[#D4AF37]" />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
