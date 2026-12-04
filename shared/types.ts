export type VideoResolution = '720p' | '1080p';

export type RoutingMode = 'hybrid' | 'omniroute_only' | 'gemini_only';

export type StageStatus = 'idle' | 'generating' | 'rendering' | 'completed' | 'failed';

export type MotionEffect = 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'static';

export type VisualSceneType = 'wikimedia' | 'title_card' | 'map_card' | 'uploaded';

export interface ResearchTimelineEvent {
  date: string;
  event: string;
  significance: string;
}

export interface ResearchFact {
  fact: string;
  date?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  confidence: 'Documented' | 'Historical Consensus' | 'Archival Record';
}

export interface DisputedClaim {
  claim: string;
  perspectives: string;
  status: 'Disputed' | 'Unverified' | 'Contested Official Account';
}

export interface ResearchSource {
  title: string;
  url: string;
  domain?: string;
}

export interface ResearchData {
  summary: string;
  timeline: ResearchTimelineEvent[];
  facts: ResearchFact[];
  disputedClaims: DisputedClaim[];
  sources: ResearchSource[];
  groundedWithSearch: boolean;
  generatedAt: string;
}

export interface VisualScene {
  id: string;
  sceneNumber: number;
  type: VisualSceneType;
  caption: string;
  narrationExcerpt: string;
  searchQuery: string;
  imageUrl?: string;
  localFile?: string;
  sourcePageUrl?: string;
  author?: string;
  license?: string;
  licenseUrl?: string;
  isArchival: boolean;
  motionEffect: MotionEffect;
  durationSec?: number;
}

export interface SubtitleCue {
  index: number;
  startTime: string; // HH:MM:SS,mmm
  endTime: string;   // HH:MM:SS,mmm
  text: string;
}

export interface Chapter {
  index: number;
  id: string;
  title: string;
  englishTitle: string;
  summary: string;
  targetWords: number;
  wordCount: number;
  script: string;
  scriptProvider?: string;
  scriptStatus: 'idle' | 'generating' | 'completed' | 'failed';
  scriptError?: string;

  audioStatus: 'idle' | 'generating' | 'completed' | 'failed';
  audioFile?: string;
  audioDurationSec?: number;
  audioModelUsed?: string;
  audioError?: string;

  visualsStatus: 'idle' | 'generating' | 'completed' | 'failed';
  visuals: VisualScene[];
  visualsError?: string;

  subtitleStatus: 'idle' | 'generating' | 'completed' | 'failed';
  subtitleFile?: string;
  subtitleTimedToAudio?: boolean;
  subtitles: SubtitleCue[];
  subtitleError?: string;

  renderStatus: 'idle' | 'rendering' | 'completed' | 'failed';
  renderProgress: number;
  videoFile?: string;
  videoSizeBytes?: number;
  videoResolution?: VideoResolution;
  renderError?: string;
}

export interface BackgroundMusicConfig {
  enabled: boolean;
  fileName?: string;
  originalName?: string;
  volume: number; // 0.05 to 0.5
  durationSec?: number;
  rightsConfirmed: boolean;
}

export interface FinalRenderState {
  status: 'idle' | 'rendering' | 'completed' | 'failed';
  progress: number;
  videoFile?: string;
  videoSizeBytes?: number;
  mergedChapters: number[];
  error?: string;
  renderedAt?: string;
}

export interface DocumentaryProject {
  id: string;
  title: string;
  topic: string;
  language: string;
  durationMinutes: number;
  narratorVoice: string;
  ttsModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  routingMode: RoutingMode;
  resolution: VideoResolution;
  style: string;
  createdAt: string;
  updatedAt: string;
  researchStatus: 'idle' | 'generating' | 'completed' | 'failed';
  researchError?: string;
  research: ResearchData | null;
  chapters: Chapter[];
  backgroundMusic: BackgroundMusicConfig;
  finalRender: FinalRenderState;
  activeJobId?: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  topic: string;
  language: string;
  durationMinutes: number;
  resolution: VideoResolution;
  style: string;
  createdAt: string;
  updatedAt: string;
  researchCompleted: boolean;
  totalChapters: number;
  scriptsCompleted: number;
  totalWords: number;
  audioCompleted: number;
  visualsCompleted: number;
  subtitlesCompleted: number;
  rendersCompleted: number;
  finalVideoReady: boolean;
}

export type JobType =
  | 'research'
  | 'outline'
  | 'script_chapter'
  | 'script_all'
  | 'voice_chapter'
  | 'voice_all'
  | 'visuals_chapter'
  | 'visuals_all'
  | 'subtitles_chapter'
  | 'subtitles_all'
  | 'render_chapter'
  | 'render_all'
  | 'merge_video'
  | 'full_pipeline'
  | 'full_end_to_end';

export interface JobLogEntry {
  time: string;
  message: string;
  level: 'info' | 'warn' | 'error';
}

export interface JobState {
  id: string;
  projectId: string;
  type: JobType;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  currentStep: string;
  completedItems: number;
  totalItems: number;
  progress: number;
  error?: string;
  startedAt: string;
  updatedAt: string;
  logs: JobLogEntry[];
}

export interface WikimediaSearchResult {
  title: string;
  imageUrl: string;
  thumbUrl: string;
  sourcePageUrl: string;
  author: string;
  license: string;
  licenseUrl: string;
  description: string;
  width: number;
  height: number;
  mime: string;
}

export interface AuthStatus {
  source: 'env' | 'claimed' | 'unclaimed';
  authenticated: boolean;
  requiresSetup: boolean;
  mediaToken?: string;
}

export interface OmniRouteTestResult {
  ok: boolean;
  latencyMs: number;
  baseHost: string;
  model: string;
  availableModels: string[];
  error?: string;
}

export interface SystemCapabilities {
  geminiConfigured: boolean;
  omnirouteConfigured: boolean;
  omnirouteBaseHost: string;
  omnirouteModel: string;
  ownerLockSource: 'env' | 'claimed' | 'unclaimed';
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  devanagariFontAvailable: boolean;
  defaultTextModel: string;
  defaultTtsModel: string;
  defaultResolution: VideoResolution;
}

export const NARRATOR_VOICES = [
  {
    id: 'Charon',
    label: 'Deep Male Documentary Narrator',
    persona: 'Charon · Deep resonant baritone, authoritative historical narration',
    stylePrompt:
      'Deep, resonant, calm male historical documentary narrator with authoritative gravitas, clear Devanagari Hindi diction, and natural dramatic pauses.',
  },
  {
    id: 'Fenrir',
    label: 'Dramatic Investigative Narrator (Male)',
    persona: 'Fenrir · Rich low timbre, suspenseful investigative cadence',
    stylePrompt:
      'Intense, low-pitched investigative documentary narrator with measured suspense and crisp articulation.',
  },
  {
    id: 'Puck',
    label: 'Expressive Storyteller (Male)',
    persona: 'Puck · Warm expressive delivery, biographical pacing',
    stylePrompt:
      'Warm, engaging biographical documentary narrator with expressive emotional nuance and clear pronunciation.',
  },
  {
    id: 'Kore',
    label: 'Analytical Archival Narrator (Female)',
    persona: 'Kore · Measured, clear editorial voice for factual analysis',
    stylePrompt:
      'Clear, composed female documentary narrator with measured editorial cadence and lucid articulation.',
  },
  {
    id: 'Zephyr',
    label: 'Reflective Cinema Narrator (Female)',
    persona: 'Zephyr · Gentle poetic narration for historical memoirs',
    stylePrompt:
      'Calm, reflective female historical documentary narrator with gentle cinematic pacing.',
  },
] as const;

export const DOCUMENTARY_STYLES = [
  'Cinematic historical documentary',
  'Investigative archival documentary',
  'Biographical narrative documentary',
  'Geopolitical & historical explainer',
] as const;

export const SUPPORTED_LANGUAGES = [
  'Hindi (Devanagari)',
  'English',
  'Hinglish (Hindi-English)',
] as const;

export function getTargetChapterSpec(durationMinutes: number): {
  chapterCount: number;
  totalTargetWords: number;
  wordsPerChapter: number;
} {
  // ~135 Hindi words/minute documentary narration pace -> 50 min ≈ 6,750 words across 11 chapters; 3 min ≈ 405 words across 3 chapters
  const clamped = Math.max(2, Math.min(90, Math.round(durationMinutes)));
  const totalTargetWords = Math.round(clamped * 135);
  let chapterCount = 11;
  if (clamped <= 6) chapterCount = 3;
  else if (clamped <= 12) chapterCount = 5;
  else if (clamped <= 22) chapterCount = 7;
  else if (clamped <= 35) chapterCount = 9;
  else if (clamped <= 52) chapterCount = 11;
  else chapterCount = 12;

  return {
    chapterCount,
    totalTargetWords,
    wordsPerChapter: Math.round(totalTargetWords / chapterCount),
  };
}
