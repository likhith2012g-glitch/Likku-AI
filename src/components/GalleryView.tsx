import React, { useMemo, useState } from 'react';
import {
  Search,
  Trash2,
  Pencil,
  Download,
  Check,
  X,
  Image as ImageIcon,
  Film,
  Code2,
  FileText,
  Wand2,
} from 'lucide-react';
import { downloadDataUrl, downloadTextFile } from '../lib/mediaUtils';
import type { GalleryItem } from '../types';

interface GalleryViewProps {
  items: GalleryItem[];
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const FILTERS: Array<{ id: 'all' | GalleryItem['type']; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'edit', label: 'Edits' },
  { id: 'video', label: 'Videos' },
  { id: 'code', label: 'Code' },
  { id: 'document', label: 'Documents' },
];

export function GalleryView({ items, onRename, onDelete }: GalleryViewProps) {
  const [filter, setFilter] = useState<'all' | GalleryItem['type']>('all');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.type !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q)
      );
    });
  }, [items, filter, search]);

  const handleSaveRename = async (id: string) => {
    if (!draftTitle.trim()) return;
    await onRename(id, draftTitle.trim());
    setEditingId(null);
  };

  const handleDownload = (item: GalleryItem) => {
    if (item.thumbnailData) {
      downloadDataUrl(item.thumbnailData, `${item.title.replace(/\W+/g, '_')}.jpg`);
    } else if (item.notes) {
      downloadTextFile(item.notes, `${item.title.replace(/\W+/g, '_')}.md`, 'text/markdown');
    }
  };

  const getIcon = (type: GalleryItem['type']) => {
    if (type === 'video') return Film;
    if (type === 'code') return Code2;
    if (type === 'document') return FileText;
    if (type === 'edit') return Wand2;
    return ImageIcon;
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">Personal AI Gallery</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Manage your saved images, edited photos, video logs, code snippets, and document analyses.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">{filtered.length} items</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1222] border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === f.id
                    ? 'bg-white dark:bg-[#152445] text-slate-900 dark:text-[#F0D57C]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search gallery..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222]"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-12 text-center">
            <ImageIcon className="w-8 h-8 mx-auto text-slate-400 opacity-50 mb-2" />
            <p className="text-sm font-medium">No saved items yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Save creations from the Image Studio, Photo Editor, Video Studio, Coding Studio, or Document Lab.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => {
              const Icon = getIcon(item.type);
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] overflow-hidden flex flex-col"
                >
                  {item.thumbnailData ? (
                    <img
                      src={item.thumbnailData}
                      alt={item.title}
                      className="w-full h-44 object-cover bg-slate-950"
                    />
                  ) : (
                    <div className="w-full h-32 bg-slate-100 dark:bg-[#070D19] flex items-center justify-center border-b border-slate-200 dark:border-slate-800">
                      <Icon className="w-7 h-7 text-[#D4AF37]/70" />
                    </div>
                  )}

                  <div className="p-3.5 flex-1 flex flex-col gap-2">
                    {editingId === item.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs rounded border border-[#D4AF37]/60 bg-slate-50 dark:bg-[#070D19]"
                        />
                        <button type="button" onClick={() => handleSaveRename(item.id)} className="p-1 text-[#D4AF37]">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setEditingId(null)} className="p-1 text-slate-400">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <h3 className="text-sm font-semibold truncate">{item.title}</h3>
                    )}

                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 flex-1">
                      {item.notes || item.prompt}
                    </p>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                      <span className="truncate">{item.type} · {item.model}</span>
                      <div className="flex items-center gap-1">
                        {(item.thumbnailData || item.notes) && (
                          <button
                            type="button"
                            onClick={() => handleDownload(item)}
                            title="Download"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setDraftTitle(item.title);
                          }}
                          title="Rename"
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(item.id)}
                          title="Delete"
                          className="p-1.5 rounded hover:bg-rose-500/15 hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
