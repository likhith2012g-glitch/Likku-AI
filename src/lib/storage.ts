import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from './firebase';
import type { ChatMessage, Conversation, GalleryItem, UserPreferences } from '../types';

const LOCAL_CONV_KEY = 'likku_ai_conversations_v1';
const LOCAL_MSG_PREFIX = 'likku_ai_messages_v1_';
const LOCAL_GALLERY_KEY = 'likku_ai_gallery_v1';
const LOCAL_PREFS_KEY = 'likku_ai_prefs_v2';

export const DEFAULT_PREFS: UserPreferences = {
  theme: 'dark',
  defaultModel: 'gemini-3.5-flash-lite',
  voiceName: 'Zephyr',
  speechRate: 1.0,
  language: 'English',
};

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `id_${Date.now()}`;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

export function loadLocalPrefs(): UserPreferences {
  try {
    const rawV2 = localStorage.getItem(LOCAL_PREFS_KEY);
    if (rawV2) return { ...DEFAULT_PREFS, ...JSON.parse(rawV2) };
    const rawV1 = localStorage.getItem('likku_ai_prefs_v1');
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as Partial<UserPreferences>;
      return {
        ...DEFAULT_PREFS,
        theme: parsed.theme === 'light' ? 'light' : 'dark',
        voiceName: parsed.voiceName || DEFAULT_PREFS.voiceName,
        speechRate: typeof parsed.speechRate === 'number' ? parsed.speechRate : DEFAULT_PREFS.speechRate,
        language: parsed.language || DEFAULT_PREFS.language,
        defaultModel: 'gemini-3.5-flash-lite',
      };
    }
    return DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveLocalPrefs(prefs: UserPreferences) {
  try {
    localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadUserProfile(uid: string): Promise<UserPreferences | null> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', safeUid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      theme: d.theme === 'light' ? 'light' : 'dark',
      defaultModel: typeof d.defaultModel === 'string' ? d.defaultModel : DEFAULT_PREFS.defaultModel,
      voiceName: typeof d.voiceName === 'string' ? d.voiceName : DEFAULT_PREFS.voiceName,
      speechRate: typeof d.speechRate === 'number' ? d.speechRate : DEFAULT_PREFS.speechRate,
      language: typeof d.language === 'string' ? d.language : DEFAULT_PREFS.language,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserProfile(
  uid: string,
  displayName: string,
  email: string | null,
  photoURL: string | null,
  prefs: UserPreferences
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    const ref = doc(db, 'users', safeUid);
    const snap = await getDoc(ref);
    const clampedRate = Math.min(2, Math.max(0.5, Number(prefs.speechRate) || 1));
    const safeName = (displayName || 'LIKKU User').trim().slice(0, 100);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: safeUid,
        displayName: safeName,
        ...(email ? { email: email.slice(0, 200) } : {}),
        ...(photoURL ? { photoURL: photoURL.slice(0, 1000) } : {}),
        theme: prefs.theme,
        defaultModel: prefs.defaultModel.slice(0, 64),
        voiceName: prefs.voiceName.slice(0, 64),
        speechRate: clampedRate,
        language: prefs.language.slice(0, 32),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName,
        ...(email ? { email: email.slice(0, 200) } : {}),
        ...(photoURL ? { photoURL: photoURL.slice(0, 1000) } : {}),
        theme: prefs.theme,
        defaultModel: prefs.defaultModel.slice(0, 64),
        voiceName: prefs.voiceName.slice(0, 64),
        speechRate: clampedRate,
        language: prefs.language.slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Conversations
export async function listConversations(uid: string | null): Promise<Conversation[]> {
  if (!uid) {
    try {
      const raw = localStorage.getItem(LOCAL_CONV_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
  const safeUid = sanitizeId(uid);
  try {
    const q = query(
      collection(db, 'conversations'),
      where('ownerId', '==', safeUid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: d.id,
        ownerId: d.ownerId,
        title: d.title,
        mode: d.mode,
        model: d.model,
        lastMessagePreview: d.lastMessagePreview || '',
        messageCount: Number(d.messageCount || 0),
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations');
  }
}

export async function createConversationRecord(uid: string | null, conv: Conversation): Promise<void> {
  if (!uid) {
    const existing = await listConversations(null);
    localStorage.setItem(LOCAL_CONV_KEY, JSON.stringify([conv, ...existing].slice(0, 50)));
    return;
  }
  const safeUid = sanitizeId(uid);
  const safeId = sanitizeId(conv.id);
  try {
    await setDoc(doc(db, 'conversations', safeId), {
      id: safeId,
      ownerId: safeUid,
      title: conv.title.slice(0, 160),
      mode: conv.mode,
      model: conv.model.slice(0, 64),
      lastMessagePreview: conv.lastMessagePreview.slice(0, 240),
      messageCount: Math.max(0, Math.min(10000, conv.messageCount)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${safeId}`);
  }
}

export async function updateConversationRecord(
  uid: string | null,
  id: string,
  patch: Partial<Pick<Conversation, 'title' | 'lastMessagePreview' | 'messageCount' | 'model' | 'mode'>>
): Promise<void> {
  if (!uid) {
    const existing = await listConversations(null);
    const updated = existing.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c));
    localStorage.setItem(LOCAL_CONV_KEY, JSON.stringify(updated));
    return;
  }
  const safeId = sanitizeId(id);
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) payload.title = patch.title.slice(0, 160);
    if (patch.lastMessagePreview !== undefined) payload.lastMessagePreview = patch.lastMessagePreview.slice(0, 240);
    if (patch.messageCount !== undefined) payload.messageCount = Math.max(0, Math.min(10000, patch.messageCount));
    if (patch.model !== undefined) payload.model = patch.model.slice(0, 64);
    if (patch.mode !== undefined) payload.mode = patch.mode;
    await updateDoc(doc(db, 'conversations', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${safeId}`);
  }
}

export async function deleteConversationRecord(uid: string | null, id: string): Promise<void> {
  if (!uid) {
    const existing = await listConversations(null);
    localStorage.setItem(LOCAL_CONV_KEY, JSON.stringify(existing.filter((c) => c.id !== id)));
    localStorage.removeItem(`${LOCAL_MSG_PREFIX}${id}`);
    return;
  }
  const safeId = sanitizeId(id);
  const safeUid = sanitizeId(uid);
  try {
    const msgsSnap = await getDocs(
      query(
        collection(db, 'conversations', safeId, 'messages'),
        where('ownerId', '==', safeUid),
        limit(200)
      )
    );
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'conversations', safeId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `conversations/${safeId}`);
  }
}

export async function listMessages(uid: string | null, conversationId: string): Promise<ChatMessage[]> {
  if (!uid) {
    try {
      const raw = localStorage.getItem(`${LOCAL_MSG_PREFIX}${conversationId}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
  const safeUid = sanitizeId(uid);
  const safeConvId = sanitizeId(conversationId);
  try {
    const q = query(
      collection(db, 'conversations', safeConvId, 'messages'),
      where('ownerId', '==', safeUid),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: d.id,
        ownerId: d.ownerId,
        conversationId: d.conversationId,
        role: d.role,
        text: d.text,
        attachmentNames: Array.isArray(d.attachmentNames) ? d.attachmentNames : undefined,
        model: d.model,
        createdAt: toMillis(d.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${safeConvId}/messages`);
  }
}

export async function saveMessageRecord(uid: string | null, message: ChatMessage): Promise<void> {
  if (!uid) {
    const existing = await listMessages(null, message.conversationId);
    const toStore = { ...message, localAttachments: undefined };
    const idx = existing.findIndex((m) => m.id === message.id);
    const next = idx >= 0 ? existing.map((m) => (m.id === message.id ? toStore : m)) : [...existing, toStore];
    localStorage.setItem(`${LOCAL_MSG_PREFIX}${message.conversationId}`, JSON.stringify(next.slice(-100)));
    return;
  }
  const safeUid = sanitizeId(uid);
  const safeConvId = sanitizeId(message.conversationId);
  const safeMsgId = sanitizeId(message.id);
  const path = `conversations/${safeConvId}/messages/${safeMsgId}`;
  try {
    const ref = doc(db, 'conversations', safeConvId, 'messages', safeMsgId);
    const payload: Record<string, unknown> = {
      id: safeMsgId,
      ownerId: safeUid,
      conversationId: safeConvId,
      role: message.role,
      text: message.text.slice(0, 60000),
      createdAt: serverTimestamp(),
    };
    if (message.attachmentNames && message.attachmentNames.length > 0) {
      payload.attachmentNames = message.attachmentNames.slice(0, 10).map((n) => n.slice(0, 200));
    }
    if (message.model) {
      payload.model = message.model.slice(0, 64);
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// Gallery
export async function listGalleryItems(uid: string | null): Promise<GalleryItem[]> {
  if (!uid) {
    try {
      const raw = localStorage.getItem(LOCAL_GALLERY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
  const safeUid = sanitizeId(uid);
  try {
    const q = query(
      collection(db, 'gallery'),
      where('ownerId', '==', safeUid),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: d.id,
        ownerId: d.ownerId,
        title: d.title,
        prompt: d.prompt,
        type: d.type,
        model: d.model,
        aspectRatio: d.aspectRatio,
        mimeType: d.mimeType,
        thumbnailData: d.thumbnailData,
        notes: d.notes,
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'gallery');
  }
}

export async function saveGalleryItem(uid: string | null, item: GalleryItem): Promise<void> {
  const safeThumb = item.thumbnailData && item.thumbnailData.length <= 240000 ? item.thumbnailData : undefined;
  if (!uid) {
    const existing = await listGalleryItems(null);
    const stored = { ...item, thumbnailData: safeThumb };
    try {
      localStorage.setItem(LOCAL_GALLERY_KEY, JSON.stringify([stored, ...existing].slice(0, 40)));
    } catch {
      // fallback without thumbnail if localStorage full
      localStorage.setItem(LOCAL_GALLERY_KEY, JSON.stringify([{ ...item, thumbnailData: undefined }, ...existing].slice(0, 40)));
    }
    return;
  }
  const safeUid = sanitizeId(uid);
  const safeId = sanitizeId(item.id);
  try {
    await setDoc(doc(db, 'gallery', safeId), {
      id: safeId,
      ownerId: safeUid,
      title: (item.title || 'Untitled Creation').slice(0, 160),
      prompt: (item.prompt || '').slice(0, 2000),
      type: item.type,
      model: item.model.slice(0, 64),
      ...(item.aspectRatio ? { aspectRatio: item.aspectRatio.slice(0, 20) } : {}),
      ...(item.mimeType ? { mimeType: item.mimeType.slice(0, 100) } : {}),
      ...(safeThumb ? { thumbnailData: safeThumb } : {}),
      ...(item.notes ? { notes: item.notes.slice(0, 4000) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gallery/${safeId}`);
  }
}

export async function renameGalleryItem(uid: string | null, id: string, title: string): Promise<void> {
  if (!uid) {
    const existing = await listGalleryItems(null);
    localStorage.setItem(
      LOCAL_GALLERY_KEY,
      JSON.stringify(existing.map((i) => (i.id === id ? { ...i, title: title.slice(0, 160), updatedAt: Date.now() } : i)))
    );
    return;
  }
  const safeId = sanitizeId(id);
  try {
    await updateDoc(doc(db, 'gallery', safeId), {
      title: title.slice(0, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gallery/${safeId}`);
  }
}

export async function deleteGalleryItem(uid: string | null, id: string): Promise<void> {
  if (!uid) {
    const existing = await listGalleryItems(null);
    localStorage.setItem(LOCAL_GALLERY_KEY, JSON.stringify(existing.filter((i) => i.id !== id)));
    return;
  }
  const safeId = sanitizeId(id);
  try {
    await deleteDoc(doc(db, 'gallery', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `gallery/${safeId}`);
  }
}

export async function clearAllUserData(uid: string | null): Promise<void> {
  if (!uid) {
    const convs = await listConversations(null);
    convs.forEach((c) => localStorage.removeItem(`${LOCAL_MSG_PREFIX}${c.id}`));
    localStorage.removeItem(LOCAL_CONV_KEY);
    localStorage.removeItem(LOCAL_GALLERY_KEY);
    return;
  }
  const convs = await listConversations(uid);
  for (const c of convs) {
    await deleteConversationRecord(uid, c.id);
  }
  const items = await listGalleryItems(uid);
  for (const i of items) {
    await deleteGalleryItem(uid, i.id);
  }
}
