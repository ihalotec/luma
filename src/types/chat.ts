export type ToolMode = 'chat' | 'visual' | 'slides' | 'html' | 'doc';

export type ReasoningMode = 'instant' | 'fast' | 'deep';

export type ResponseTone = 'concise' | 'balanced' | 'detailed';

export type SlideThemeId = 'editorial' | 'executive' | 'minimal' | 'warm';

export type SlideLayout = 'title' | 'bullets' | 'two-column' | 'metrics' | 'quote' | 'closing';

export type SidebarMode = 'expanded' | 'mini' | 'hidden';

export type WorkspaceView = 'chat' | 'skills' | 'settings';

export type ProjectColor = 'teal' | 'amber' | 'slate' | 'rose' | 'indigo';

export interface ProjectFolder {
  id: string;
  name: string;
  color: ProjectColor;
  createdAt: number;
  instructions?: string;
}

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

export interface ArtifactComment {
  id: string;
  /** Percentage coordinate (0-100) for canvas pin annotations */
  x?: number;
  y?: number;
  /** Slide index when annotating a PPT deck */
  slideIndex?: number;
  /** Short reference label such as "Slide 2", "Pin #1", or "Selected text" */
  targetLabel: string;
  /** Optional quoted text snippet */
  excerpt?: string;
  /** User review comment */
  body: string;
  createdAt: number;
  /** True once sent into the chat thread */
  resolved?: boolean;
}

export interface DocumentArtifact {
  id: string;
  type: 'document';
  title: string;
  subtitle: string;
  category: string;
  content: string;
  comments?: ArtifactComment[];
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
  comments?: ArtifactComment[];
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
  comments?: ArtifactComment[];
  updatedAt: number;
}

export interface HtmlArtifact {
  id: string;
  type: 'html';
  title: string;
  subtitle: string;
  html: string;
  comments?: ArtifactComment[];
  updatedAt: number;
}

export type StudioArtifact =
  | DocumentArtifact
  | SlideDeckArtifact
  | VisualArtifact
  | HtmlArtifact;

export interface SearchReference {
  id: string;
  index: number;
  title: string;
  url: string;
  domain: string;
  snippet?: string;
}

export type ActivityStepKind = 'analyze' | 'skills' | 'research' | 'think' | 'tool' | 'write';

export interface ActivityStep {
  id: string;
  kind: ActivityStepKind;
  label: string;
  detail?: string;
  queries?: string[];
  status: 'running' | 'done';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  startedAt?: number;
  toolMode?: ToolMode;
  attachments?: Attachment[];
  artifact?: StudioArtifact;
  thinking?: string;
  thinkingDurationMs?: number;
  searchQueries?: string[];
  references?: SearchReference[];
  activitySteps?: ActivityStep[];
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  titleLockedByUser?: boolean;
  projectId?: string | null;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  messages: ChatMessage[];
}

export type ChatModelId = 'luna' | 'gemini';

export interface UserSettings {
  theme: 'light' | 'dark';
  model: ChatModelId;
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

export type SkillCategory = 'engineering' | 'design' | 'analysis' | 'writing' | 'custom';

export interface WorkspaceSkill {
  id: string;
  name: string;
  slug: string;
  description: string;
  category: SkillCategory;
  instructions: string;
  enabled: boolean;
  builtIn?: boolean;
  updatedAt: number;
}
