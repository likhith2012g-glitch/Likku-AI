import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  MessageSquare,
  Image as ImageIcon,
  Wand2,
  Film,
  Radio,
  Mic,
  Code2,
  FileText,
  FolderOpen,
  Compass,
  Settings,
  Trash2,
  PanelLeftClose,
  User as UserIcon,
  LogIn,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { BRAND_ASSETS, type Conversation, type WorkspaceView } from '../types';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  user: User | null;
  onOpenAuth: () => void;
}

const STUDIO_NAV: Array<{ id: WorkspaceView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'image-studio', label: 'AI Image Studio', icon: ImageIcon },
  { id: 'photo-editor', label: 'AI Photo Editor', icon: Wand2 },
  { id: 'video-studio', label: 'AI Video Studio', icon: Film },
  { id: 'live-ai', label: 'Live AI', icon: Radio },
  { id: 'voice', label: 'Voice Assistant', icon: Mic },
  { id: 'coding', label: 'Coding Studio', icon: Code2 },
  { id: 'documents', label: 'Document Analysis', icon: FileText },
  { id: 'gallery', label: 'Personal Gallery', icon: FolderOpen },
  { id: 'explore', label: 'Explore AI Tools', icon: Compass },
];

export function Sidebar({
  open,
  onCloseMobile,
  onToggleCollapse,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  user,
  onOpenAuth,
}: SidebarProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredConversations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q)
    );
  }, [conversations, searchTerm]);

  const handleNav = (view: WorkspaceView) => {
    onSelectView(view);
    onCloseMobile();
  };

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 flex flex-col w-[272px] shrink-0 bg-white dark:bg-[#080F1E] border-r border-slate-200 dark:border-slate-800/90 transition-transform duration-200 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        {/* Brand Row */}
        <div className="flex items-center justify-between px-4 h-16 border-b border-slate-200 dark:border-slate-800/80 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('chat')}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <img
              src={BRAND_ASSETS.logo}
              alt="LIKKU AI Crown Logo"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover border border-[#D4AF37]/45 shrink-0"
            />
            <span className="font-display text-lg font-bold tracking-wider likku-gold-text whitespace-nowrap shrink-0">
              LIKKU AI
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            title="Collapse sidebar"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* New Chat & Search */}
        <div className="p-3 space-y-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E8C96A] text-[#050A14] text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Chat
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search chats..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D162B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/60"
            />
          </div>
        </div>

        {/* Scrollable Navigation + Recent Chats */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-5">
          {/* Studios */}
          <div>
            <p className="px-2.5 mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              Studios &amp; Tools
            </p>
            <nav className="space-y-0.5">
              {STUDIO_NAV.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-600/10 dark:bg-[#D4AF37]/15 text-blue-700 dark:text-[#F0D57C] font-medium'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Recent Conversations */}
          <div>
            <p className="px-2.5 mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              Recent Conversations
            </p>
            {filteredConversations.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-slate-400">
                {searchTerm ? 'No matching chats.' : 'Your conversations will appear here.'}
              </p>
            ) : (
              <div className="space-y-0.5">
                {filteredConversations.map((conv) => {
                  const selected = activeView === 'chat' && activeConversationId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-lg transition-colors ${
                        selected
                          ? 'bg-slate-200/70 dark:bg-[#13203A] text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(conv.id);
                          onCloseMobile();
                        }}
                        className="flex-1 flex items-center gap-2 px-2.5 py-2 text-left text-xs min-w-0"
                      >
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{conv.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteConversation(conv.id);
                        }}
                        title="Delete chat"
                        className="opacity-0 group-hover:opacity-100 p-1.5 mr-1 rounded hover:bg-rose-500/15 hover:text-rose-500 transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Settings & Profile */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 space-y-1 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('settings')}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'settings'
                ? 'bg-blue-600/10 dark:bg-[#D4AF37]/15 text-blue-700 dark:text-[#F0D57C] font-medium'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            Settings
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => handleNav('settings')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'User'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0 border border-[#D4AF37]/40"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center shrink-0">
                  <UserIcon className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  {user.displayName || 'Account'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {user.email || 'Signed in'}
                </p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onOpenAuth();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#D4AF37]/60 hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In / Create Account
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
