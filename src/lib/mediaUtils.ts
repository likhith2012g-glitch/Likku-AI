import type { AttachmentItem, ChatMode } from '../types';
import { makeId } from './storage';

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export async function filesToAttachments(files: FileList | File[]): Promise<AttachmentItem[]> {
  const list = Array.from(files).slice(0, 6);
  const results: AttachmentItem[] = [];
  for (const file of list) {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error(`${file.name} exceeds the 15 MB limit.`);
    }
    const data = await fileToDataUrl(file);
    results.push({
      id: makeId('att'),
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      data,
      previewUrl: file.type.startsWith('image/') ? data : undefined,
    });
  }
  return results;
}

/** Compresses an image data URL into a compact JPEG thumbnail suitable for Firestore storage (< 200KB). */
export function compressImageThumbnail(dataUrl: string, maxDim = 480, quality = 0.72): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve('');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const out = canvas.toDataURL('image/jpeg', quality);
      resolve(out.length <= 240000 ? out : '');
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

export function downloadDataUrl(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadTextFile(content: string, filename: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  downloadDataUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Convert Float32 PCM (from Web Audio mic) to base64 Int16 LE PCM
export function float32ToPcmBase64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Convert base64 Int16 LE PCM (24kHz from Gemini Live) to AudioBuffer
export function pcmBase64ToAudioBuffer(ctx: AudioContext, base64: string, sampleRate = 24000): AudioBuffer | null {
  const binary = atob(base64);
  const len = binary.length;
  const samples = Math.floor(len / 2);
  if (samples <= 0) return null;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const audioBuffer = ctx.createBuffer(1, samples, sampleRate);
  const channel = audioBuffer.getChannelData(0);
  for (let i = 0; i < samples; i++) {
    channel[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return audioBuffer;
}

export interface StreamChatParams {
  model: string;
  mode: ChatMode;
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  attachments?: AttachmentItem[];
  systemInstruction?: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

export async function streamChat(params: StreamChatParams): Promise<void> {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      mode: params.mode,
      prompt: params.prompt,
      history: params.history,
      systemInstruction: params.systemInstruction,
      thinkingLevel: params.thinkingLevel,
      attachments: (params.attachments ?? []).map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        data: a.data,
      })),
    }),
  });

  if (!response.ok) {
    let msg = `Request failed (${response.status})`;
    try {
      const errJson = await response.json();
      msg = errJson.error || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Streaming response body unavailable.');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      let evt: { type: string; text?: string; error?: string };
      try {
        evt = JSON.parse(raw) as { type: string; text?: string; error?: string };
      } catch {
        continue;
      }
      if (evt.type === 'delta' && evt.text) {
        params.onDelta(evt.text);
      } else if (evt.type === 'error') {
        throw new Error(evt.error || 'Gemini API error');
      }
    }
  }
}
