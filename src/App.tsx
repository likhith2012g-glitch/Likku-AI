import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { PanelLeftOpen, Sun, Moon, Radio } from 'lucide-react';
import { auth, logoutUser, testFirestoreConnection } from './lib/firebase';
import {
  clearAllUserData,
  createConversationRecord,
  DEFAULT_PREFS,
  deleteConversationRecord,
  deleteGalleryItem,
  listConversations,
  listGalleryItems,
  listMessages,
  loadLocalPrefs,
  loadUserProfile,
  renameGalleryItem,
  saveGalleryItem,
  saveLocalPrefs,
  saveMessageRecord,
  saveUserProfile,
  updateConversationRecord,
} from './lib/storage';
import type { ChatMessage, Conversation, GalleryItem, UserPreferences, WorkspaceView } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { AuthModal } from './components/AuthModal';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ImageStudio } from './components/ImageStudio';
import { PhotoEditor } from './components/PhotoEditor';
import { VideoStudio } from './components/VideoStudio';
import { LiveAIView } from './components/LiveAIView';
import { VoiceAssistantView } from './components/VoiceAssistantView';
import { CodingWorkspace } from './components/CodingWorkspace';
import { DocumentWorkspace } from './components/DocumentWorkspace';
import { GalleryView } from './components/GalleryView';
import { ExploreView } from './components/ExploreView';
import { SettingsView } from './components/SettingsView';

const VIEW_TITLES: Record<WorkspaceView, string> = {
  chat: 'Chat',
  'image-studio': 'AI Image Studio',
  'photo-editor': 'AI Photo Editor',
  'video-studio': 'AI Video Studio',
  'live-ai': 'Live AI',
  voice: 'Voice Assistant',
  coding: 'Coding Studio',
  documents: 'Document Analysis',
  gallery: 'Personal Gallery',
  explore: 'Explore AI Tools',
  settings: 'Settings',
};

function LikkuApp() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<WorkspaceView>('chat');
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadLocalPrefs());
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [statusError, setStatusError] = useState('');

  // Apply Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveLocalPrefs(prefs);
  }, [prefs]);

  // Collapse sidebar on narrow viewports initially
  useEffect(() => {
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  // Check server provider config so saved unconfigured external models fall back cleanly across all workspaces
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setPrefs((prev) => {
          const badOpenAI = prev.defaultModel.startsWith('openai:') && !data.openaiConfigured;
          const badGroq = prev.defaultModel.startsWith('groq:') && !data.groqConfigured;
          if (badOpenAI || badGroq) {
            return { ...prev, defaultModel: 'gemini-3.5-flash-lite' };
          }
          return prev;
        });
      })
      .catch(() => {});
  }, []);

  // Firebase connection test + auth state listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load user profile, conversations, and gallery on auth state change
  useEffect(() => {
    if (!authReady) return;
    let active = true;

    const loadAll = async () => {
      try {
        const uid = user?.uid ?? null;
        if (uid) {
          const remotePrefs = await loadUserProfile(uid);
          if (active && remotePrefs) {
            setPrefs(remotePrefs);
          } else if (active && user) {
            await saveUserProfile(uid, user.displayName || 'LIKKU User', user.email, user.photoURL, prefs);
          }
        }
        const [convs, gallery] = await Promise.all([
          listConversations(uid),
          listGalleryItems(uid),
        ]);
        if (!active) return;
        setConversations(convs);
        setGalleryItems(gallery);
      } catch (err) {
        if (active) {
          setStatusError(err instanceof Error ? err.message : 'Unable to sync account data.');
        }
      }
    };

    loadAll();
    return () => {
      active = false;
    };
  }, [authReady, user?.uid]);

  const handleUpdatePrefs = (next: UserPreferences) => {
    setPrefs(next);
    if (user) {
      saveUserProfile(user.uid, user.displayName || 'LIKKU User', user.email, user.photoURL, next).catch(() => {});
    }
  };

  const handleNewChat = () => {
    setActiveView('chat');
    setActiveConversationId(null);
    setMessages([]);
  };

  const handleSelectConversation = async (id: string) => {
    setActiveView('chat');
    setActiveConversationId(id);
    try {
      const loaded = await listMessages(user?.uid ?? null, id);
      setMessages(loaded);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConversationRecord(user?.uid ?? null, id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to delete conversation.');
    }
  };

  const handlePersistTurn = async (userMsg: ChatMessage, assistantMsg: ChatMessage, isFirstTurn: boolean) => {
    const uid = user?.uid ?? null;
    const convId = userMsg.conversationId;
    try {
      if (isFirstTurn || !activeConversationId) {
        const title = userMsg.text.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New Conversation';
        const conv: Conversation = {
          id: convId,
          ownerId: uid ?? undefined,
          title,
          mode: 'chat',
          model: assistantMsg.model || prefs.defaultModel,
          lastMessagePreview: assistantMsg.text.slice(0, 120),
          messageCount: 2,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await createConversationRecord(uid, conv);
        setActiveConversationId(convId);
        setConversations((prev) => [conv, ...prev.filter((c) => c.id !== convId)]);
      } else {
        await updateConversationRecord(uid, convId, {
          lastMessagePreview: assistantMsg.text.slice(0, 120),
          messageCount: messages.length + 2,
          model: assistantMsg.model || prefs.defaultModel,
        });
        setConversations((prev) =>
          prev
            .map((c) =>
              c.id === convId
                ? { ...c, lastMessagePreview: assistantMsg.text.slice(0, 120), updatedAt: Date.now() }
                : c
            )
            .sort((a, b) => b.updatedAt - a.updatedAt)
        );
      }

      await saveMessageRecord(uid, userMsg);
      await saveMessageRecord(uid, assistantMsg);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to save message.');
    }
  };

  const handleSaveToGallery = async (item: GalleryItem) => {
    await saveGalleryItem(user?.uid ?? null, item);
    setGalleryItems((prev) => [item, ...prev]);
  };

  const handleRenameGallery = async (id: string, title: string) => {
    await renameGalleryItem(user?.uid ?? null, id, title);
    setGalleryItems((prev) => prev.map((g) => (g.id === id ? { ...g, title } : g)));
  };

  const handleDeleteGallery = async (id: string) => {
    await deleteGalleryItem(user?.uid ?? null, id);
    setGalleryItems((prev) => prev.filter((g) => g.id !== id));
  };

  const handleClearData = async () => {
    await clearAllUserData(user?.uid ?? null);
    setConversations([]);
    setGalleryItems([]);
    setMessages([]);
    setActiveConversationId(null);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[#F4F6FA] dark:bg-[#050A14] text-[#0B1220] dark:text-[#EEF2F7]">
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 1024) setSidebarOpen(false);
        }}
        onToggleCollapse={() => setSidebarOpen((v) => !v)}
        activeView={activeView}
        onSelectView={setActiveView}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onDeleteConversation={handleDeleteConversation}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Clean Minimal Workspace Top Header */}
        <header className="h-14 px-4 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-[#070D19]/85 backdrop-blur shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Open sidebar"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <span className="text-sm font-semibold truncate">{VIEW_TITLES[activeView]}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleUpdatePrefs({ ...prefs, theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
              title={prefs.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {prefs.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {activeView !== 'live-ai' && (
              <button
                type="button"
                onClick={() => setActiveView('live-ai')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37]/15 text-[#9A7414] dark:text-[#F0D57C] hover:bg-[#D4AF37]/25 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Radio className="w-3.5 h-3.5" />
                Live AI
              </button>
            )}
          </div>
        </header>

        {statusError && (
          <div className="px-4 py-2 bg-rose-500/10 border-b border-rose-500/20 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-2">
            <span className="truncate">{statusError}</span>
            <button type="button" onClick={() => setStatusError('')} className="underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Active Workspace Viewport */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeView === 'chat' && (
            <ChatWorkspace
              messages={messages}
              onMessagesChange={setMessages}
              onPersistTurn={handlePersistTurn}
              model={prefs.defaultModel}
              onModelChange={(m) => handleUpdatePrefs({ ...prefs, defaultModel: m })}
              voiceName={prefs.voiceName}
              language={prefs.language}
              onQuickNavigate={(t) => setActiveView(t)}
            />
          )}
          {activeView === 'image-studio' && (
            <ImageStudio onSaveToGallery={handleSaveToGallery} />
          )}
          {activeView === 'photo-editor' && (
            <PhotoEditor onSaveToGallery={handleSaveToGallery} />
          )}
          {activeView === 'video-studio' && (
            <VideoStudio voiceName={prefs.voiceName} onSaveToGallery={handleSaveToGallery} />
          )}
          {activeView === 'live-ai' && (
            <LiveAIView voiceName={prefs.voiceName} language={prefs.language} />
          )}
          {activeView === 'voice' && (
            <VoiceAssistantView
              model={prefs.defaultModel}
              voiceName={prefs.voiceName}
              onVoiceChange={(v) => handleUpdatePrefs({ ...prefs, voiceName: v })}
              speechRate={prefs.speechRate}
              onSpeechRateChange={(r) => handleUpdatePrefs({ ...prefs, speechRate: r })}
              language={prefs.language}
            />
          )}
          {activeView === 'coding' && (
            <CodingWorkspace model={prefs.defaultModel} onSaveToGallery={handleSaveToGallery} />
          )}
          {activeView === 'documents' && (
            <DocumentWorkspace model={prefs.defaultModel} onSaveToGallery={handleSaveToGallery} />
          )}
          {activeView === 'gallery' && (
            <GalleryView
              items={galleryItems}
              onRename={handleRenameGallery}
              onDelete={handleDeleteGallery}
            />
          )}
          {activeView === 'explore' && (
            <ExploreView onSelect={setActiveView} />
          )}
          {activeView === 'settings' && (
            <SettingsView
              prefs={prefs || DEFAULT_PREFS}
              onUpdatePrefs={handleUpdatePrefs}
              user={user}
              onOpenAuth={() => setAuthOpen(true)}
              onLogout={logoutUser}
              onClearData={handleClearData}
            />
          )}
        </main>
      </div>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LikkuApp />
    </ErrorBoundary>
  );
}
