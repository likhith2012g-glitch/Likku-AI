import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import rateLimit from 'express-rate-limit';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared server-side Gemini clients (API key never leaves the server)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const mediaBetaAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    timeout: 300_000,
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_TEXT_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

const ALLOWED_IMAGE_MODELS = new Set([
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-3',
  'gemini-3-pro-image',
  'openai:gpt-image-1',
]);

const ALLOWED_OPENAI_CHAT_MODELS = new Set(['gpt-4o', 'gpt-4o-mini']);
const ALLOWED_GROQ_CHAT_MODELS = new Set(['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']);

async function streamOpenAICompatibleChat(opts: {
  url: string;
  apiKey: string;
  providerName: string;
  secretName: string;
  model: string;
  systemInstruction: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  prompt: string;
  attachments: Array<{ name: string; mimeType: string; data: string }>;
  signal: AbortSignal;
  onDelta: (text: string) => void;
}) {
  if (!opts.apiKey) {
    throw new Error(`${opts.secretName} is not configured. Add it in Settings > Secrets to use ${opts.providerName} models.`);
  }

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: opts.systemInstruction },
    ...opts.history.filter((m) => m.text.trim()).map((m) => ({ role: m.role, content: m.text })),
  ];

  const hasImages = opts.attachments.some((a) => a.mimeType.startsWith('image/'));
  if (hasImages && opts.providerName === 'OpenAI') {
    const content: Array<Record<string, unknown>> = [];
    for (const att of opts.attachments) {
      if (att.mimeType.startsWith('image/')) {
        const stripped = stripDataUrlPrefix(att.data);
        const dataUrl = `data:${stripped.mimeType || att.mimeType};base64,${stripped.data}`;
        content.push({ type: 'image_url', image_url: { url: dataUrl } });
      } else {
        const textBlocks = await extractDocumentBlocks(att);
        for (const b of textBlocks) {
          if (b.type === 'text' && typeof b.text === 'string') {
            content.push({ type: 'text', text: b.text });
          }
        }
      }
    }
    content.push({ type: 'text', text: opts.prompt || 'Analyze the attached file(s).' });
    messages.push({ role: 'user', content });
  } else {
    const docTextParts: string[] = [];
    for (const att of opts.attachments) {
      if (!att.mimeType.startsWith('image/')) {
        const textBlocks = await extractDocumentBlocks(att);
        for (const b of textBlocks) {
          if (b.type === 'text' && typeof b.text === 'string') {
            docTextParts.push(b.text);
          }
        }
      }
    }
    const combined = [...docTextParts, opts.prompt].filter(Boolean).join('\n\n');
    messages.push({ role: 'user', content: combined || 'Hello' });
  }

  const response = await fetch(opts.url, {
    method: 'POST',
    signal: opts.signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      messages,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`${opts.providerName} API error (${response.status}): ${errText.slice(0, 260)}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error(`${opts.providerName} streaming body unavailable.`);

  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) opts.onDelta(delta);
      } catch {
        // ignore partial JSON chunks
      }
    }
  }
}

const PAID_MODELS = new Set([
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-3',
  'gemini-3-pro-image',
  'gemini-omni-1.2-flash',
]);

const ALLOWED_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;

const SYSTEM_BASE = `You are LIKKU AI, a refined, intelligent personal multimodal AI assistant.
Whenever anyone explicitly asks who designed, created, built, or made you (or asks about your creator/origin), clearly state: "I was designed by LIKHITH SV from PSSEMR School." Do not mention your creator unprompted on unrelated questions.
Respond clearly, thoroughly, and accurately using clean Markdown formatting when helpful.
When writing code, include clear language-tagged code blocks and concise explanations.
When solving math or analyzing images/documents, show logical step-by-step reasoning.`;

const CODE_SYSTEM_BASE = `You are LIKKU AI Coding Studio, a senior software architect and debugging specialist.
Only if the user explicitly asks who designed, created, built, or made you, state: "I was designed by LIKHITH SV from PSSEMR School." Never prepend that line to unrelated coding answers.
Generate clean, production-grade code in HTML, CSS, JavaScript, TypeScript, Python, Java, C++, React, and Node.js.
Provide clear explanations, highlight edge cases and potential bugs, and always wrap code in fenced blocks with the exact language tag.`;

function formatApiError(err: unknown): { status: number; message: string; requiresPaidKey?: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch = (err as { status?: number })?.status;

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message: 'GEMINI_API_KEY is not configured. Open Settings > Secrets in AI Studio to attach your Gemini API key.',
    };
  }

  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(raw) || statusMatch === 403) {
    return {
      status: 403,
      message: 'Gemini API rejected the key (invalid or permission denied). Please check your API key in Settings > Secrets.',
    };
  }

  if (/RESOURCE_EXHAUSTED|quota|billing|429/i.test(raw) || statusMatch === 429) {
    return {
      status: 429,
      message: 'API quota exceeded or this model requires a billing-enabled Gemini API key. Check or upgrade your key in Settings > Secrets.',
      requiresPaidKey: true,
    };
  }

  if (/NOT_FOUND|404/i.test(raw) || statusMatch === 404) {
    return {
      status: 404,
      message: `Requested Gemini model is unavailable on this key or endpoint: ${raw.slice(0, 220)}`,
    };
  }

  return {
    status: typeof statusMatch === 'number' && statusMatch >= 400 && statusMatch < 600 ? statusMatch : 500,
    message: raw.slice(0, 400) || 'Unexpected server error while calling Gemini API.',
  };
}

function cleanMimeType(raw?: string): string | undefined {
  if (!raw) return undefined;
  const base = raw.split(';')[0].trim().toLowerCase();
  return base || undefined;
}

function stripDataUrlPrefix(input: string): { data: string; mimeType?: string } {
  const trimmed = input.trim();
  // Handles parameters like data:audio/webm;codecs=opus;base64,... or data:text/plain;charset=utf-8;base64,...
  const match = trimmed.match(/^data:([^;,]+)(?:;[^,]+)*;base64,([\s\S]+)$/i);
  if (match) {
    return { mimeType: cleanMimeType(match[1]), data: match[2].replace(/\s+/g, '') };
  }
  const fallbackComma = trimmed.startsWith('data:') ? trimmed.indexOf(',') : -1;
  if (fallbackComma !== -1) {
    const header = trimmed.slice(5, fallbackComma);
    const mimePart = cleanMimeType(header);
    const payload = trimmed.slice(fallbackComma + 1);
    if (/;base64/i.test(header)) {
      return { mimeType: mimePart, data: payload.replace(/\s+/g, '') };
    }
    return { mimeType: mimePart, data: Buffer.from(decodeURIComponent(payload), 'utf-8').toString('base64') };
  }
  return { data: trimmed.replace(/\s+/g, '') };
}

function safeMimeFromFilename(filename: string, provided?: string): string {
  const cleaned = cleanMimeType(provided);
  if (cleaned && cleaned !== 'application/octet-stream') return cleaned;
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.csv': 'text/csv',
    '.json': 'application/json',
    '.js': 'text/javascript',
    '.ts': 'text/typescript',
    '.tsx': 'text/typescript',
    '.jsx': 'text/javascript',
    '.py': 'text/x-python',
    '.java': 'text/x-java',
    '.cpp': 'text/x-c++src',
    '.c': 'text/x-csrc',
    '.html': 'text/html',
    '.css': 'text/css',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return map[ext] || 'text/plain';
}

async function extractDocumentBlocks(att: {
  name: string;
  mimeType: string;
  data: string;
}): Promise<Array<Record<string, unknown>>> {
  const { data: base64, mimeType: dataUrlMime } = stripDataUrlPrefix(att.data);
  const buffer = Buffer.from(base64, 'base64');
  const mime = safeMimeFromFilename(att.name, dataUrlMime || att.mimeType);
  const ext = path.extname(att.name).toLowerCase();

  // Images
  if (mime.startsWith('image/')) {
    return [
      { type: 'image', mime_type: mime, data: base64 },
      { type: 'text', text: `[Attached image: ${att.name}]` },
    ];
  }

  // Native PDF document
  if (mime === 'application/pdf' || ext === '.pdf') {
    return [
      { type: 'document', mime_type: 'application/pdf', data: base64 },
      { type: 'text', text: `[Attached PDF: ${att.name}]` },
    ];
  }

  // DOCX extraction via mammoth
  if (ext === '.docx' || mime.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value.trim().slice(0, 80000);
    return [{ type: 'text', text: `[Document: ${att.name}]\n${text}` }];
  }

  // XLSX / CSV spreadsheet extraction via xlsx
  if (ext === '.xlsx' || ext === '.xls' || mime.includes('spreadsheetml')) {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheetTexts: string[] = [];
    for (const sheetName of workbook.SheetNames.slice(0, 6)) {
      const sheet = workbook.Sheets[sheetName];
      const csv = XLSX.utils.sheet_to_csv(sheet).slice(0, 20000);
      sheetTexts.push(`--- Sheet: ${sheetName} ---\n${csv}`);
    }
    return [{ type: 'text', text: `[Spreadsheet: ${att.name}]\n${sheetTexts.join('\n\n')}` }];
  }

  // Plain text, CSV, Markdown, Source code
  const decoded = buffer.toString('utf-8').slice(0, 80000);
  return [{ type: 'text', text: `[File: ${att.name} (${mime})]\n\`\`\`\n${decoded}\n\`\`\`` }];
}

const app = express();
app.set('trust proxy', 1);

app.use(express.json({ limit: '25mb' }));

// Rate limits on API endpoints
const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

const mediaLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Media generation rate limit reached. Please try again in a minute.' },
});

app.use('/api/', generalLimiter);

// Health endpoint (exposes zero secrets)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    models: {
      chat: [
        ...Array.from(ALLOWED_TEXT_MODELS),
        'openai:gpt-4o-mini',
        'openai:gpt-4o',
        'groq:llama-3.3-70b-versatile',
      ],
      image: Array.from(ALLOWED_IMAGE_MODELS),
      video: ['gemini-omni-1.2-flash'],
      live: ['gemini-4-live'],
      tts: ['gemini-3.8-flash-lite-tts'],
      transcribe: ['gemini-3.5-transcribe'],
    },
  });
});

// Schemas
const AttachmentSchema = z.object({
  name: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  data: z.string().min(1).max(20_000_000),
});

const ChatStreamSchema = z.object({
  model: z.string().default('gemini-3.5-flash-lite'),
  mode: z.enum(['chat', 'code', 'voice', 'document']).default('chat'),
  systemInstruction: z.string().max(4000).optional(),
  thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(40000),
      })
    )
    .max(30)
    .default([]),
  prompt: z.string().max(40000).default(''),
  attachments: z.array(AttachmentSchema).max(6).default([]),
});

// POST /api/chat/stream — Streaming SSE Multimodal Chat / Vision / Docs / Coding
app.post('/api/chat/stream', async (req: Request, res: Response) => {
  const parsed = ChatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat payload', details: parsed.error.flatten() });
    return;
  }

  const { model: requestedModel, mode, systemInstruction, thinkingLevel, history, prompt, attachments } = parsed.data;
  const model = ALLOWED_TEXT_MODELS.has(requestedModel) ? requestedModel : 'gemini-3.5-flash-lite';

  if (!prompt.trim() && attachments.length === 0) {
    res.status(400).json({ error: 'Please provide a prompt or attach a file.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let aborted = false;
  const upstreamAbort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      aborted = true;
      upstreamAbort.abort();
    }
  });

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!aborted && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const baseInstruction = mode === 'code' ? CODE_SYSTEM_BASE : SYSTEM_BASE;
    const finalInstruction = systemInstruction ? `${baseInstruction}\n\n${systemInstruction}` : baseInstruction;

    if (requestedModel.startsWith('openai:')) {
      const openaiModel = requestedModel.slice('openai:'.length);
      if (!ALLOWED_OPENAI_CHAT_MODELS.has(openaiModel)) {
        throw new Error(`Unsupported OpenAI model: ${openaiModel}`);
      }
      await streamOpenAICompatibleChat({
        url: 'https://api.openai.com/v1/chat/completions',
        apiKey: process.env.OPENAI_API_KEY || '',
        providerName: 'OpenAI',
        secretName: 'OPENAI_API_KEY',
        model: openaiModel,
        systemInstruction: finalInstruction,
        history,
        prompt: prompt.trim(),
        attachments,
        signal: upstreamAbort.signal,
        onDelta: (text) => sendEvent({ type: 'delta', text }),
      });
      sendEvent({ type: 'done', model: requestedModel, paidModel: true });
      return;
    }

    if (requestedModel.startsWith('groq:')) {
      const groqModel = requestedModel.slice('groq:'.length);
      if (!ALLOWED_GROQ_CHAT_MODELS.has(groqModel)) {
        throw new Error(`Unsupported Groq model: ${groqModel}`);
      }
      await streamOpenAICompatibleChat({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY || '',
        providerName: 'Groq',
        secretName: 'GROQ_API_KEY',
        model: groqModel,
        systemInstruction: finalInstruction,
        history,
        prompt: prompt.trim(),
        attachments,
        signal: upstreamAbort.signal,
        onDelta: (text) => sendEvent({ type: 'delta', text }),
      });
      sendEvent({ type: 'done', model: requestedModel, paidModel: false });
      return;
    }

    const steps: Array<Record<string, unknown>> = [];

    for (const msg of history) {
      if (!msg.text.trim()) continue;
      if (msg.role === 'user') {
        steps.push({
          type: 'user_input',
          content: [{ type: 'text', text: msg.text }],
        });
      } else {
        steps.push({
          type: 'model_output',
          content: [{ type: 'text', text: msg.text }],
        });
      }
    }

    const currentContent: Array<Record<string, unknown>> = [];
    for (const att of attachments) {
      const blocks = await extractDocumentBlocks(att);
      currentContent.push(...blocks);
    }

    const effectivePrompt = prompt.trim() || 'Analyze the attached file(s) thoroughly and explain what you see.';
    currentContent.push({ type: 'text', text: effectivePrompt });

    steps.push({
      type: 'user_input',
      content: currentContent,
    });

    const generationConfig: Record<string, unknown> = {};
    const effectiveThinking = thinkingLevel ?? (mode === 'code' ? 'low' : 'minimal');
    if (effectiveThinking === 'minimal' && model !== 'gemini-helium' && model !== 'gemini-3.5-flash-lite') {
      generationConfig.thinking_level = 'low';
    } else {
      generationConfig.thinking_level = effectiveThinking;
    }

    const stream = await ai.interactions.create({
      model,
      input: steps as never,
      system_instruction: finalInstruction,
      generation_config: generationConfig as never,
      stream: true,
      store: false,
    });

    for await (const event of stream) {
      if (aborted) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        sendEvent({ type: 'delta', text: event.delta.text });
      }
    }

    sendEvent({ type: 'done', model, paidModel: PAID_MODELS.has(model) });
  } catch (err) {
    if (requestedModel.startsWith('openai:') || requestedModel.startsWith('groq:')) {
      const msg = err instanceof Error ? err.message : 'External provider request failed.';
      sendEvent({ type: 'error', error: msg, status: 503, requiresPaidKey: requestedModel.startsWith('openai:') });
    } else {
      const formatted = formatApiError(err);
      sendEvent({ type: 'error', error: formatted.message, status: formatted.status, requiresPaidKey: formatted.requiresPaidKey });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// POST /api/images/generate — Real AI Image Generation (gemini-3.1-flash-lite-image / gemini-nano-banana-3)
const ImageGenSchema = z.object({
  prompt: z.string().min(1).max(2000),
  model: z.string().default('gemini-3.1-flash-lite-image'),
  aspectRatio: z.enum(ALLOWED_ASPECT_RATIOS).default('1:1'),
  imageSize: z.enum(['1K', '2K', '4K']).default('1K'),
  style: z.string().max(100).optional(),
  count: z.number().int().min(1).max(4).default(1),
  referenceImage: z
    .object({
      mimeType: z.string(),
      data: z.string(),
    })
    .optional(),
});

app.post('/api/images/generate', mediaLimiter, async (req: Request, res: Response) => {
  const parsed = ImageGenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image generation request.' });
    return;
  }

  const { prompt, model: reqModel, aspectRatio, imageSize, style, count, referenceImage } = parsed.data;
  const model = ALLOWED_IMAGE_MODELS.has(reqModel) ? reqModel : 'gemini-3.1-flash-lite-image';
  const styledPrompt = style && style !== 'None' ? `${prompt.trim()}. Visual style: ${style}.` : prompt.trim();

  if (model === 'openai:gpt-image-1') {
    if (!process.env.OPENAI_API_KEY) {
      res.status(503).json({
        error: 'OPENAI_API_KEY is not configured in Settings > Secrets. Switch the model dropdown to Nano Banana Lite (Gemini), or add OPENAI_API_KEY in Settings > Secrets.',
        requiresPaidKey: true,
        model,
      });
      return;
    }
    try {
      const sizeMap: Record<string, string> = {
        '1:1': '1024x1024',
        '16:9': '1536x1024',
        '3:2': '1536x1024',
        '4:3': '1536x1024',
        '9:16': '1024x1536',
        '3:4': '1024x1536',
        '2:3': '1024x1536',
      };
      const upstream = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-image-1',
          prompt: styledPrompt,
          n: count,
          size: sizeMap[aspectRatio] || '1024x1024',
        }),
      });
      const json = (await upstream.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
        error?: { message?: string };
      };
      if (!upstream.ok) {
        throw new Error(json.error?.message || `OpenAI image error (${upstream.status})`);
      }
      const images = (json.data ?? [])
        .map((item) => {
          if (item.b64_json) {
            return { url: `data:image/png;base64,${item.b64_json}`, mimeType: 'image/png', model };
          }
          if (item.url) {
            return { url: item.url, mimeType: 'image/png', model };
          }
          return null;
        })
        .filter((x): x is { url: string; mimeType: string; model: string } => Boolean(x));
      res.json({ images });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'OpenAI image generation failed.',
        requiresPaidKey: true,
        model,
      });
    }
    return;
  }

  try {
    const runOnce = async () => {
      const responseFormat: Record<string, unknown> = {
        type: 'image',
        aspect_ratio: aspectRatio,
      };
      if (model === 'gemini-nano-banana-3' || model === 'gemini-3-pro-image') {
        responseFormat.image_size = imageSize;
      }

      const inputPayload = referenceImage
        ? [
            {
              type: 'image',
              mime_type: stripDataUrlPrefix(referenceImage.data).mimeType || referenceImage.mimeType,
              data: stripDataUrlPrefix(referenceImage.data).data,
            },
            { type: 'text', text: styledPrompt },
          ]
        : styledPrompt;

      const interaction = await ai.interactions.create({
        model,
        input: inputPayload as never,
        response_format: responseFormat as never,
        store: false,
      });

      const img = interaction.output_image;
      if (!img?.data) {
        throw new Error(`No image returned by ${model} (status: ${interaction.status ?? 'unknown'}).`);
      }
      const mimeType = img.mime_type || 'image/png';
      return {
        url: `data:${mimeType};base64,${img.data}`,
        mimeType,
        model,
      };
    };

    const images = await Promise.all(Array.from({ length: count }, () => runOnce()));
    res.json({ images });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      requiresPaidKey: formatted.requiresPaidKey ?? true,
      model,
    });
  }
});

// POST /api/images/edit — Real AI Photo Editing
const ImageEditSchema = z.object({
  prompt: z.string().min(1).max(2000),
  model: z.string().default('gemini-3.1-flash-lite-image'),
  imageData: z.string().min(1).max(20_000_000),
  mimeType: z.string().default('image/png'),
  variations: z.number().int().min(1).max(3).default(1),
});

app.post('/api/images/edit', mediaLimiter, async (req: Request, res: Response) => {
  const parsed = ImageEditSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid photo edit request.' });
    return;
  }

  const { prompt, model: reqModel, imageData, mimeType, variations } = parsed.data;
  const model =
    ALLOWED_IMAGE_MODELS.has(reqModel) && !reqModel.startsWith('openai:')
      ? reqModel
      : 'gemini-3.1-flash-lite-image';
  const stripped = stripDataUrlPrefix(imageData);

  try {
    const runEdit = async () => {
      const interaction = await ai.interactions.create({
        model,
        input: [
          {
            type: 'image',
            data: stripped.data,
            mime_type: stripped.mimeType || mimeType,
          },
          {
            type: 'text',
            text: `Edit this photograph strictly according to this instruction while preserving subject identity, realism, and high quality: ${prompt.trim()}`,
          },
        ] as never,
        response_format: { type: 'image' } as never,
        store: false,
      });

      const edited = interaction.output_image;
      if (!edited?.data) {
        throw new Error(`No edited image returned by ${model}.`);
      }
      const outMime = edited.mime_type || 'image/png';
      return {
        url: `data:${outMime};base64,${edited.data}`,
        mimeType: outMime,
        model,
      };
    };

    const results = await Promise.all(Array.from({ length: variations }, () => runEdit()));
    res.json({ results });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      requiresPaidKey: formatted.requiresPaidKey ?? true,
      model,
    });
  }
});

// POST /api/videos/generate — Real AI Video Generation / Image-to-Video (gemini-omni-1.2-flash)
const VideoGenSchema = z.object({
  prompt: z.string().min(1).max(2000),
  aspectRatio: z.enum(['16:9', '9:16']).default('16:9'),
  duration: z.enum(['5s', '8s', '10s', '15s']).default('8s'),
  resolution: z.enum(['360p', '720p', '1080p']).default('720p'),
  imageData: z.string().max(20_000_000).optional(),
  imageMimeType: z.string().optional(),
});

app.post('/api/videos/generate', mediaLimiter, async (req: Request, res: Response) => {
  const parsed = VideoGenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid video generation request.' });
    return;
  }

  const { prompt, aspectRatio, duration, resolution, imageData, imageMimeType } = parsed.data;

  try {
    const input = imageData
      ? [
          {
            type: 'image',
            mime_type: stripDataUrlPrefix(imageData).mimeType || imageMimeType || 'image/png',
            data: stripDataUrlPrefix(imageData).data,
          },
          { type: 'text', text: prompt.trim() },
        ]
      : prompt.trim();

    const interaction = await mediaBetaAi.interactions.create(
      {
        model: 'gemini-omni-1.2-flash',
        input: input as never,
        background: false,
        store: false,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: aspectRatio,
          duration,
          resolution,
        } as never,
      },
      { timeout: 300_000 }
    );

    const videoPart = interaction.output_video;
    let videoBuffer: Buffer;
    let mimeType = videoPart?.mime_type || 'video/mp4';

    if (videoPart?.data) {
      videoBuffer = Buffer.from(videoPart.data, 'base64');
    } else if (videoPart?.uri) {
      const parsedUri = new URL(videoPart.uri);
      if (parsedUri.protocol !== 'https:' || parsedUri.hostname !== 'generativelanguage.googleapis.com') {
        throw new Error(`Unexpected video output host: ${parsedUri.origin}`);
      }
      const upstream = await fetch(parsedUri, {
        headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      });
      if (!upstream.ok) {
        throw new Error(`Video download failed: HTTP ${upstream.status}`);
      }
      mimeType = upstream.headers.get('content-type') || mimeType;
      videoBuffer = Buffer.from(await upstream.arrayBuffer());
    } else {
      throw new Error(`No video returned by gemini-omni-1.2-flash (status: ${interaction.status ?? 'unknown'}).`);
    }

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(videoBuffer.length));
    res.send(videoBuffer);
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      requiresPaidKey: formatted.requiresPaidKey ?? true,
      model: 'gemini-omni-1.2-flash',
    });
  }
});

// POST /api/audio/tts — Real Gemini Text-to-Speech (WAV output)
const TtsSchema = z.object({
  text: z.string().min(1).max(6000),
  voice: z.string().default('Kore'),
  language: z.string().default('en-US'),
  style: z.string().max(200).optional(),
});

app.post('/api/audio/tts', async (req: Request, res: Response) => {
  const parsed = TtsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid TTS request.' });
    return;
  }

  const { text, voice, language, style } = parsed.data;

  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text,
          ...(style
            ? {
                annotations: [
                  {
                    type: 'speech_metadata',
                    style,
                  },
                ],
              }
            : {}),
        },
      ] as never,
      response_format: { type: 'audio' } as never,
      generation_config: {
        speech_config: [
          {
            language,
            voice,
          },
        ],
      } as never,
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new Error('No audio returned by Gemini TTS.');
    }

    const wavBuffer = Buffer.from(audio.data, 'base64');
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wavBuffer.length));
    res.send(wavBuffer);
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// POST /api/audio/transcribe — Real Audio Transcription (gemini-3.5-transcribe)
const TranscribeSchema = z.object({
  audioData: z.string().min(1).max(15_000_000),
  mimeType: z.string().default('audio/webm'),
});

app.post('/api/audio/transcribe', async (req: Request, res: Response) => {
  const parsed = TranscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid audio transcription request.' });
    return;
  }

  const { audioData, mimeType } = parsed.data;
  const stripped = stripDataUrlPrefix(audioData);
  const cleanMime = cleanMimeType(stripped.mimeType || mimeType) || 'audio/webm';
  const normalizedAudioMime =
    cleanMime === 'audio/mp3'
      ? 'audio/mpeg'
      : cleanMime === 'audio/x-wav' || cleanMime === 'audio/wave'
      ? 'audio/wav'
      : cleanMime === 'video/webm'
      ? 'audio/webm'
      : cleanMime;

  if (!stripped.data || stripped.data.length < 16) {
    res.status(400).json({ error: 'Recorded audio is empty. Please hold and speak into your microphone, then try again.' });
    return;
  }

  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: stripped.data,
          mime_type: normalizedAudioMime,
        },
        {
          type: 'text',
          text: 'Transcribe the spoken words accurately with proper punctuation. Return only the spoken words.',
        },
      ] as never,
      store: false,
    });

    res.json({ text: (interaction.output_text || '').trim() });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// GET /api/live/voices — Preset voices for Live AI & TTS
app.get('/api/live/voices', async (_req: Request, res: Response) => {
  const fallback = [
    { id: 'Zephyr', display_name: 'Zephyr', gender: 'female', description: 'Warm and articulate' },
    { id: 'Kore', display_name: 'Kore', gender: 'female', description: 'Clear and composed' },
    { id: 'Puck', display_name: 'Puck', gender: 'male', description: 'Upbeat and energetic' },
    { id: 'Charon', display_name: 'Charon', gender: 'male', description: 'Deep and informative' },
    { id: 'Fenrir', display_name: 'Fenrir', gender: 'male', description: 'Resonant and bold' },
  ];

  try {
    const result = await liveAi.voices.list({ type: ['prebuilt'], page_size: 20 });
    const voices = (result.voices ?? []).map((v) => ({
      id: v.id,
      display_name: v.display_name || v.id,
      gender: v.gender || 'neutral',
      description: v.description || '',
    }));
    res.json({ voices: voices.length > 0 ? voices : fallback });
  } catch {
    res.json({ voices: fallback });
  }
});

// Global error handler for Express
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).json({ error: err.message || 'Internal server error' });
});

async function startServer() {
  const server = http.createServer(app);

  // WebSocket server for Gemini Live API (/ws/live)
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws/live', `http://${req.headers.host || 'localhost'}`);
    const voiceName = (reqUrl.searchParams.get('voice') || 'Zephyr').slice(0, 64);
    const language = (reqUrl.searchParams.get('language') || 'English').slice(0, 40);

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let closed = false;
    let geminiReady = false;
    let userClosing = false;

    const sendSafe = (data: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(data));
        } catch {
          // ignore send errors on closing socket
        }
      }
    };

    // Keep WebSocket alive through reverse proxies (Cloud Run / iframe gateways)
    const heartbeat = setInterval(() => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.ping();
        } catch {
          // ignore
        }
      }
    }, 20_000);

    const connectLive = async () => {
      if (!process.env.GEMINI_API_KEY) {
        sendSafe({
          type: 'error',
          error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to start Live AI.',
        });
        clientWs.close();
        return;
      }

      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
            systemInstruction: `You are LIKKU AI Live, a real-time multimodal voice and vision assistant.
Only when asked who designed, created, built, or made you, clearly say: "I was designed by LIKHITH SV from PSSEMR School."
Respond naturally, concisely, and warmly in ${language}.
When the user shows their camera, carefully describe and analyze what is visible (objects, text, documents, math problems, machines, surroundings).
Keep spoken replies conversational and easy to follow.`,
          },
          callbacks: {
            onopen: () => {
              geminiReady = true;
              sendSafe({ type: 'ready', model: 'gemini-4-live', voice: voiceName });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendSafe({ type: 'inputTranscript', text: content.inputTranscription.text });
              }
              if (content?.outputTranscription?.text) {
                sendSafe({ type: 'outputTranscript', text: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data && (!part.inlineData.mimeType || part.inlineData.mimeType.startsWith('audio/'))) {
                  sendSafe({ type: 'audio', audio: part.inlineData.data, mimeType: part.inlineData.mimeType });
                }
              }
              if (content?.interrupted) {
                sendSafe({ type: 'interrupted' });
              }
              if (content?.turnComplete) {
                sendSafe({ type: 'turnComplete' });
              }
            },
            onerror: (event) => {
              sendSafe({ type: 'error', error: (event as { message?: string })?.message || 'Live AI connection error.' });
            },
            onclose: (event) => {
              geminiReady = false;
              const ev = event as { code?: number; reason?: string } | undefined;
              const code = ev?.code;
              const reason = ev?.reason;
              if (!userClosing && code && code !== 1000 && code !== 1005) {
                sendSafe({
                  type: 'error',
                  error: `Live AI session closed (${code})${reason ? `: ${reason}` : ''}.`,
                });
              }
              sendSafe({ type: 'closed', code, reason });
            },
          },
        });
        geminiReady = true;
        // Speak a brief opening greeting so the user immediately hears Live AI talking
        if (session && !closed) {
          try {
            session.sendRealtimeInput({
              text: `Say a brief, warm one-sentence spoken greeting in ${language} introducing yourself as LIKKU AI and letting the user know they can talk to you or show their camera.`,
            });
          } catch {
            // Non-fatal: session remains open for user input
          }
        }
      } catch (err) {
        const formatted = formatApiError(err);
        sendSafe({ type: 'error', error: formatted.message });
        clientWs.close();
      }
    };

    const sessionReady = connectLive();

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          video?: string;
          text?: string;
          systemInstruction?: string;
        };
        if (msg.type === 'ping') {
          sendSafe({ type: 'pong' });
          return;
        }
        await sessionReady;
        if (!session || !geminiReady || closed) return;

        if (msg.type === 'audio' && msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'video' && msg.video) {
          session.sendRealtimeInput({
            video: { data: msg.video, mimeType: 'image/jpeg' },
          });
        } else if (msg.type === 'text' && msg.text) {
          session.sendRealtimeInput({ text: msg.text });
        } else if (msg.type === 'context' && msg.systemInstruction) {
          session.sendContextUpdate({ systemInstruction: msg.systemInstruction });
        }
      } catch {
        // Ignore malformed packets safely
      }
    });

    clientWs.on('close', () => {
      closed = true;
      userClosing = true;
      geminiReady = false;
      clearInterval(heartbeat);
      try {
        session?.close();
      } catch {
        // Ignore cleanup errors
      }
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '..', 'dist');
    const fallbackDist = path.resolve(__dirname, 'dist');
    const staticRoot = fs.existsSync(path.join(distDir, 'index.html')) ? distDir : fallbackDist;
    app.use(express.static(staticRoot));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`LIKKU AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LIKKU AI server:', err);
  process.exit(1);
});
