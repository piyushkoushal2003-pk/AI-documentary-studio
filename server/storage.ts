import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  DocumentaryProject,
  ProjectSummary,
  RoutingMode,
  VideoResolution,
} from '../shared/types.ts';

const DATA_ROOT = path.resolve(process.cwd(), 'data', 'projects');

export function ensureDataRoot(): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
}

export function isValidId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,64}$/.test(id);
}

export function isValidFilename(filename: string): boolean {
  return /^[a-zA-Z0-9._-]{1,128}$/.test(filename) && !filename.includes('..');
}

export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const normalizedBase = path.resolve(baseDir);
  const target = path.resolve(normalizedBase, ...segments);
  if (target !== normalizedBase && !target.startsWith(normalizedBase + path.sep)) {
    throw new Error('Invalid file path outside allowed directory.');
  }
  return target;
}

export function getProjectDir(projectId: string): string {
  if (!isValidId(projectId)) {
    throw new Error('Invalid project identifier.');
  }
  ensureDataRoot();
  return resolveSafePath(DATA_ROOT, projectId);
}

export function getProjectSubdir(
  projectId: string,
  subdir: 'audio' | 'visuals' | 'subtitles' | 'renders' | 'music' | 'tmp'
): string {
  const dir = resolveSafePath(getProjectDir(projectId), subdir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getProjectMediaFile(
  projectId: string,
  category: 'audio' | 'visuals' | 'subtitles' | 'renders' | 'music',
  filename: string
): string {
  if (!isValidFilename(filename)) {
    throw new Error('Invalid filename.');
  }
  const dir = getProjectSubdir(projectId, category);
  return resolveSafePath(dir, filename);
}

export function createProjectRecord(input: {
  topic: string;
  title?: string;
  language: string;
  durationMinutes: number;
  narratorVoice: string;
  resolution: VideoResolution;
  style: string;
  ttsModel?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  routingMode?: RoutingMode;
}): DocumentaryProject {
  ensureDataRoot();
  const id = `doc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date().toISOString();
  const cleanTopic = input.topic.trim();
  const routingMode: RoutingMode =
    input.routingMode === 'omniroute_only' || input.routingMode === 'gemini_only'
      ? input.routingMode
      : 'hybrid';
  const project: DocumentaryProject = {
    id,
    title: (input.title?.trim() || cleanTopic).slice(0, 140),
    topic: cleanTopic.slice(0, 300),
    language: input.language,
    durationMinutes: Math.max(2, Math.min(90, Math.round(input.durationMinutes || 50))),
    narratorVoice: input.narratorVoice || 'Charon',
    ttsModel: input.ttsModel || 'gemini-3.8-flash-lite-tts',
    routingMode,
    resolution: input.resolution === '1080p' ? '1080p' : '720p',
    style: input.style || 'Cinematic historical documentary',
    createdAt: now,
    updatedAt: now,
    researchStatus: 'idle',
    research: null,
    chapters: [],
    backgroundMusic: {
      enabled: false,
      volume: 0.14,
      rightsConfirmed: false,
    },
    finalRender: {
      status: 'idle',
      progress: 0,
      mergedChapters: [],
    },
  };

  const dir = getProjectDir(id);
  fs.mkdirSync(dir, { recursive: true });
  for (const sub of ['audio', 'visuals', 'subtitles', 'renders', 'music', 'tmp'] as const) {
    fs.mkdirSync(resolveSafePath(dir, sub), { recursive: true });
  }
  saveProject(project);
  return project;
}

export function saveProject(project: DocumentaryProject): void {
  const dir = getProjectDir(project.id);
  fs.mkdirSync(dir, { recursive: true });
  project.updatedAt = new Date().toISOString();
  const jsonPath = resolveSafePath(dir, 'project.json');
  const tmpPath = resolveSafePath(dir, `project.${crypto.randomBytes(4).toString('hex')}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(project, null, 2), 'utf-8');
  fs.renameSync(tmpPath, jsonPath);
}

export function loadProject(projectId: string): DocumentaryProject | null {
  try {
    const dir = getProjectDir(projectId);
    const jsonPath = resolveSafePath(dir, 'project.json');
    if (!fs.existsSync(jsonPath)) return null;
    const raw = fs.readFileSync(jsonPath, 'utf-8');
    const parsed = JSON.parse(raw) as DocumentaryProject;
    if (
      parsed.routingMode !== 'hybrid' &&
      parsed.routingMode !== 'omniroute_only' &&
      parsed.routingMode !== 'gemini_only'
    ) {
      parsed.routingMode = 'hybrid';
    }
    return parsed;
  } catch {
    return null;
  }
}

export function deleteProject(projectId: string): boolean {
  const dir = getProjectDir(projectId);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

export function listProjects(): ProjectSummary[] {
  ensureDataRoot();
  const entries = fs.readdirSync(DATA_ROOT, { withFileTypes: true });
  const summaries: ProjectSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidId(entry.name)) continue;
    const project = loadProject(entry.name);
    if (!project) continue;
    summaries.push(toProjectSummary(project));
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function toProjectSummary(p: DocumentaryProject): ProjectSummary {
  const chapters = p.chapters || [];
  return {
    id: p.id,
    title: p.title,
    topic: p.topic,
    language: p.language,
    durationMinutes: p.durationMinutes,
    resolution: p.resolution,
    style: p.style,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    researchCompleted: p.researchStatus === 'completed' && Boolean(p.research),
    totalChapters: chapters.length,
    scriptsCompleted: chapters.filter((c) => c.scriptStatus === 'completed' && c.script.trim().length > 0).length,
    totalWords: chapters.reduce((sum, c) => sum + (c.wordCount || 0), 0),
    audioCompleted: chapters.filter((c) => c.audioStatus === 'completed' && Boolean(c.audioFile)).length,
    visualsCompleted: chapters.filter((c) => c.visualsStatus === 'completed' && c.visuals.length > 0).length,
    subtitlesCompleted: chapters.filter((c) => c.subtitleStatus === 'completed' && c.subtitles.length > 0).length,
    rendersCompleted: chapters.filter((c) => c.renderStatus === 'completed' && Boolean(c.videoFile)).length,
    finalVideoReady: p.finalRender?.status === 'completed' && Boolean(p.finalRender?.videoFile),
  };
}

/**
 * On server boot, reset any stuck "generating" or "rendering" flags left over
 * from a previous process exit so the user can cleanly resume.
 */
export function recoverInterruptedProjects(): void {
  ensureDataRoot();
  const entries = fs.readdirSync(DATA_ROOT, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidId(entry.name)) continue;
    const project = loadProject(entry.name);
    if (!project) continue;
    let dirty = false;

    if (project.researchStatus === 'generating') {
      project.researchStatus = 'failed';
      project.researchError = 'Interrupted by server restart. Click Retry to resume.';
      dirty = true;
    }
    if (project.finalRender?.status === 'rendering') {
      project.finalRender.status = 'failed';
      project.finalRender.error = 'Interrupted by server restart. Click Merge to retry.';
      dirty = true;
    }
    if (project.activeJobId) {
      project.activeJobId = undefined;
      dirty = true;
    }
    for (const ch of project.chapters || []) {
      if (ch.scriptStatus === 'generating') {
        ch.scriptStatus = 'failed';
        ch.scriptError = 'Interrupted by server restart. Click Resume or Regenerate.';
        dirty = true;
      }
      if (ch.audioStatus === 'generating') {
        ch.audioStatus = 'failed';
        ch.audioError = 'Interrupted by server restart. Click Resume to regenerate audio.';
        dirty = true;
      }
      if (ch.visualsStatus === 'generating') {
        ch.visualsStatus = 'failed';
        ch.visualsError = 'Interrupted by server restart. Click Retry to rebuild storyboard.';
        dirty = true;
      }
      if (ch.subtitleStatus === 'generating') {
        ch.subtitleStatus = 'failed';
        ch.subtitleError = 'Interrupted by server restart. Click Retry.';
        dirty = true;
      }
      if (ch.renderStatus === 'rendering') {
        ch.renderStatus = 'failed';
        ch.renderError = 'Interrupted by server restart. Click Retry Render.';
        dirty = true;
      }
    }

    if (dirty) {
      saveProject(project);
    }
  }
}

export function countWords(text: string): number {
  const cleaned = text
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(' ').filter((w) => w.length > 0).length;
}
