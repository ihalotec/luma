export type ToolMode = 'chat' | 'doc' | 'slides' | 'visual';

export type ReasoningMode = 'fast' | 'deep';

export type ResponseTone = 'concise' | 'balanced' | 'detailed';

export type SlideThemeId = 'editorial' | 'executive' | 'minimal' | 'warm';

export type SlideLayout = 'title' | 'bullets' | 'two-column' | 'metrics' | 'quote' | 'closing';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document';
  /** Base64 content without data URL prefix for binary/image uploads */
  base64Data?: string;
  /** Preview URL (data URL) for images */
  previewUrl?: string;
  /** Plain text content extracted for text/md/csv/json files */
  textContent?: string;
}

export interface DocumentArtifact {
  id: string;
  type: 'document';
  title: string;
  subtitle: string;
  category: string;
  content: string;
  updatedAt: number;
}

export interface SlideMetric {
  label: string;
  value: string;
  note?: string;
}

export interface SlideItem {
  id: string;
  layout: SlideLayout;
  title: string;
  subtitle?: string;
  bullets?: string[];
  rightTitle?: string;
  rightBullets?: string[];
  metrics?: SlideMetric[];
  quote?: string;
  quoteAuthor?: string;
  speakerNotes?: string;
}

export interface SlideDeckArtifact {
  id: string;
  type: 'slides';
  title: string;
  subtitle: string;
  theme: SlideThemeId;
  slides: SlideItem[];
  updatedAt: number;
}

export interface VisualArtifact {
  id: string;
  type: 'visual';
  title: string;
  prompt: string;
  style: string;
  aspectRatio: '1:1' | '16:9' | '4:3';
  svgMarkup: string;
  palette: string[];
  updatedAt: number;
}

export type StudioArtifact = DocumentArtifact | SlideDeckArtifact | VisualArtifact;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  toolMode?: ToolMode;
  attachments?: Attachment[];
  artifact?: StudioArtifact;
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  messages: ChatMessage[];
}

export interface UserSettings {
  theme: 'light' | 'dark';
  reasoningMode: ReasoningMode;
  responseTone: ResponseTone;
  customInstructions: string;
}

export interface PromptTemplate {
  id: string;
  command: string;
  title: string;
  description: string;
  toolMode: ToolMode;
  prompt: string;
}
