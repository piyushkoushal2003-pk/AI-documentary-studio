import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type {
  MotionEffect,
  RoutingMode,
  SubtitleCue,
  SystemCapabilities,
  VideoResolution,
  VisualScene,
} from './shared/types.ts';
import {
  claimInitialOwnerPassword,
  createMediaToken,
  extractBearerToken,
  getAuthSource,
  getAuthStatusForRequest,
  requireOwnerAuth,
  requireOwnerOrMediaAuth,
  revokeSession,
  verifyOwnerLogin,
} from './server/auth.ts';
import {
  getOmniRouteConfig,
  testOmniRouteConnection,
} from './server/omniroute.ts';
import {
  countWords,
  createProjectRecord,
  deleteProject,
  getProjectMediaFile,
  getProjectSubdir,
  isValidId,
  listProjects,
  loadProject,
  recoverInterruptedProjects,
  resolveSafePath,
  saveProject,
} from './server/storage.ts';
import {
  DEFAULT_TEXT_MODEL,
  DEFAULT_TTS_MODEL,
  isGeminiConfigured,
} from './server/gemini.ts';
import {
  downloadWikimediaImage,
  searchWikimediaCommons,
} from './server/wikimedia.ts';
import { writeChapterSrt } from './server/subtitles.ts';
import {
  convertWavToMp3,
  getFfmpegCapabilities,
  probeMediaDuration,
} from './server/ffmpeg.ts';
import {
  cancelJob,
  getJob,
  getProjectJobs,
  startCompleteEndToEndJob,
  startFullResearchAndScriptJob,
  startMergeJob,
  startOutlineJob,
  startRenderAllJob,
  startRenderChapterJob,
  startResearchJob,
  startScriptAllJob,
  startScriptChapterJob,
  startSubtitlesJob,
  startVisualsAllJob,
  startVisualsChapterJob,
  startVoiceAllJob,
  startVoiceChapterJob,
} from './server/jobs.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Recover any stale generating/rendering states left over from previous server runs
recoverInterruptedProjects();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Configure safe in-memory multer uploads with explicit MIME and size limits
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, and WebP images are supported.'));
    }
  },
});

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/x-wav',
      'audio/mp4',
      'audio/x-m4a',
      'audio/ogg',
      'audio/aac',
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only MP3, WAV, M4A, AAC, and OGG audio files are supported.'));
    }
  },
});

// ================= PRIVATE OWNER AUTHENTICATION =================

app.get('/api/auth/status', (req, res) => {
  res.json(getAuthStatusForRequest(req));
});

app.post('/api/auth/setup', (req, res) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const session = claimInitialOwnerPassword(password);
    res.status(201).json({
      token: session.token,
      mediaToken: session.mediaToken,
      expiresAt: session.expiresAt,
      source: getAuthSource(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const session = verifyOwnerLogin(password, clientIp);
    res.json({
      token: session.token,
      mediaToken: session.mediaToken,
      expiresAt: session.expiresAt,
      source: getAuthSource(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes('Too many') ? 429 : 401;
    res.status(status).json({ error: msg });
  }
});

app.post('/api/auth/logout', requireOwnerAuth, (req, res) => {
  revokeSession(extractBearerToken(req));
  res.json({ ok: true });
});

app.post('/api/auth/media-token', requireOwnerAuth, (req, res) => {
  const token = extractBearerToken(req)!;
  res.json({ mediaToken: createMediaToken(token) });
});

// Protect all studio /api/* routes by default; media streaming/download endpoints
// explicitly accept either Bearer token or short-lived HMAC media token (?mt=...).
app.use('/api', (req, res, next) => {
  if (
    req.path === '/auth/status' ||
    req.path === '/auth/setup' ||
    req.path === '/auth/login'
  ) {
    next();
    return;
  }
  const isMediaRead =
    (req.method === 'GET' || req.method === 'HEAD') &&
    (/^\/projects\/[^/]+\/media\/[^/]+\/[^/]+$/.test(req.path) ||
      /^\/projects\/[^/]+\/chapters\/[^/]+\/audio\.mp3$/.test(req.path));
  if (isMediaRead) {
    requireOwnerOrMediaAuth(req, res, next);
    return;
  }
  requireOwnerAuth(req, res, next);
});

// ================= SYSTEM CAPABILITIES & OMNIROUTE =================

app.get('/api/system/capabilities', async (_req, res) => {
  const ffmpeg = await getFfmpegCapabilities();
  const omni = getOmniRouteConfig();
  const payload: SystemCapabilities = {
    geminiConfigured: isGeminiConfigured(),
    omnirouteConfigured: omni.configured,
    omnirouteBaseHost: omni.baseHost,
    omnirouteModel: omni.model,
    ownerLockSource: getAuthSource(),
    ffmpegAvailable: ffmpeg.available,
    ffmpegVersion: ffmpeg.version,
    devanagariFontAvailable: ffmpeg.devanagariFontAvailable,
    defaultTextModel: DEFAULT_TEXT_MODEL,
    defaultTtsModel: DEFAULT_TTS_MODEL,
    defaultResolution: '720p',
  };
  res.json(payload);
});

app.post('/api/system/test-omniroute', async (_req, res) => {
  const result = await testOmniRouteConnection();
  res.json(result);
});

// ================= PROJECTS CRUD =================

app.get('/api/projects', (_req, res) => {
  res.json({ projects: listProjects() });
});

app.post('/api/projects', (req, res) => {
  const {
    topic,
    title,
    language,
    durationMinutes,
    narratorVoice,
    resolution,
    style,
    ttsModel,
    routingMode,
    autoStart,
  } = req.body || {};

  if (typeof topic !== 'string' || topic.trim().length < 3) {
    res.status(400).json({ error: 'Please provide a documentary topic (at least 3 characters).' });
    return;
  }

  const parsedRouting: RoutingMode =
    routingMode === 'omniroute_only' || routingMode === 'gemini_only'
      ? routingMode
      : 'hybrid';

  const project = createProjectRecord({
    topic: topic.trim(),
    title: typeof title === 'string' ? title.trim() : undefined,
    language: typeof language === 'string' ? language : 'Hindi (Devanagari)',
    durationMinutes: Number(durationMinutes) || 50,
    narratorVoice: typeof narratorVoice === 'string' ? narratorVoice : 'Charon',
    resolution: resolution === '1080p' ? '1080p' : '720p',
    style: typeof style === 'string' ? style : 'Cinematic historical documentary',
    ttsModel:
      ttsModel === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts',
    routingMode: parsedRouting,
  });

  let job = null;
  if (autoStart) {
    job = startFullResearchAndScriptJob(project.id);
  }

  res.status(201).json({ project: loadProject(project.id) || project, job });
});

app.get('/api/projects/:id', (req, res) => {
  if (!isValidId(req.params.id)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const jobs = getProjectJobs(project.id).slice(0, 10);
  res.json({ project, jobs });
});

app.patch('/api/projects/:id', (req, res) => {
  if (!isValidId(req.params.id)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const body = req.body || {};
  if (typeof body.title === 'string' && body.title.trim()) {
    project.title = body.title.trim().slice(0, 140);
  }
  if (typeof body.narratorVoice === 'string' && body.narratorVoice.trim()) {
    project.narratorVoice = body.narratorVoice.trim();
  }
  if (body.ttsModel === 'gemini-3.8-flash-lite-tts' || body.ttsModel === 'gemini-3.8-flash-tts') {
    project.ttsModel = body.ttsModel;
  }
  if (
    body.routingMode === 'hybrid' ||
    body.routingMode === 'omniroute_only' ||
    body.routingMode === 'gemini_only'
  ) {
    project.routingMode = body.routingMode;
  }
  if (body.resolution === '720p' || body.resolution === '1080p') {
    project.resolution = body.resolution;
  }
  if (typeof body.style === 'string' && body.style.trim()) {
    project.style = body.style.trim();
  }
  if (body.backgroundMusic && typeof body.backgroundMusic === 'object') {
    if (typeof body.backgroundMusic.enabled === 'boolean') {
      project.backgroundMusic.enabled = body.backgroundMusic.enabled;
    }
    if (typeof body.backgroundMusic.volume === 'number') {
      project.backgroundMusic.volume = Math.max(0.03, Math.min(0.45, body.backgroundMusic.volume));
    }
    if (typeof body.backgroundMusic.rightsConfirmed === 'boolean') {
      project.backgroundMusic.rightsConfirmed = body.backgroundMusic.rightsConfirmed;
    }
  }

  saveProject(project);
  res.json({ project });
});

app.delete('/api/projects/:id', (req, res) => {
  if (!isValidId(req.params.id)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  const ok = deleteProject(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ deleted: true });
});

// ================= STAGE 1: RESEARCH =================

app.post('/api/projects/:id/research', (req, res) => {
  try {
    const job = startResearchJob(req.params.id);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ================= STAGE 2: OUTLINE & CHAPTER SCRIPTS =================

app.post('/api/projects/:id/outline', (req, res) => {
  try {
    const job = startOutlineJob(req.params.id);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/scripts/generate-all', (req, res) => {
  try {
    const onlyIncomplete = req.body?.onlyIncomplete !== false;
    const job = startScriptAllJob(req.params.id, onlyIncomplete);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/chapters/:chapterIndex/script', (req, res) => {
  try {
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const job = startScriptChapterJob(req.params.id, idx);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.put('/api/projects/:id/chapters/:chapterIndex/script', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const idx = Number.parseInt(req.params.chapterIndex, 10);
  const chapter = project.chapters.find((c) => c.index === idx);
  if (!chapter) {
    res.status(404).json({ error: 'Chapter not found.' });
    return;
  }

  const { script, title, summary } = req.body || {};
  if (typeof script === 'string') {
    chapter.script = script;
    chapter.wordCount = countWords(script);
    if (script.trim().length > 0) {
      chapter.scriptStatus = 'completed';
      chapter.scriptError = undefined;
    }
  }
  if (typeof title === 'string' && title.trim()) {
    chapter.title = title.trim().slice(0, 180);
  }
  if (typeof summary === 'string') {
    chapter.summary = summary.trim().slice(0, 800);
  }

  saveProject(project);
  res.json({ chapter, project });
});

// ================= STAGE 3: VOICE GENERATION =================

app.post('/api/projects/:id/voice/generate-all', (req, res) => {
  try {
    const onlyIncomplete = req.body?.onlyIncomplete !== false;
    const job = startVoiceAllJob(req.params.id, onlyIncomplete);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/chapters/:chapterIndex/voice', (req, res) => {
  try {
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const job = startVoiceChapterJob(req.params.id, idx);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Download chapter audio as MP3 (transcoded on demand from real WAV via FFmpeg)
app.get('/api/projects/:id/chapters/:chapterIndex/audio.mp3', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const chapter = project.chapters.find((c) => c.index === idx);
    if (!chapter?.audioFile) {
      res.status(404).json({ error: 'Audio not generated for this chapter.' });
      return;
    }
    const wavPath = getProjectMediaFile(project.id, 'audio', chapter.audioFile);
    if (!fs.existsSync(wavPath)) {
      res.status(404).json({ error: 'WAV file missing on server.' });
      return;
    }
    const mp3Name = `ch${String(idx).padStart(2, '0')}.mp3`;
    const mp3Path = getProjectMediaFile(project.id, 'audio', mp3Name);
    const wavStat = fs.statSync(wavPath);
    const needConvert = !fs.existsSync(mp3Path) || fs.statSync(mp3Path).mtimeMs < wavStat.mtimeMs;
    if (needConvert) {
      await convertWavToMp3(wavPath, mp3Path);
    }
    res.download(mp3Path, `${project.id}_chapter_${String(idx).padStart(2, '0')}.mp3`);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ================= STAGE 4: VISUAL STORYBOARD & WIKIMEDIA =================

app.get('/api/wikimedia/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  if (!q.trim()) {
    res.status(400).json({ error: 'Search query "q" is required.' });
    return;
  }
  try {
    const results = await searchWikimediaCommons(q, 12);
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/visuals/generate-all', (req, res) => {
  try {
    const onlyIncomplete = req.body?.onlyIncomplete !== false;
    const job = startVisualsAllJob(req.params.id, onlyIncomplete);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/chapters/:chapterIndex/visuals', (req, res) => {
  try {
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const job = startVisualsChapterJob(req.params.id, idx);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Update scene properties (caption, motion effect, or replace with Wikimedia selection)
app.put('/api/projects/:id/chapters/:chapterIndex/visuals/:sceneId', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const chapter = project.chapters.find((c) => c.index === idx);
    if (!chapter) {
      res.status(404).json({ error: 'Chapter not found.' });
      return;
    }
    const scene = chapter.visuals.find((v) => v.id === req.params.sceneId);
    if (!scene) {
      res.status(404).json({ error: 'Visual scene not found.' });
      return;
    }

    const body = req.body || {};
    if (typeof body.caption === 'string') {
      scene.caption = body.caption.trim().slice(0, 140);
    }
    if (typeof body.narrationExcerpt === 'string') {
      scene.narrationExcerpt = body.narrationExcerpt.trim().slice(0, 260);
    }
    const validMotions: MotionEffect[] = ['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'static'];
    if (validMotions.includes(body.motionEffect)) {
      scene.motionEffect = body.motionEffect;
    }
    if (body.type === 'title_card' || body.type === 'map_card') {
      scene.type = body.type;
      scene.isArchival = false;
    }

    // Replace image from a Wikimedia search result
    if (body.wikimediaSelection && typeof body.wikimediaSelection.imageUrl === 'string') {
      const sel = body.wikimediaSelection;
      const downloaded = await downloadWikimediaImage(
        project.id,
        sel.thumbUrl || sel.imageUrl,
        `ch${idx}_rep`
      );
      scene.type = 'wikimedia';
      scene.localFile = downloaded.localFile;
      scene.imageUrl = `/api/projects/${project.id}/media/visuals/${downloaded.localFile}`;
      const safeHttpsUrl = (val: unknown): string => {
        if (typeof val !== 'string') return '';
        try {
          const u = new URL(val);
          return u.protocol === 'https:' ? u.toString() : '';
        } catch {
          return '';
        }
      };
      scene.sourcePageUrl = safeHttpsUrl(sel.sourcePageUrl);
      scene.author = typeof sel.author === 'string' ? sel.author.slice(0, 120) : 'Wikimedia Contributor';
      scene.license = typeof sel.license === 'string' ? sel.license.slice(0, 80) : 'Wikimedia Commons';
      scene.licenseUrl = safeHttpsUrl(sel.licenseUrl);
      scene.isArchival = true;
    }

    chapter.visualsStatus = 'completed';
    saveProject(project);
    res.json({ scene, chapter });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Add a new scene to a chapter storyboard
app.post('/api/projects/:id/chapters/:chapterIndex/visuals/add', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const idx = Number.parseInt(req.params.chapterIndex, 10);
  const chapter = project.chapters.find((c) => c.index === idx);
  if (!chapter) {
    res.status(404).json({ error: 'Chapter not found.' });
    return;
  }
  const newScene: VisualScene = {
    id: `sc_${idx}_${crypto.randomBytes(3).toString('hex')}`,
    sceneNumber: chapter.visuals.length + 1,
    type: req.body?.type === 'map_card' ? 'map_card' : 'title_card',
    caption: typeof req.body?.caption === 'string' && req.body.caption.trim()
      ? req.body.caption.trim()
      : chapter.title,
    narrationExcerpt: typeof req.body?.narrationExcerpt === 'string' ? req.body.narrationExcerpt : '',
    searchQuery: project.topic,
    isArchival: false,
    motionEffect: 'zoom_in',
  };
  chapter.visuals.push(newScene);
  chapter.visualsStatus = 'completed';
  saveProject(project);
  res.status(201).json({ scene: newScene, chapter });
});

// Delete a scene from a chapter storyboard
app.delete('/api/projects/:id/chapters/:chapterIndex/visuals/:sceneId', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const idx = Number.parseInt(req.params.chapterIndex, 10);
  const chapter = project.chapters.find((c) => c.index === idx);
  if (!chapter) {
    res.status(404).json({ error: 'Chapter not found.' });
    return;
  }
  chapter.visuals = chapter.visuals
    .filter((v) => v.id !== req.params.sceneId)
    .map((v, i) => ({ ...v, sceneNumber: i + 1 }));
  saveProject(project);
  res.json({ chapter });
});

// Upload user-provided visual for a storyboard scene
app.post(
  '/api/projects/:id/chapters/:chapterIndex/visuals/:sceneId/upload',
  imageUpload.single('file'),
  (req, res) => {
    try {
      const project = loadProject(req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const idx = Number.parseInt(req.params.chapterIndex, 10);
      const chapter = project.chapters.find((c) => c.index === idx);
      const scene = chapter?.visuals.find((v) => v.id === req.params.sceneId);
      if (!chapter || !scene) {
        res.status(404).json({ error: 'Chapter or visual scene not found.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Image file is required.' });
        return;
      }

      const ext =
        req.file.mimetype === 'image/png'
          ? '.png'
          : req.file.mimetype === 'image/webp'
            ? '.webp'
            : '.jpg';
      const localFile = `upload_ch${idx}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const visualsDir = getProjectSubdir(project.id, 'visuals');
      const fullPath = resolveSafePath(visualsDir, localFile);
      fs.writeFileSync(fullPath, req.file.buffer);

      scene.type = 'uploaded';
      scene.localFile = localFile;
      scene.imageUrl = `/api/projects/${project.id}/media/visuals/${localFile}`;
      scene.author = 'User Uploaded Asset';
      scene.license = 'User Provided';
      scene.sourcePageUrl = '';
      scene.isArchival = true;
      chapter.visualsStatus = 'completed';

      saveProject(project);
      res.json({ scene, chapter });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  }
);

// ================= STAGE 5: SUBTITLES =================

app.post('/api/projects/:id/subtitles/generate-all', (req, res) => {
  try {
    const job = startSubtitlesJob(req.params.id);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/chapters/:chapterIndex/subtitles', (req, res) => {
  try {
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const job = startSubtitlesJob(req.params.id, idx);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.put('/api/projects/:id/chapters/:chapterIndex/subtitles', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const idx = Number.parseInt(req.params.chapterIndex, 10);
  const chapter = project.chapters.find((c) => c.index === idx);
  if (!chapter) {
    res.status(404).json({ error: 'Chapter not found.' });
    return;
  }

  const rawCues = req.body?.subtitles;
  if (!Array.isArray(rawCues)) {
    res.status(400).json({ error: 'Subtitles array is required.' });
    return;
  }

  const cleanCues: SubtitleCue[] = rawCues
    .filter((c) => c && typeof c.text === 'string')
    .map((c, i) => ({
      index: i + 1,
      startTime: typeof c.startTime === 'string' ? c.startTime.trim() : '00:00:00,000',
      endTime: typeof c.endTime === 'string' ? c.endTime.trim() : '00:00:03,000',
      text: c.text.trim(),
    }));

  const { subtitleFile } = writeChapterSrt(project.id, idx, cleanCues);
  chapter.subtitles = cleanCues;
  chapter.subtitleFile = subtitleFile;
  chapter.subtitleStatus = 'completed';
  chapter.subtitleError = undefined;
  saveProject(project);

  res.json({ chapter });
});

// ================= STAGE 6: BACKGROUND MUSIC =================

app.post('/api/projects/:id/music', audioUpload.single('file'), async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Audio file is required.' });
      return;
    }

    const origExt = path.extname(req.file.originalname).toLowerCase();
    const safeExt = ['.mp3', '.wav', '.m4a', '.ogg', '.aac'].includes(origExt) ? origExt : '.mp3';
    const fileName = `bgm_${crypto.randomBytes(4).toString('hex')}${safeExt}`;
    const musicDir = getProjectSubdir(project.id, 'music');
    const fullPath = resolveSafePath(musicDir, fileName);
    fs.writeFileSync(fullPath, req.file.buffer);

    const durationSec = await probeMediaDuration(fullPath).catch(() => undefined);

    project.backgroundMusic = {
      enabled: true,
      fileName,
      originalName: req.file.originalname.slice(0, 120),
      volume: project.backgroundMusic?.volume || 0.14,
      durationSec: durationSec ? Math.round(durationSec) : undefined,
      rightsConfirmed: req.body?.rightsConfirmed === 'true',
    };
    saveProject(project);

    res.json({ backgroundMusic: project.backgroundMusic, project });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.delete('/api/projects/:id/music', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  if (project.backgroundMusic?.fileName) {
    try {
      const fp = getProjectMediaFile(project.id, 'music', project.backgroundMusic.fileName);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {
      // ignore
    }
  }
  project.backgroundMusic = {
    enabled: false,
    volume: 0.14,
    rightsConfirmed: false,
  };
  saveProject(project);
  res.json({ project });
});

// ================= STAGE 7: FFMPEG VIDEO RENDERING & MERGE =================

app.post('/api/projects/:id/chapters/:chapterIndex/render', (req, res) => {
  try {
    const idx = Number.parseInt(req.params.chapterIndex, 10);
    const resolution: VideoResolution | undefined =
      req.body?.resolution === '1080p'
        ? '1080p'
        : req.body?.resolution === '720p'
          ? '720p'
          : undefined;
    const job = startRenderChapterJob(req.params.id, idx, resolution);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/render-all', (req, res) => {
  try {
    const resolution: VideoResolution | undefined =
      req.body?.resolution === '1080p'
        ? '1080p'
        : req.body?.resolution === '720p'
          ? '720p'
          : undefined;
    const onlyIncomplete = req.body?.onlyIncomplete !== false;
    const job = startRenderAllJob(req.params.id, resolution, onlyIncomplete);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/projects/:id/merge', (req, res) => {
  try {
    const chapterIndices = Array.isArray(req.body?.chapterIndices)
      ? req.body.chapterIndices.map((n: unknown) => Number(n)).filter(Number.isFinite)
      : undefined;
    const job = startMergeJob(req.params.id, chapterIndices);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// One-click resumable Stages 1 -> 7 pipeline for 50-minute documentaries
app.post('/api/projects/:id/run-full-pipeline', (req, res) => {
  try {
    const resolution: VideoResolution | undefined =
      req.body?.resolution === '1080p'
        ? '1080p'
        : req.body?.resolution === '720p'
          ? '720p'
          : undefined;
    const job = startCompleteEndToEndJob(req.params.id, resolution);
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ================= ASYNC JOBS POLLING & CANCELLATION =================

app.get('/api/jobs/:jobId', (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  res.json({ job });
});

app.post('/api/jobs/:jobId/cancel', (req, res) => {
  const cancelled = cancelJob(req.params.jobId);
  res.json({ cancelled });
});

// ================= MEDIA SERVING & DOWNLOADS (WITH RANGE SUPPORT) =================

app.get('/api/projects/:id/media/:category/:filename', (req, res) => {
  try {
    const { id, category, filename } = req.params;
    const allowedCategories = ['audio', 'visuals', 'subtitles', 'renders', 'music'] as const;
    if (!allowedCategories.includes(category as (typeof allowedCategories)[number])) {
      res.status(400).json({ error: 'Invalid media category.' });
      return;
    }

    const filePath = getProjectMediaFile(
      id,
      category as (typeof allowedCategories)[number],
      filename
    );
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }

    if (req.query.download === '1') {
      res.download(filePath, filename);
      return;
    }

    // Set explicit Content-Type for SRT files so browsers display UTF-8 Hindi properly
    if (filename.endsWith('.srt')) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    }

    res.sendFile(filePath);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Error handler for Multer & API routes
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err) {
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(400).json({ error: message });
      return;
    }
    next();
  }
);

// ================= VITE / STATIC SPA MOUNT =================

async function startServer(): Promise<void> {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Documentary Studio server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
