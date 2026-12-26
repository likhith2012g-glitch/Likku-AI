import React, { useState } from 'react';
import { Sun, Moon, LogOut, Trash2, LogIn, ShieldCheck, Check } from 'lucide-react';
import type { User } from 'firebase/auth';
import { TEXT_MODELS, type UserPreferences } from '../types';

const VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];
const LANGUAGES = ['English', 'Hindi', 'Kannada', 'Spanish', 'French', 'German', 'Japanese', 'Arabic'];

interface SettingsViewProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: UserPreferences) => void;
  user: User | null;
  onOpenAuth: () => void;
  onLogout: () => Promise<void>;
  onClearData: () => Promise<void>;
}

export function SettingsView({
  prefs,
  onUpdatePrefs,
  user,
  onOpenAuth,
  onLogout,
  onClearData,
}: SettingsViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const patch = (partial: Partial<UserPreferences>) => {
    onUpdatePrefs({ ...prefs, ...partial });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1500);
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-wide">Settings</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Customize appearance, AI models, voice preferences, privacy, and account sync.
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs text-[#D4AF37]">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
        </div>

        {/* Account */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-5 space-y-4">
          <h2 className="text-sm font-semibold">Account &amp; Sync</h2>
          {user ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User'}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover border border-[#D4AF37]/40"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-semibold">
                    {(user.displayName || user.email || 'L')[0].toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="text-sm font-semibold">{user.displayName || 'LIKKU Account'}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:border-rose-500 hover:text-rose-500 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign in with Google or email to sync conversations, gallery items, and settings across devices.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#050A14] text-xs font-semibold shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          )}
        </section>

        {/* Appearance & Model */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-5 space-y-4">
          <h2 className="text-sm font-semibold">Appearance &amp; AI Model</h2>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium">Theme</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Royal Obsidian Dark or Crisp Light mode</p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070D19] border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => patch({ theme: 'dark' })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
                  prefs.theme === 'dark' ? 'bg-[#152445] text-[#F0D57C]' : 'text-slate-500'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
              <button
                type="button"
                onClick={() => patch({ theme: 'light' })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
                  prefs.theme === 'light' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <label className="block">
              <span className="text-xs font-medium">Default AI Model</span>
              <select
                value={prefs.defaultModel}
                onChange={(e) => patch({ defaultModel: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
              >
                {TEXT_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.tier})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium">Preferred Language</span>
              <select
                value={prefs.language}
                onChange={(e) => patch({ language: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* Voice */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-5 space-y-4">
          <h2 className="text-sm font-semibold">Voice &amp; Speech</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium">Assistant Voice</span>
              <select
                value={prefs.voiceName}
                onChange={(e) => patch({ voiceName: e.target.value })}
                className="mt-1.5 w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19]"
              >
                {VOICES.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium">Playback Speed ({prefs.speechRate.toFixed(2)}x)</span>
              <input
                type="range"
                min={0.75}
                max={1.5}
                step={0.05}
                value={prefs.speechRate}
                onChange={(e) => patch({ speechRate: Number(e.target.value) })}
                className="mt-3 w-full accent-[#D4AF37]"
              />
            </label>
          </div>
        </section>

        {/* Privacy & Data Management */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1222] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
            <span>Privacy &amp; Data Control</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            API keys remain server-side only and are never sent to the browser. Camera and microphone permissions are only requested when you launch Live AI, Voice Assistant, or Camera Capture.
          </p>
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-500/30 text-rose-500 text-xs font-medium hover:bg-rose-500/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete All Chat History &amp; Gallery Items
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onClearData();
                  setConfirmClear(false);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                Confirm Permanent Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
              >
                Cancel
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
