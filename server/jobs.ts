import crypto from 'node:crypto';
import type {
  Chapter,
  DocumentaryProject,
  JobState,
  JobType,
  VideoResolution,
  VisualScene,
} from '../shared/types.ts';
import {
  countWords,
  loadProject,
  saveProject,
} from './storage.ts';
import {
  formatGeminiError,
  generateChapterOutline,
  generateChapterScript,
  generateDocumentaryResearch,
  planChapterStoryboard,
  splitScriptForTts,
  synthesizeSpeechChunk,
} from './gemini.ts';
import {
  downloadWikimediaImage,
  searchWikimediaCommons,
} from './wikimedia.ts';
import {
  buildSubtitleCuesFromScript,
  writeChapterSrt,
} from './subtitles.ts';
import {
  concatWavSegments,
  mergeChapterVideos,
  renderChapterVideo,
} from './ffmpeg.ts';

interface RunningJob {
  state: JobState;
  controller: AbortController;
}

const jobs = new Map<string, RunningJob>();

export function getJob(jobId: string): JobState | null {
  return jobs.get(jobId)?.state || null;
}

export function getProjectJobs(projectId: string): JobState[] {
  return Array.from(jobs.values())
    .filter((j) => j.state.projectId === projectId)
    .map((j) => j.state)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function cancelJob(jobId: string): boolean {
  const entry = jobs.get(jobId);
  if (!entry || entry.state.status !== 'running') return false;
  entry.controller.abort();
  entry.state.status = 'cancelled';
  entry.state.currentStep = 'Cancelled by user';
  entry.state.updatedAt = new Date().toISOString();
  addLog(entry.state, 'Job cancellation requested by user.', 'warn');
  return true;
}

function addLog(job: JobState, message: string, level: 'info' | 'warn' | 'error' = 'info'): void {
  job.logs.push({
    time: new Date().toISOString(),
    message,
    level,
  });
  if (job.logs.length > 80) {
    job.logs.shift();
  }
  job.updatedAt = new Date().toISOString();
}

function createJob(projectId: string, type: JobType, totalItems: number, initialStep: string): RunningJob {
  const existingRunning = Array.from(jobs.values()).find(
    (j) => j.state.projectId === projectId && j.state.status === 'running'
  );
  if (existingRunning) {
    throw new Error(
      `Another job ("${existingRunning.state.currentStep}") is currently running for this project. Wait for it to finish or cancel it first.`
    );
  }
  const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date().toISOString();
  const state: JobState = {
    id,
    projectId,
    type,
    status: 'running',
    currentStep: initialStep,
    completedItems: 0,
    totalItems: Math.max(1, totalItems),
    progress: 0,
    startedAt: now,
    updatedAt: now,
    logs: [{ time: now, message: initialStep, level: 'info' }],
  };
  const running: RunningJob = { state, controller: new AbortController() };
  jobs.set(id, running);

  const project = loadProject(projectId);
  if (project) {
    project.activeJobId = id;
    saveProject(project);
  }
  return running;
}

function finalizeJob(
  running: RunningJob,
  status: 'completed' | 'failed' | 'cancelled',
  error?: string
): void {
  running.state.status = status;
  if (status === 'completed') {
    running.state.progress = 100;
    running.state.currentStep = 'Completed';
  } else if (status === 'failed') {
    running.state.error = error;
    running.state.currentStep = 'Failed';
    addLog(running.state, error || 'Job failed', 'error');
  }
  running.state.updatedAt = new Date().toISOString();

  const project = loadProject(running.state.projectId);
  if (project && project.activeJobId === running.state.id) {
    project.activeJobId = undefined;
    saveProject(project);
  }
}

function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error('Job cancelled by user.');
  }
}

async function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  assertNotAborted(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Job cancelled by user.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function executeResearch(project: DocumentaryProject, job: JobState): Promise<DocumentaryProject> {
  project.researchStatus = 'generating';
  project.researchError = undefined;
  saveProject(project);

  job.currentStep = 'Researching historical facts & grounding sources via Gemini';
  addLog(job, `Starting historical research for "${project.topic}"`);

  try {
    const research = await generateDocumentaryResearch(project);
    const fresh = loadProject(project.id) || project;
    fresh.research = research;
    fresh.researchStatus = 'completed';
    fresh.researchError = undefined;
    saveProject(fresh);

    addLog(
      job,
      `Research complete: ${research.facts.length} facts, ${research.timeline.length} timeline events, ${research.disputedClaims.length} disputed claims, ${research.sources.length} grounded URLs.`
    );
    return fresh;
  } catch (err) {
    const msg = formatGeminiError(err);
    const fresh = loadProject(project.id) || project;
    fresh.researchStatus = 'failed';
    fresh.researchError = msg;
    saveProject(fresh);
    throw new Error(msg);
  }
}

async function executeOutline(project: DocumentaryProject, job: JobState): Promise<DocumentaryProject> {
  job.currentStep = 'Structuring documentary chapter outline';
  addLog(
    job,
    `Creating chapter outline for ${project.durationMinutes}-minute documentary (mode: ${project.routingMode || 'hybrid'})`
  );

  const { chapters: outline, providerUsed } = await generateChapterOutline(project);
  const fresh = loadProject(project.id) || project;

  // Preserve any existing chapters' completed media if same index, or initialize fresh
  fresh.chapters = outline.map((item) => {
    const existing = fresh.chapters.find((c) => c.index === item.index);
    return {
      index: item.index,
      id: existing?.id || `ch_${item.index}_${crypto.randomBytes(3).toString('hex')}`,
      title: item.title,
      englishTitle: item.englishTitle,
      summary: item.summary,
      targetWords: item.targetWords,
      wordCount: existing?.script ? countWords(existing.script) : 0,
      script: existing?.script || '',
      scriptProvider: existing?.scriptProvider,
      scriptStatus: existing?.scriptStatus === 'completed' ? 'completed' : 'idle',
      audioStatus: existing?.audioStatus === 'completed' ? 'completed' : 'idle',
      audioFile: existing?.audioFile,
      audioDurationSec: existing?.audioDurationSec,
      visualsStatus: existing?.visualsStatus === 'completed' ? 'completed' : 'idle',
      visuals: existing?.visuals || [],
      subtitleStatus: existing?.subtitleStatus === 'completed' ? 'completed' : 'idle',
      subtitleFile: existing?.subtitleFile,
      subtitleTimedToAudio: existing?.subtitleTimedToAudio,
      subtitles: existing?.subtitles || [],
      renderStatus: existing?.renderStatus === 'completed' ? 'completed' : 'idle',
      renderProgress: existing?.renderStatus === 'completed' ? 100 : 0,
      videoFile: existing?.videoFile,
      videoSizeBytes: existing?.videoSizeBytes,
      videoResolution: existing?.videoResolution,
    };
  });

  saveProject(fresh);
  addLog(job, `Outline created with ${fresh.chapters.length} chapters via ${providerUsed}.`);
  return fresh;
}

async function executeChapterScript(
  projectId: string,
  chapterIndex: number,
  job: JobState,
  signal: AbortSignal
): Promise<void> {
  assertNotAborted(signal);
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = project.chapters.find((c) => c.index === chapterIndex);
  if (!chapter) throw new Error(`Chapter ${chapterIndex} not found.`);

  chapter.scriptStatus = 'generating';
  chapter.scriptError = undefined;
  saveProject(project);

  job.currentStep = `Writing Chapter ${chapter.index}/${project.chapters.length}: ${chapter.englishTitle}`;
  addLog(job, `Generating ${project.language} script for Chapter ${chapter.index} (target ~${chapter.targetWords} words)`);

  const prevChapter = project.chapters.find((c) => c.index === chapterIndex - 1);
  const prevEnding = prevChapter?.script ? prevChapter.script.slice(-450) : undefined;

  try {
    const { script: scriptText, providerUsed } = await generateChapterScript(
      project,
      chapter,
      prevEnding
    );
    assertNotAborted(signal);

    const fresh = loadProject(projectId);
    if (!fresh) return;
    const target = fresh.chapters.find((c) => c.index === chapterIndex);
    if (!target) return;

    target.script = scriptText;
    target.wordCount = countWords(scriptText);
    target.scriptProvider = providerUsed;
    target.scriptStatus = 'completed';
    target.scriptError = undefined;
    saveProject(fresh);

    addLog(
      job,
      `Saved Chapter ${chapterIndex} script (${target.wordCount} words) via ${providerUsed}.`
    );
  } catch (err) {
    const msg = formatGeminiError(err);
    const fresh = loadProject(projectId);
    if (fresh) {
      const target = fresh.chapters.find((c) => c.index === chapterIndex);
      if (target) {
        target.scriptStatus = 'failed';
        target.scriptError = msg;
        saveProject(fresh);
      }
    }
    throw new Error(`Chapter ${chapterIndex} script failed: ${msg}`);
  }
}

async function executeChapterVoice(
  projectId: string,
  chapterIndex: number,
  job: JobState,
  signal: AbortSignal
): Promise<void> {
  assertNotAborted(signal);
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = project.chapters.find((c) => c.index === chapterIndex);
  if (!chapter) throw new Error(`Chapter ${chapterIndex} not found.`);
  if (!chapter.script.trim()) {
    throw new Error(`Chapter ${chapterIndex} has no script text. Generate or write the script first.`);
  }

  chapter.audioStatus = 'generating';
  chapter.audioError = undefined;
  saveProject(project);

  const segments = splitScriptForTts(chapter.script, 850);
  addLog(
    job,
    `Synthesizing Chapter ${chapterIndex} voice (${segments.length} segments via ${project.ttsModel}, voice: ${project.narratorVoice})`
  );

  try {
    const wavBuffers: Buffer[] = [];
    for (let s = 0; s < segments.length; s++) {
      assertNotAborted(signal);
      job.currentStep = `Narrating Chapter ${chapterIndex} — segment ${s + 1}/${segments.length}`;
      const buf = await synthesizeSpeechChunk({
        text: segments[s],
        voiceName: project.narratorVoice,
        ttsModel: project.ttsModel,
        language: project.language,
      });
      wavBuffers.push(buf);
      if (s < segments.length - 1) {
        await sleepWithAbort(800, signal);
      }
    }

    assertNotAborted(signal);
    job.currentStep = `Assembling Chapter ${chapterIndex} WAV audio`;
    const { audioFile, durationSec } = await concatWavSegments(projectId, chapterIndex, wavBuffers);

    const fresh = loadProject(projectId);
    if (!fresh) return;
    const target = fresh.chapters.find((c) => c.index === chapterIndex);
    if (!target) return;

    target.audioFile = audioFile;
    target.audioDurationSec = Math.round(durationSec * 10) / 10;
    target.audioModelUsed = project.ttsModel;
    target.audioStatus = 'completed';
    target.audioError = undefined;

    // Automatically re-sync subtitles if they were generated previously
    if (target.script.trim()) {
      const cues = buildSubtitleCuesFromScript(target.script, durationSec);
      const { subtitleFile } = writeChapterSrt(projectId, chapterIndex, cues);
      target.subtitles = cues;
      target.subtitleFile = subtitleFile;
      target.subtitleTimedToAudio = true;
      target.subtitleStatus = 'completed';
      target.subtitleError = undefined;
    }

    saveProject(fresh);
    addLog(
      job,
      `Chapter ${chapterIndex} narration saved (${Math.round(durationSec)}s WAV) and subtitles synced.`
    );
  } catch (err) {
    const msg = formatGeminiError(err);
    const fresh = loadProject(projectId);
    if (fresh) {
      const target = fresh.chapters.find((c) => c.index === chapterIndex);
      if (target) {
        target.audioStatus = 'failed';
        target.audioError = msg;
        saveProject(fresh);
      }
    }
    throw new Error(`Chapter ${chapterIndex} voice failed: ${msg}`);
  }
}

async function executeChapterVisuals(
  projectId: string,
  chapterIndex: number,
  job: JobState,
  signal: AbortSignal
): Promise<void> {
  assertNotAborted(signal);
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = project.chapters.find((c) => c.index === chapterIndex);
  if (!chapter) throw new Error(`Chapter ${chapterIndex} not found.`);

  chapter.visualsStatus = 'generating';
  chapter.visualsError = undefined;
  saveProject(project);

  job.currentStep = `Planning storyboard & searching Wikimedia Commons for Chapter ${chapterIndex}`;
  addLog(job, `Building archival visual storyboard for Chapter ${chapterIndex}`);

  try {
    const planned = await planChapterStoryboard(project, chapter);
    const scenes: VisualScene[] = [];
    const usedUrls = new Set<string>();

    for (let i = 0; i < planned.length; i++) {
      assertNotAborted(signal);
      const item = planned[i];
      const scene: VisualScene = {
        id: `sc_${chapterIndex}_${i + 1}_${crypto.randomBytes(2).toString('hex')}`,
        sceneNumber: i + 1,
        type: item.type,
        caption: item.caption,
        narrationExcerpt: item.narrationExcerpt,
        searchQuery: item.searchQuery,
        isArchival: false,
        motionEffect: item.motionEffect,
      };

      if (item.type === 'wikimedia') {
        job.currentStep = `Chapter ${chapterIndex}: searching Wikimedia Commons ("${item.searchQuery}")`;
        let results = await searchWikimediaCommons(item.searchQuery, 8).catch(() => []);
        if (results.length === 0) {
          // Fallback query using main documentary topic
          results = await searchWikimediaCommons(project.topic, 8).catch(() => []);
        }

        const picked = results.find((r) => !usedUrls.has(r.imageUrl)) || results[0];
        if (picked) {
          usedUrls.add(picked.imageUrl);
          try {
            const downloaded = await downloadWikimediaImage(
              projectId,
              picked.thumbUrl || picked.imageUrl,
              `ch${chapterIndex}_sc${i + 1}`
            );
            scene.localFile = downloaded.localFile;
            scene.imageUrl = `/api/projects/${projectId}/media/visuals/${downloaded.localFile}`;
            scene.sourcePageUrl = picked.sourcePageUrl;
            scene.author = picked.author;
            scene.license = picked.license;
            scene.licenseUrl = picked.licenseUrl;
            scene.isArchival = true;
          } catch {
            // Keep as honest title/context card if download fails — never fake archival image
            scene.type = 'title_card';
            scene.isArchival = false;
          }
        } else {
          scene.type = 'title_card';
          scene.isArchival = false;
        }
      }

      scenes.push(scene);
    }

    const fresh = loadProject(projectId);
    if (!fresh) return;
    const target = fresh.chapters.find((c) => c.index === chapterIndex);
    if (!target) return;

    target.visuals = scenes;
    target.visualsStatus = 'completed';
    target.visualsError = undefined;
    saveProject(fresh);

    const archivalCount = scenes.filter((s) => s.isArchival).length;
    addLog(
      job,
      `Chapter ${chapterIndex} storyboard ready (${scenes.length} scenes, ${archivalCount} Wikimedia archival photos).`
    );
  } catch (err) {
    const msg = formatGeminiError(err);
    const fresh = loadProject(projectId);
    if (fresh) {
      const target = fresh.chapters.find((c) => c.index === chapterIndex);
      if (target) {
        target.visualsStatus = 'failed';
        target.visualsError = msg;
        saveProject(fresh);
      }
    }
    throw new Error(`Chapter ${chapterIndex} storyboard failed: ${msg}`);
  }
}

async function executeChapterSubtitles(
  projectId: string,
  chapterIndex: number,
  job: JobState
): Promise<void> {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = project.chapters.find((c) => c.index === chapterIndex);
  if (!chapter) throw new Error(`Chapter ${chapterIndex} not found.`);
  if (!chapter.script.trim()) {
    throw new Error(`Chapter ${chapterIndex} has no script text to create subtitles from.`);
  }

  const hasAudio = Boolean(chapter.audioDurationSec && chapter.audioDurationSec > 0);
  const durationSec = hasAudio
    ? chapter.audioDurationSec!
    : Math.max(15, Math.round((countWords(chapter.script) / 135) * 60));

  const cues = buildSubtitleCuesFromScript(chapter.script, durationSec);
  const { subtitleFile } = writeChapterSrt(projectId, chapterIndex, cues);

  chapter.subtitles = cues;
  chapter.subtitleFile = subtitleFile;
  chapter.subtitleTimedToAudio = hasAudio;
  chapter.subtitleStatus = 'completed';
  chapter.subtitleError = undefined;
  saveProject(project);

  addLog(
    job,
    `Chapter ${chapterIndex} SRT generated (${cues.length} cues, ${
      hasAudio ? `synced to ${durationSec}s audio` : `estimated ${durationSec}s timing`
    }).`
  );
}

async function executeChapterRender(
  projectId: string,
  chapterIndex: number,
  resolution: VideoResolution,
  job: JobState,
  signal: AbortSignal
): Promise<void> {
  assertNotAborted(signal);
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = project.chapters.find((c) => c.index === chapterIndex);
  if (!chapter) throw new Error(`Chapter ${chapterIndex} not found.`);

  chapter.renderStatus = 'rendering';
  chapter.renderProgress = 1;
  chapter.renderError = undefined;
  saveProject(project);

  addLog(job, `Starting FFmpeg render for Chapter ${chapterIndex} at ${resolution} (H.264/AAC)`);

  try {
    const result = await renderChapterVideo({
      project,
      chapter,
      resolution,
      signal,
      onProgress: (pct, detail) => {
        job.currentStep = `Chapter ${chapterIndex}: ${detail} (${pct}%)`;
        const p = loadProject(projectId);
        if (p) {
          const c = p.chapters.find((x) => x.index === chapterIndex);
          if (c && c.renderProgress !== pct) {
            c.renderProgress = pct;
            saveProject(p);
          }
        }
      },
    });

    const fresh = loadProject(projectId);
    if (!fresh) return;
    const target = fresh.chapters.find((c) => c.index === chapterIndex);
    if (!target) return;

    target.videoFile = result.videoFile;
    target.videoSizeBytes = result.sizeBytes;
    target.videoResolution = result.resolution;
    target.renderProgress = 100;
    target.renderStatus = 'completed';
    target.renderError = undefined;
    saveProject(fresh);

    const mb = (result.sizeBytes / (1024 * 1024)).toFixed(2);
    addLog(job, `Chapter ${chapterIndex} MP4 complete (${mb} MB, ${result.resolution}).`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fresh = loadProject(projectId);
    if (fresh) {
      const target = fresh.chapters.find((c) => c.index === chapterIndex);
      if (target) {
        target.renderStatus = 'failed';
        target.renderError = msg;
        saveProject(fresh);
      }
    }
    throw new Error(`Chapter ${chapterIndex} render failed: ${msg}`);
  }
}

// ================= PUBLIC JOB LAUNCHERS =================

export function startResearchJob(projectId: string): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const running = createJob(projectId, 'research', 1, 'Starting historical research');

  void (async () => {
    try {
      await executeResearch(project, running.state);
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      finalizeJob(running, 'failed', err instanceof Error ? err.message : String(err));
    }
  })();

  return running.state;
}

export function startOutlineJob(projectId: string): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const running = createJob(projectId, 'outline', 1, 'Generating chapter outline');

  void (async () => {
    try {
      await executeOutline(project, running.state);
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      finalizeJob(running, 'failed', err instanceof Error ? err.message : String(err));
    }
  })();

  return running.state;
}

export function startScriptChapterJob(projectId: string, chapterIndex: number): JobState {
  const running = createJob(
    projectId,
    'script_chapter',
    1,
    `Generating Chapter ${chapterIndex} script`
  );

  void (async () => {
    try {
      await executeChapterScript(projectId, chapterIndex, running.state, running.controller.signal);
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startScriptAllJob(projectId: string, onlyIncomplete = true): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const needOutline = project.chapters.length === 0;
  const pendingCount = needOutline
    ? 12
    : project.chapters.filter((c) => !onlyIncomplete || c.scriptStatus !== 'completed').length;

  const running = createJob(
    projectId,
    'script_all',
    Math.max(1, pendingCount),
    needOutline ? 'Creating outline and generating chapter scripts' : 'Resuming chapter script generation'
  );

  void (async () => {
    try {
      let current = loadProject(projectId)!;
      if (current.chapters.length === 0) {
        current = await executeOutline(current, running.state);
      }

      const targets = current.chapters.filter(
        (c) => !onlyIncomplete || c.scriptStatus !== 'completed' || !c.script.trim()
      );
      running.state.totalItems = Math.max(1, targets.length);

      for (let i = 0; i < targets.length; i++) {
        assertNotAborted(running.controller.signal);
        await executeChapterScript(
          projectId,
          targets[i].index,
          running.state,
          running.controller.signal
        );
        running.state.completedItems = i + 1;
        running.state.progress = Math.round(((i + 1) / targets.length) * 100);
        if (i < targets.length - 1) {
          await sleepWithAbort(1500, running.controller.signal);
        }
      }

      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startVoiceChapterJob(projectId: string, chapterIndex: number): JobState {
  const running = createJob(
    projectId,
    'voice_chapter',
    1,
    `Generating Chapter ${chapterIndex} narration`
  );

  void (async () => {
    try {
      await executeChapterVoice(projectId, chapterIndex, running.state, running.controller.signal);
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startVoiceAllJob(projectId: string, onlyIncomplete = true): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const targets = project.chapters.filter(
    (c) =>
      c.script.trim().length > 0 &&
      (!onlyIncomplete || c.audioStatus !== 'completed' || !c.audioFile)
  );
  if (targets.length === 0) {
    throw new Error('No scripted chapters require voice generation.');
  }

  const running = createJob(
    projectId,
    'voice_all',
    targets.length,
    `Generating narration for ${targets.length} chapter(s)`
  );

  void (async () => {
    try {
      for (let i = 0; i < targets.length; i++) {
        assertNotAborted(running.controller.signal);
        await executeChapterVoice(
          projectId,
          targets[i].index,
          running.state,
          running.controller.signal
        );
        running.state.completedItems = i + 1;
        running.state.progress = Math.round(((i + 1) / targets.length) * 100);
        if (i < targets.length - 1) {
          await sleepWithAbort(1500, running.controller.signal);
        }
      }
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startVisualsChapterJob(projectId: string, chapterIndex: number): JobState {
  const running = createJob(
    projectId,
    'visuals_chapter',
    1,
    `Building Chapter ${chapterIndex} storyboard`
  );

  void (async () => {
    try {
      await executeChapterVisuals(
        projectId,
        chapterIndex,
        running.state,
        running.controller.signal
      );
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startVisualsAllJob(projectId: string, onlyIncomplete = true): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const targets = project.chapters.filter(
    (c) =>
      c.script.trim().length > 0 &&
      (!onlyIncomplete || c.visualsStatus !== 'completed' || c.visuals.length === 0)
  );
  if (targets.length === 0) {
    throw new Error('No scripted chapters require visual storyboards.');
  }

  const running = createJob(
    projectId,
    'visuals_all',
    targets.length,
    `Building storyboards for ${targets.length} chapter(s)`
  );

  void (async () => {
    try {
      for (let i = 0; i < targets.length; i++) {
        assertNotAborted(running.controller.signal);
        await executeChapterVisuals(
          projectId,
          targets[i].index,
          running.state,
          running.controller.signal
        );
        running.state.completedItems = i + 1;
        running.state.progress = Math.round(((i + 1) / targets.length) * 100);
        if (i < targets.length - 1) {
          await sleepWithAbort(1200, running.controller.signal);
        }
      }
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startSubtitlesJob(projectId: string, chapterIndex?: number): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const targets =
    chapterIndex !== undefined
      ? project.chapters.filter((c) => c.index === chapterIndex)
      : project.chapters.filter((c) => c.script.trim().length > 0);

  if (targets.length === 0) {
    throw new Error('No scripted chapters available for subtitle generation.');
  }

  const running = createJob(
    projectId,
    chapterIndex !== undefined ? 'subtitles_chapter' : 'subtitles_all',
    targets.length,
    `Generating SRT subtitles for ${targets.length} chapter(s)`
  );

  void (async () => {
    try {
      for (let i = 0; i < targets.length; i++) {
        await executeChapterSubtitles(projectId, targets[i].index, running.state);
        running.state.completedItems = i + 1;
        running.state.progress = Math.round(((i + 1) / targets.length) * 100);
      }
      finalizeJob(running, 'completed');
    } catch (err) {
      finalizeJob(running, 'failed', err instanceof Error ? err.message : String(err));
    }
  })();

  return running.state;
}

export function startRenderChapterJob(
  projectId: string,
  chapterIndex: number,
  resolution?: VideoResolution
): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const targetRes = resolution || project.resolution || '720p';

  const running = createJob(
    projectId,
    'render_chapter',
    1,
    `Rendering Chapter ${chapterIndex} MP4 (${targetRes})`
  );

  void (async () => {
    try {
      await executeChapterRender(
        projectId,
        chapterIndex,
        targetRes,
        running.state,
        running.controller.signal
      );
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startRenderAllJob(
  projectId: string,
  resolution?: VideoResolution,
  onlyIncomplete = true
): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const targetRes = resolution || project.resolution || '720p';

  const targets = project.chapters.filter(
    (c) =>
      c.audioStatus === 'completed' &&
      Boolean(c.audioFile) &&
      (!onlyIncomplete || c.renderStatus !== 'completed' || !c.videoFile)
  );
  if (targets.length === 0) {
    throw new Error(
      'No chapters with completed voice narration are waiting to render. Generate Voice narration first.'
    );
  }

  const running = createJob(
    projectId,
    'render_all',
    targets.length,
    `Rendering ${targets.length} chapter MP4 video(s) at ${targetRes}`
  );

  void (async () => {
    try {
      for (let i = 0; i < targets.length; i++) {
        assertNotAborted(running.controller.signal);
        await executeChapterRender(
          projectId,
          targets[i].index,
          targetRes,
          running.state,
          running.controller.signal
        );
        running.state.completedItems = i + 1;
        running.state.progress = Math.round(((i + 1) / targets.length) * 100);
      }
      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

export function startMergeJob(projectId: string, chapterIndices?: number[]): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');

  const indices =
    chapterIndices && chapterIndices.length > 0
      ? chapterIndices
      : project.chapters
          .filter((c) => c.renderStatus === 'completed' && Boolean(c.videoFile))
          .map((c) => c.index);

  if (indices.length === 0) {
    throw new Error('Render at least one chapter MP4 before merging.');
  }

  project.finalRender = {
    ...project.finalRender,
    status: 'rendering',
    progress: 1,
    error: undefined,
  };
  saveProject(project);

  const running = createJob(
    projectId,
    'merge_video',
    1,
    `Merging ${indices.length} chapter video(s) into master MP4`
  );

  void (async () => {
    try {
      const result = await mergeChapterVideos({
        project,
        chapterIndices: indices,
        signal: running.controller.signal,
        onProgress: (pct, detail) => {
          running.state.progress = pct;
          running.state.currentStep = detail;
          const p = loadProject(projectId);
          if (p) {
            p.finalRender.progress = pct;
            saveProject(p);
          }
        },
      });

      const fresh = loadProject(projectId);
      if (fresh) {
        fresh.finalRender = {
          status: 'completed',
          progress: 100,
          videoFile: result.videoFile,
          videoSizeBytes: result.sizeBytes,
          mergedChapters: result.mergedChapters,
          renderedAt: new Date().toISOString(),
        };
        saveProject(fresh);
      }
      running.state.completedItems = 1;
      finalizeJob(running, 'completed');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const fresh = loadProject(projectId);
      if (fresh) {
        fresh.finalRender.status = 'failed';
        fresh.finalRender.error = msg;
        saveProject(fresh);
      }
      finalizeJob(running, running.controller.signal.aborted ? 'cancelled' : 'failed', msg);
    }
  })();

  return running.state;
}

/**
 * Starts Research -> Outline -> Chapter-by-Chapter Script Generation sequentially so the user
 * immediately sees real progress from "Generate Documentary".
 */
export function startFullResearchAndScriptJob(projectId: string): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');

  const running = createJob(
    projectId,
    'full_pipeline',
    13,
    'Stage 1: Researching historical sources via Gemini'
  );

  void (async () => {
    try {
      let current = loadProject(projectId)!;
      if (current.researchStatus !== 'completed' || !current.research) {
        current = await executeResearch(current, running.state);
      }
      assertNotAborted(running.controller.signal);
      running.state.completedItems = 1;
      running.state.progress = 10;

      if (current.chapters.length === 0) {
        current = await executeOutline(current, running.state);
      }
      assertNotAborted(running.controller.signal);

      const pendingChapters = current.chapters.filter(
        (c) => c.scriptStatus !== 'completed' || !c.script.trim()
      );
      running.state.totalItems = pendingChapters.length + 2;
      running.state.completedItems = 2;
      running.state.progress = 15;

      for (let i = 0; i < pendingChapters.length; i++) {
        assertNotAborted(running.controller.signal);
        await executeChapterScript(
          projectId,
          pendingChapters[i].index,
          running.state,
          running.controller.signal
        );
        running.state.completedItems = 2 + i + 1;
        running.state.progress = Math.round(
          15 + ((i + 1) / Math.max(1, pendingChapters.length)) * 85
        );
        if (i < pendingChapters.length - 1) {
          await sleepWithAbort(1500, running.controller.signal);
        }
      }

      finalizeJob(running, 'completed');
    } catch (err) {
      const aborted = running.controller.signal.aborted;
      finalizeJob(
        running,
        aborted ? 'cancelled' : 'failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  })();

  return running.state;
}

/**
 * ONE-CLICK RESUMABLE 50-MINUTE PIPELINE (STAGES 1 -> 7)
 * Runs/resumes Research -> Outline -> Chapter Scripts -> Visual Storyboards ->
 * Voice Narration -> Synced Subtitles -> Chapter MP4 Renders -> Master MP4 Merge.
 * Skips any already-completed stage/chapter so long 50-minute projects survive quota pauses effortlessly.
 */
export function startCompleteEndToEndJob(projectId: string, resolution?: VideoResolution): JobState {
  const project = loadProject(projectId);
  if (!project) throw new Error('Project not found.');
  const targetRes = resolution || project.resolution || '720p';

  const running = createJob(
    projectId,
    'full_end_to_end',
    100,
    'Resuming complete Stages 1–7 documentary pipeline'
  );

  void (async () => {
    const signal = running.controller.signal;
    const job = running.state;
    try {
      let current = loadProject(projectId)!;

      // Stage 1: Research (0 -> 8%)
      if (current.researchStatus !== 'completed' || !current.research) {
        current = await executeResearch(current, job);
      } else {
        addLog(job, 'Stage 1 Research already complete — skipping.');
      }
      assertNotAborted(signal);
      job.progress = 8;

      // Stage 2A: Outline (8 -> 12%)
      if (current.chapters.length === 0) {
        current = await executeOutline(current, job);
      } else {
        addLog(job, `Outline already present (${current.chapters.length} chapters) — skipping.`);
      }
      assertNotAborted(signal);
      job.progress = 12;

      const totalCh = Math.max(1, current.chapters.length);
      job.totalItems = totalCh * 4 + 3;
      let doneSteps = 2;

      // Stage 2B: Chapter Scripts (12 -> 32%)
      const pendingScripts = current.chapters.filter(
        (c) => c.scriptStatus !== 'completed' || !c.script.trim()
      );
      for (let i = 0; i < pendingScripts.length; i++) {
        assertNotAborted(signal);
        await executeChapterScript(projectId, pendingScripts[i].index, job, signal);
        doneSteps++;
        job.completedItems = doneSteps;
        job.progress = Math.round(12 + ((i + 1) / Math.max(1, pendingScripts.length)) * 20);
        if (i < pendingScripts.length - 1) {
          await sleepWithAbort(1500, signal);
        }
      }
      job.progress = 32;

      // Stage 4: Storyboards & Wikimedia Archival Search (32 -> 50%)
      current = loadProject(projectId)!;
      const pendingVisuals = current.chapters.filter(
        (c) => c.script.trim().length > 0 && (c.visualsStatus !== 'completed' || c.visuals.length === 0)
      );
      for (let i = 0; i < pendingVisuals.length; i++) {
        assertNotAborted(signal);
        await executeChapterVisuals(projectId, pendingVisuals[i].index, job, signal);
        doneSteps++;
        job.completedItems = doneSteps;
        job.progress = Math.round(32 + ((i + 1) / Math.max(1, pendingVisuals.length)) * 18);
        if (i < pendingVisuals.length - 1) {
          await sleepWithAbort(1200, signal);
        }
      }
      job.progress = 50;

      // Stage 3 + Stage 5: Gemini TTS Voice Narration & Auto-Synced SRT Subtitles (50 -> 74%)
      current = loadProject(projectId)!;
      const pendingVoice = current.chapters.filter(
        (c) => c.script.trim().length > 0 && (c.audioStatus !== 'completed' || !c.audioFile)
      );
      for (let i = 0; i < pendingVoice.length; i++) {
        assertNotAborted(signal);
        await executeChapterVoice(projectId, pendingVoice[i].index, job, signal);
        doneSteps++;
        job.completedItems = doneSteps;
        job.progress = Math.round(50 + ((i + 1) / Math.max(1, pendingVoice.length)) * 24);
        if (i < pendingVoice.length - 1) {
          await sleepWithAbort(1500, signal);
        }
      }
      // Ensure every chapter has SRT subtitles synced
      current = loadProject(projectId)!;
      for (const ch of current.chapters) {
        if (ch.script.trim() && (ch.subtitleStatus !== 'completed' || ch.subtitles.length === 0)) {
          await executeChapterSubtitles(projectId, ch.index, job);
        }
      }
      job.progress = 74;

      // Stage 7A: Chapter-by-Chapter FFmpeg MP4 Rendering (74 -> 94%)
      current = loadProject(projectId)!;
      const pendingRenders = current.chapters.filter(
        (c) =>
          c.audioStatus === 'completed' &&
          Boolean(c.audioFile) &&
          (c.renderStatus !== 'completed' || !c.videoFile)
      );
      for (let i = 0; i < pendingRenders.length; i++) {
        assertNotAborted(signal);
        await executeChapterRender(projectId, pendingRenders[i].index, targetRes, job, signal);
        doneSteps++;
        job.completedItems = doneSteps;
        job.progress = Math.round(74 + ((i + 1) / Math.max(1, pendingRenders.length)) * 20);
      }
      job.progress = 94;

      // Stage 7B: Master Documentary MP4 Merge (94 -> 100%)
      current = loadProject(projectId)!;
      const renderedIndices = current.chapters
        .filter((c) => c.renderStatus === 'completed' && Boolean(c.videoFile))
        .map((c) => c.index);

      if (renderedIndices.length > 0) {
        current.finalRender = {
          ...current.finalRender,
          status: 'rendering',
          progress: 5,
          error: undefined,
        };
        saveProject(current);
        addLog(job, `Merging ${renderedIndices.length} chapter MP4 files into master documentary...`);

        const merged = await mergeChapterVideos({
          project: current,
          chapterIndices: renderedIndices,
          signal,
          onProgress: (pct, detail) => {
            job.currentStep = `Master Merge: ${detail} (${pct}%)`;
            job.progress = Math.min(99, 94 + Math.round((pct / 100) * 5));
            const p = loadProject(projectId);
            if (p) {
              p.finalRender.progress = pct;
              saveProject(p);
            }
          },
        });

        const fresh = loadProject(projectId);
        if (fresh) {
          fresh.finalRender = {
            status: 'completed',
            progress: 100,
            videoFile: merged.videoFile,
            videoSizeBytes: merged.sizeBytes,
            mergedChapters: merged.mergedChapters,
            renderedAt: new Date().toISOString(),
          };
          saveProject(fresh);
        }
        addLog(
          job,
          `Complete documentary ready (${(merged.sizeBytes / (1024 * 1024)).toFixed(2)} MB across ${merged.mergedChapters.length} chapters).`
        );
      }

      finalizeJob(running, 'completed');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const fresh = loadProject(projectId);
      if (fresh && fresh.finalRender.status === 'rendering') {
        fresh.finalRender.status = 'failed';
        fresh.finalRender.error = msg;
        saveProject(fresh);
      }
      finalizeJob(running, signal.aborted ? 'cancelled' : 'failed', msg);
    }
  })();

  return running.state;
}
