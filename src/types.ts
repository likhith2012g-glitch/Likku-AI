export type WorkspaceView =
  | 'chat'
  | 'image-studio'
  | 'photo-editor'
  | 'video-studio'
  | 'live-ai'
  | 'voice'
  | 'coding'
  | 'documents'
  | 'gallery'
  | 'explore'
  | 'settings';

export type ChatMode = 'chat' | 'code' | 'voice' | 'document';

export interface AttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  data: string; // base64 data URL
  previewUrl?: string;
}

export interface ChatMessage {
  id: string;
  ownerId?: string;
  conversationId: string;
  role: 'user' | 'assistant';
  text: string;
  attachmentNames?: string[];
  localAttachments?: AttachmentItem[];
  model?: string;
  createdAt: number;
}

export interface Conversation {
  id: string;
  ownerId?: string;
  title: string;
  mode: ChatMode;
  model: string;
  lastMessagePreview: string;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface GalleryItem {
  id: string;
  ownerId?: string;
  title: string;
  prompt: string;
  type: 'image' | 'edit' | 'video' | 'document' | 'code';
  model: string;
  aspectRatio?: string;
  mimeType?: string;
  thumbnailData?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserPreferences {
  theme: 'dark' | 'light';
  defaultModel: string;
  voiceName: string;
  speechRate: number;
  language: string;
}

export interface ModelOption {
  id: string;
  label: string;
  description: string;
  tier: 'Standard' | 'Paid Key';
}

export const TEXT_MODELS: ModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash Lite (Fastest)', description: 'Instant multimodal chat, vision, docs & coding (~1–2s)', tier: 'Standard' },
  { id: 'gemini-helium', label: 'Gemini Helium', description: 'Higher-capacity multimodal reasoning & analysis', tier: 'Standard' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', description: 'Advanced coding, math & complex reasoning', tier: 'Paid Key' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', description: 'Deep architecture & root-cause reasoning', tier: 'Paid Key' },
  { id: 'openai:gpt-4o-mini', label: 'OpenAI GPT-4o Mini', description: 'Fast OpenAI chat & vision (requires OPENAI_API_KEY)', tier: 'Paid Key' },
  { id: 'openai:gpt-4o', label: 'OpenAI GPT-4o', description: 'Flagship OpenAI reasoning & vision (requires OPENAI_API_KEY)', tier: 'Paid Key' },
  { id: 'groq:llama-3.3-70b-versatile', label: 'Groq Llama 3.3 70B', description: 'Ultra-low-latency Groq chat (requires GROQ_API_KEY)', tier: 'Standard' },
];

export const IMAGE_MODELS: ModelOption[] = [
  { id: 'gemini-3.1-flash-lite-image', label: 'Nano Banana Lite', description: 'Fast image generation & photo editing', tier: 'Paid Key' },
  { id: 'gemini-nano-banana-3', label: 'Nano Banana 3', description: 'High-resolution 1K–4K studio generation', tier: 'Paid Key' },
  { id: 'openai:gpt-image-1', label: 'OpenAI GPT Image 1', description: 'Image generation via OPENAI_API_KEY', tier: 'Paid Key' },
];

export const BRAND_ASSETS = {
  logo: '/src/assets/images/likku_ai_logo_1798197265886.jpg',
  studioBackdrop: '/src/assets/images/studio_hero_backdrop_1798197266828.jpg',
  goldenRobot: '/src/assets/images/showcase_golden_robot_1798197267748.jpg',
  royalArt: '/src/assets/images/showcase_royal_art_1798197267062.jpg',
};
