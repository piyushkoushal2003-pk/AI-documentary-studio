import type {
  AuthStatus,
  Chapter,
  DocumentaryProject,
  JobState,
  MotionEffect,
  OmniRouteTestResult,
  ProjectSummary,
  RoutingMode,
  SubtitleCue,
  SystemCapabilities,
  VideoResolution,
  VisualScene,
  WikimediaSearchResult,
} from '../../shared/types';

// Session credentials are kept strictly in JavaScript memory (never localStorage/sessionStorage)
let authToken: string | null = null;
let mediaToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthSession(token: string | null, nextMediaToken: string | null): void {
  authToken = token;
  mediaToken = nextMediaToken;
}

export function setMediaToken(nextMediaToken: string | null): void {
  mediaToken = nextMediaToken;
}

export function clearAuthSession(): void {
  authToken = null;
  mediaToken = null;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || undefined);
  if (authToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(url, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/')) {
      clearAuthSession();
      onUnauthorizedHandler?.();
    }
    const msg =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed (${res.status} ${res.statusText})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  // Private Owner Authentication
  getAuthStatus(): Promise<AuthStatus> {
    return requestJson<AuthStatus>('/api/auth/status');
  },

  setupOwnerPassword(password: string): Promise<{
    token: string;
    mediaToken: string;
    expiresAt: string;
    source: 'env' | 'claimed' | 'unclaimed';
  }> {
    return requestJson('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  },

  login(password: string): Promise<{
    token: string;
    mediaToken: string;
    expiresAt: string;
    source: 'env' | 'claimed' | 'unclaimed';
  }> {
    return requestJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return requestJson('/api/auth/logout', { method: 'POST' });
  },

  refreshMediaToken(): Promise<{ mediaToken: string }> {
    return requestJson('/api/auth/media-token', { method: 'POST' });
  },

  // System & OmniRoute
  getCapabilities(): Promise<SystemCapabilities> {
    return requestJson<SystemCapabilities>('/api/system/capabilities');
  },

  testOmniRoute(): Promise<OmniRouteTestResult> {
    return requestJson<OmniRouteTestResult>('/api/system/test-omniroute', {
      method: 'POST',
    });
  },

  // Projects
  listProjects(): Promise<{ projects: ProjectSummary[] }> {
    return requestJson<{ projects: ProjectSummary[] }>('/api/projects');
  },

  createProject(payload: {
    topic: string;
    title?: string;
    language: string;
    durationMinutes: number;
    narratorVoice: string;
    resolution: VideoResolution;
    style: string;
    ttsModel?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
    routingMode?: RoutingMode;
    autoStart?: boolean;
  }): Promise<{ project: DocumentaryProject; job: JobState | null }> {
    return requestJson('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  getProject(id: string): Promise<{ project: DocumentaryProject; jobs: JobState[] }> {
    return requestJson(`/api/projects/${encodeURIComponent(id)}`);
  },

  updateProject(
    id: string,
    patch: Partial<{
      title: string;
      narratorVoice: string;
      ttsModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
      routingMode: RoutingMode;
      resolution: VideoResolution;
      style: string;
      backgroundMusic: Partial<DocumentaryProject['backgroundMusic']>;
    }>
  ): Promise<{ project: DocumentaryProject }> {
    return requestJson(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },

  deleteProject(id: string): Promise<{ deleted: boolean }> {
    return requestJson(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // One-click Resumable Stages 1 -> 7 Pipeline
  startFullEndToEndPipeline(
    projectId: string,
    resolution?: VideoResolution
  ): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/run-full-pipeline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution }),
    });
  },

  // Stage 1
  startResearch(projectId: string): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/research`, {
      method: 'POST',
    });
  },

  // Stage 2
  startOutline(projectId: string): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/outline`, {
      method: 'POST',
    });
  },

  startScriptsAll(projectId: string, onlyIncomplete = true): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/scripts/generate-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onlyIncomplete }),
    });
  },

  startChapterScript(projectId: string, chapterIndex: number): Promise<{ job: JobState }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/script`,
      { method: 'POST' }
    );
  },

  saveChapterScript(
    projectId: string,
    chapterIndex: number,
    payload: { script?: string; title?: string; summary?: string }
  ): Promise<{ chapter: Chapter; project: DocumentaryProject }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/script`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  // Stage 3
  startVoiceAll(projectId: string, onlyIncomplete = true): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/voice/generate-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onlyIncomplete }),
    });
  },

  startChapterVoice(projectId: string, chapterIndex: number): Promise<{ job: JobState }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/voice`,
      { method: 'POST' }
    );
  },

  // Stage 4
  searchWikimedia(query: string): Promise<{ results: WikimediaSearchResult[] }> {
    return requestJson(`/api/wikimedia/search?q=${encodeURIComponent(query)}`);
  },

  startVisualsAll(projectId: string, onlyIncomplete = true): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/visuals/generate-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onlyIncomplete }),
    });
  },

  startChapterVisuals(projectId: string, chapterIndex: number): Promise<{ job: JobState }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/visuals`,
      { method: 'POST' }
    );
  },

  updateVisualScene(
    projectId: string,
    chapterIndex: number,
    sceneId: string,
    payload: {
      caption?: string;
      narrationExcerpt?: string;
      motionEffect?: MotionEffect;
      type?: 'title_card' | 'map_card';
      wikimediaSelection?: WikimediaSearchResult;
    }
  ): Promise<{ scene: VisualScene; chapter: Chapter }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/visuals/${encodeURIComponent(sceneId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  addVisualScene(
    projectId: string,
    chapterIndex: number,
    payload: { type?: 'title_card' | 'map_card'; caption?: string }
  ): Promise<{ scene: VisualScene; chapter: Chapter }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/visuals/add`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  deleteVisualScene(
    projectId: string,
    chapterIndex: number,
    sceneId: string
  ): Promise<{ chapter: Chapter }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/visuals/${encodeURIComponent(sceneId)}`,
      { method: 'DELETE' }
    );
  },

  async uploadSceneImage(
    projectId: string,
    chapterIndex: number,
    sceneId: string,
    file: File
  ): Promise<{ scene: VisualScene; chapter: Chapter }> {
    const form = new FormData();
    form.append('file', file);
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/visuals/${encodeURIComponent(sceneId)}/upload`,
      { method: 'POST', body: form }
    );
  },

  // Stage 5
  startSubtitlesAll(projectId: string): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/subtitles/generate-all`, {
      method: 'POST',
    });
  },

  startChapterSubtitles(projectId: string, chapterIndex: number): Promise<{ job: JobState }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/subtitles`,
      { method: 'POST' }
    );
  },

  saveChapterSubtitles(
    projectId: string,
    chapterIndex: number,
    subtitles: SubtitleCue[]
  ): Promise<{ chapter: Chapter }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/subtitles`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subtitles }),
      }
    );
  },

  // Stage 6
  async uploadBackgroundMusic(
    projectId: string,
    file: File,
    rightsConfirmed: boolean
  ): Promise<{ project: DocumentaryProject }> {
    const form = new FormData();
    form.append('file', file);
    form.append('rightsConfirmed', String(rightsConfirmed));
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/music`, {
      method: 'POST',
      body: form,
    });
  },

  deleteBackgroundMusic(projectId: string): Promise<{ project: DocumentaryProject }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/music`, {
      method: 'DELETE',
    });
  },

  // Stage 7
  startRenderChapter(
    projectId: string,
    chapterIndex: number,
    resolution?: VideoResolution
  ): Promise<{ job: JobState }> {
    return requestJson(
      `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution }),
      }
    );
  },

  startRenderAll(
    projectId: string,
    resolution?: VideoResolution,
    onlyIncomplete = true
  ): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/render-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution, onlyIncomplete }),
    });
  },

  startMerge(projectId: string, chapterIndices?: number[]): Promise<{ job: JobState }> {
    return requestJson(`/api/projects/${encodeURIComponent(projectId)}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chapterIndices }),
    });
  },

  // Jobs
  getJob(jobId: string): Promise<{ job: JobState }> {
    return requestJson(`/api/jobs/${encodeURIComponent(jobId)}`);
  },

  cancelJob(jobId: string): Promise<{ cancelled: boolean }> {
    return requestJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  },
};

export function mediaUrl(
  projectId: string,
  category: 'audio' | 'visuals' | 'subtitles' | 'renders' | 'music',
  filename: string,
  download = false,
  version?: string
): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/media/${category}/${encodeURIComponent(filename)}`;
  const params = new URLSearchParams();
  if (download) params.set('download', '1');
  if (version) params.set('v', version);
  if (mediaToken) params.set('mt', mediaToken);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function mp3DownloadUrl(projectId: string, chapterIndex: number): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/chapters/${chapterIndex}/audio.mp3`;
  if (!mediaToken) return base;
  return `${base}?mt=${encodeURIComponent(mediaToken)}`;
}

export function signedAssetUrl(url: string): string {
  if (!url || !mediaToken || !url.startsWith('/api/')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}mt=${encodeURIComponent(mediaToken)}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '00:00';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
