import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Chapter,
  DocumentaryProject,
  MotionEffect,
  VideoResolution,
  VisualScene,
} from '../shared/types.ts';
import { getProjectSubdir, resolveSafePath } from './storage.ts';

const DEVANAGARI_FONT_BOLD = '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf';
const DEVANAGARI_FONT_REG = '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf';

export function getFfmpegCapabilities(): Promise<{
  available: boolean;
  version: string;
  devanagariFontAvailable: boolean;
}> {
  return new Promise((resolve) => {
    const devanagariFontAvailable =
      fs.existsSync(DEVANAGARI_FONT_BOLD) || fs.existsSync(DEVANAGARI_FONT_REG);
    const proc = spawn('ffmpeg', ['-version'], { shell: false });
    let stdout = '';
    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });
    proc.on('error', () => {
      resolve({ available: false, version: 'Not found', devanagariFontAvailable });
    });
    proc.on('close', (code) => {
      const firstLine = stdout.split('\n')[0]?.trim() || '';
      resolve({
        available: code === 0,
        version: firstLine.replace(/^ffmpeg version\s+/i, '').split(' ')[0] || 'Installed',
        devanagariFontAvailable,
      });
    });
  });
}

function runProcess(
  command: string,
  args: string[],
  options?: {
    onStderr?: (chunk: string) => void;
    onStdout?: (chunk: string) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, { shell: false });
    let stderrTail = '';

    const onAbort = () => {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      reject(new Error('Process cancelled by user.'));
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    proc.stdout.on('data', (d: Buffer) => {
      options?.onStdout?.(d.toString('utf-8'));
    });

    proc.stderr.on('data', (d: Buffer) => {
      const s = d.toString('utf-8');
      stderrTail = (stderrTail + s).slice(-1600);
      options?.onStderr?.(s);
    });

    proc.on('error', (err) => {
      options?.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    proc.on('close', (code) => {
      options?.signal?.removeEventListener('abort', onAbort);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} exited with code ${code}: ${stderrTail.slice(-450)}`));
      }
    });
  });
}

export async function probeMediaDuration(filePath: string): Promise<number> {
  let stdout = '';
  await runProcess(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ],
    {
      onStdout: (chunk) => {
        stdout += chunk;
      },
    }
  );
  const parsed = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('Could not determine media duration via ffprobe.');
  }
  return parsed;
}

/**
 * Safely concatenates one or more WAV segment buffers from Gemini TTS into a single clean WAV file.
 */
export async function concatWavSegments(
  projectId: string,
  chapterIndex: number,
  wavBuffers: Buffer[]
): Promise<{ audioFile: string; fullPath: string; durationSec: number }> {
  if (wavBuffers.length === 0) {
    throw new Error('No audio buffers provided to concatenate.');
  }

  const audioDir = getProjectSubdir(projectId, 'audio');
  const tmpDir = getProjectSubdir(projectId, 'tmp');
  const audioFile = `ch${String(chapterIndex).padStart(2, '0')}.wav`;
  const outputPath = resolveSafePath(audioDir, audioFile);

  if (wavBuffers.length === 1) {
    fs.writeFileSync(outputPath, wavBuffers[0]);
    const durationSec = await probeMediaDuration(outputPath);
    return { audioFile, fullPath: outputPath, durationSec };
  }

  const batchId = crypto.randomBytes(4).toString('hex');
  const segPaths: string[] = [];
  const listPath = resolveSafePath(tmpDir, `wav_concat_${batchId}.txt`);

  try {
    for (let i = 0; i < wavBuffers.length; i++) {
      const segPath = resolveSafePath(tmpDir, `seg_${batchId}_${String(i).padStart(3, '0')}.wav`);
      fs.writeFileSync(segPath, wavBuffers[i]);
      segPaths.push(segPath);
    }

    const listBody = segPaths
      .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
      .join('\n');
    fs.writeFileSync(listPath, listBody, 'utf-8');

    await runProcess('ffmpeg', [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-c:a',
      'pcm_s16le',
      '-ar',
      '24000',
      '-ac',
      '1',
      outputPath,
    ]);

    const durationSec = await probeMediaDuration(outputPath);
    return { audioFile, fullPath: outputPath, durationSec };
  } finally {
    for (const p of segPaths) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    if (fs.existsSync(listPath)) fs.unlinkSync(listPath);
  }
}

export async function convertWavToMp3(wavPath: string, mp3Path: string): Promise<void> {
  await runProcess('ffmpeg', [
    '-y',
    '-i',
    wavPath,
    '-codec:a',
    'libmp3lame',
    '-qscale:a',
    '2',
    mp3Path,
  ]);
}

function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function wrapTextLines(text: string, maxChars: number): string {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length > maxChars && current) {
      lines.push(current.trim());
      current = w;
    } else {
      current = current ? `${current} ${w}` : w;
    }
  }
  if (current) lines.push(current.trim());
  return lines.slice(0, 4).join('\n');
}

function getZoomPanFilter(
  effect: MotionEffect,
  width: number,
  height: number,
  durationSec: number,
  fps: number
): string {
  const frames = Math.max(24, Math.round(durationSec * fps));
  // Pre-scale 1.14x (lower RAM than 1.25x for smooth 50-min multi-chapter renders)
  const scaleW = Math.round(width * 1.14);
  const scaleH = Math.round(height * 1.14);
  const baseScale = `scale=${scaleW}:${scaleH}:force_original_aspect_ratio=increase,crop=${scaleW}:${scaleH}`;

  switch (effect) {
    case 'zoom_in':
      return `${baseScale},zoompan=z='min(zoom+0.0005,1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
    case 'zoom_out':
      return `${baseScale},zoompan=z='if(lte(on,1),1.10,max(1.0,zoom-0.0005))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
    case 'pan_left':
      return `${baseScale},zoompan=z='1.08':x='max(0,(iw-iw/zoom)*(1-on/${frames}))':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
    case 'pan_right':
      return `${baseScale},zoompan=z='1.08':x='min(iw-iw/zoom,(iw-iw/zoom)*(on/${frames}))':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
    case 'static':
    default:
      return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps}`;
  }
}

async function renderSceneClip(options: {
  project: DocumentaryProject;
  chapter: Chapter;
  scene: VisualScene;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  encodePreset: 'ultrafast' | 'veryfast';
  outputPath: string;
  tmpDir: string;
  signal?: AbortSignal;
}): Promise<void> {
  const {
    project,
    chapter,
    scene,
    durationSec,
    width,
    height,
    fps,
    encodePreset,
    outputPath,
    tmpDir,
    signal,
  } = options;
  const visualsDir = getProjectSubdir(project.id, 'visuals');
  const localImgPath =
    scene.localFile && fs.existsSync(resolveSafePath(visualsDir, scene.localFile))
      ? resolveSafePath(visualsDir, scene.localFile)
      : null;

  const fontBold = fs.existsSync(DEVANAGARI_FONT_BOLD) ? DEVANAGARI_FONT_BOLD : DEVANAGARI_FONT_REG;
  const fontReg = fs.existsSync(DEVANAGARI_FONT_REG) ? DEVANAGARI_FONT_REG : fontBold;
  const uid = crypto.randomBytes(4).toString('hex');
  const tempFiles: string[] = [];

  try {
    if (localImgPath && (scene.type === 'wikimedia' || scene.type === 'uploaded')) {
      const filters: string[] = [
        getZoomPanFilter(scene.motionEffect, width, height, durationSec, fps),
        'eq=contrast=1.04:saturation=0.92:brightness=-0.02',
        'vignette=PI/5',
      ];

      // Subtle archival credit in top-left corner so subtitles at bottom stay unobstructed
      if (scene.isArchival) {
        const creditFile = resolveSafePath(tmpDir, `credit_${uid}.txt`);
        const creditText = `Archival · ${scene.license || 'Wikimedia Commons'}${
          scene.author ? ` · ${scene.author.slice(0, 36)}` : ''
        }`;
        fs.writeFileSync(creditFile, creditText, 'utf-8');
        tempFiles.push(creditFile);
        const fontSize = Math.round(height * 0.02);
        filters.push(
          `drawtext=fontfile='${escapeFilterPath(fontReg)}':textfile='${escapeFilterPath(
            creditFile
          )}':x=28:y=22:fontsize=${fontSize}:fontcolor=0xF4F2EC@0.72:box=1:boxcolor=0x09090B@0.55:boxborderw=8`
        );
      }

      // Gentle fade in/out for cinematic pacing
      const fadeOutStart = Math.max(0.2, durationSec - 0.45);
      filters.push(`fade=t=in:st=0:d=0.4`, `fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.45`);

      await runProcess(
        'ffmpeg',
        [
          '-y',
          '-loop',
          '1',
          '-t',
          durationSec.toFixed(2),
          '-i',
          localImgPath,
          '-vf',
          filters.join(','),
          '-t',
          durationSec.toFixed(2),
          '-r',
          String(fps),
          '-c:v',
          'libx264',
          '-preset',
          encodePreset,
          '-crf',
          '23',
          '-pix_fmt',
          'yuv420p',
          '-an',
          outputPath,
        ],
        { signal }
      );
    } else {
      // Cinematic Title Card or Cartographic Context Card
      const kickerFile = resolveSafePath(tmpDir, `kicker_${uid}.txt`);
      const headingFile = resolveSafePath(tmpDir, `heading_${uid}.txt`);
      const subFile = resolveSafePath(tmpDir, `sub_${uid}.txt`);
      tempFiles.push(kickerFile, headingFile, subFile);

      const isMap = scene.type === 'map_card';
      fs.writeFileSync(
        kickerFile,
        isMap
          ? `HISTORICAL CONTEXT · CHAPTER ${String(chapter.index).padStart(2, '0')}`
          : `CHAPTER ${String(chapter.index).padStart(2, '0')} · ${chapter.englishTitle.toUpperCase().slice(0, 48)}`,
        'utf-8'
      );
      fs.writeFileSync(headingFile, wrapTextLines(scene.caption || chapter.title, 34), 'utf-8');
      fs.writeFileSync(
        subFile,
        wrapTextLines(scene.narrationExcerpt || chapter.summary, 60),
        'utf-8'
      );

      const kickerSize = Math.round(height * 0.025);
      const headingSize = Math.round(height * 0.056);
      const subSize = Math.round(height * 0.026);
      const lineY1 = Math.round(height * 0.34);
      const lineY2 = Math.round(height * 0.72);
      const fadeOutStart = Math.max(0.2, durationSec - 0.5);

      const filters: string[] = [];
      if (isMap) {
        filters.push(`drawgrid=w=90:h=90:t=1:c=0xC8A45D@0.12`);
      }
      filters.push(
        `drawbox=x=${Math.round(width * 0.14)}:y=${lineY1}:w=${Math.round(
          width * 0.72
        )}:h=2:color=0xC8A45D@0.55:t=fill`,
        `drawbox=x=${Math.round(width * 0.14)}:y=${lineY2}:w=${Math.round(
          width * 0.72
        )}:h=1:color=0xC8A45D@0.30:t=fill`,
        `drawtext=fontfile='${escapeFilterPath(fontReg)}':textfile='${escapeFilterPath(
          kickerFile
        )}':x=(w-text_w)/2:y=${Math.round(
          height * 0.27
        )}:fontsize=${kickerSize}:fontcolor=0xC8A45D`,
        `drawtext=fontfile='${escapeFilterPath(fontBold)}':textfile='${escapeFilterPath(
          headingFile
        )}':x=(w-text_w)/2:y=${Math.round(
          height * 0.41
        )}:fontsize=${headingSize}:fontcolor=0xF4F2EC:line_spacing=12`,
        `drawtext=fontfile='${escapeFilterPath(fontReg)}':textfile='${escapeFilterPath(
          subFile
        )}':x=(w-text_w)/2:y=${Math.round(
          height * 0.76
        )}:fontsize=${subSize}:fontcolor=0xB8B4A8:line_spacing=8`,
        `fade=t=in:st=0:d=0.45`,
        `fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.5`
      );

      await runProcess(
        'ffmpeg',
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `color=c=0x0C0C10:s=${width}x${height}:r=${fps}:d=${durationSec.toFixed(2)}`,
          '-vf',
          filters.join(','),
          '-t',
          durationSec.toFixed(2),
          '-c:v',
          'libx264',
          '-preset',
          encodePreset,
          '-crf',
          '23',
          '-pix_fmt',
          'yuv420p',
          '-an',
          outputPath,
        ],
        { signal }
      );
    }
  } finally {
    for (const f of tempFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }
}

/**
 * STAGE 7: RENDER A COMPLETE CHAPTER MP4 (H.264 + AAC)
 * Combines narration WAV, Ken Burns storyboard scenes, burned-in Hindi subtitles, and optional background music.
 * Reports REAL rendering progress (0..100).
 */
export async function renderChapterVideo(options: {
  project: DocumentaryProject;
  chapter: Chapter;
  resolution: VideoResolution;
  onProgress: (percent: number, detail: string) => void;
  signal?: AbortSignal;
}): Promise<{ videoFile: string; fullPath: string; sizeBytes: number; resolution: VideoResolution }> {
  const { project, chapter, resolution, onProgress, signal } = options;

  if (!chapter.audioFile) {
    throw new Error(
      `Chapter ${chapter.index} does not have generated narration audio yet. Generate Voice narration in Voice Studio first.`
    );
  }

  const audioDir = getProjectSubdir(project.id, 'audio');
  const audioPath = resolveSafePath(audioDir, chapter.audioFile);
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio file not found for Chapter ${chapter.index}. Regenerate voice audio.`);
  }

  const totalDurationSec = await probeMediaDuration(audioPath);
  const width = resolution === '1080p' ? 1920 : 1280;
  const height = resolution === '1080p' ? 1080 : 720;
  const fps = 24;

  const tmpDir = getProjectSubdir(project.id, 'tmp');
  const rendersDir = getProjectSubdir(project.id, 'renders');
  const videoFile = `ch${String(chapter.index).padStart(2, '0')}.mp4`;
  const finalOutputPath = resolveSafePath(rendersDir, videoFile);

  // Build scene list (at least a title card if storyboard has not been generated yet)
  const scenes: VisualScene[] =
    chapter.visuals && chapter.visuals.length > 0
      ? chapter.visuals
      : [
          {
            id: `fallback_${chapter.index}`,
            sceneNumber: 1,
            type: 'title_card',
            caption: chapter.title,
            narrationExcerpt: chapter.summary,
            searchQuery: project.topic,
            isArchival: false,
            motionEffect: 'static',
          },
        ];

  const batchId = crypto.randomBytes(4).toString('hex');
  const sceneClipPaths: string[] = [];
  const concatListPath = resolveSafePath(tmpDir, `scenes_${batchId}.txt`);
  const cleanSrtPath = resolveSafePath(tmpDir, `subs_${batchId}.srt`);

  // Allocate durations: Title card gets ~5.5s (or proportional for short clips), remaining scenes share remaining audio duration evenly
  const sceneDurations: number[] = [];
  if (scenes.length === 1) {
    sceneDurations.push(totalDurationSec);
  } else {
    const titleDur = Math.min(6, Math.max(3, totalDurationSec * 0.14));
    const remaining = Math.max(1, totalDurationSec - titleDur);
    const perOther = remaining / (scenes.length - 1);
    sceneDurations.push(titleDur);
    for (let i = 1; i < scenes.length; i++) {
      sceneDurations.push(perOther);
    }
  }

  const encodePreset: 'ultrafast' | 'veryfast' = totalDurationSec > 120 ? 'ultrafast' : 'veryfast';

  try {
    // Phase 1 (0% -> 65%): Render each visual scene individually
    for (let i = 0; i < scenes.length; i++) {
      const clipPath = resolveSafePath(tmpDir, `clip_${batchId}_${String(i).padStart(2, '0')}.mp4`);
      sceneClipPaths.push(clipPath);
      const pct = Math.round((i / scenes.length) * 60);
      onProgress(pct, `Rendering scene ${i + 1} of ${scenes.length} (${resolution})`);

      await renderSceneClip({
        project,
        chapter,
        scene: scenes[i],
        durationSec: sceneDurations[i],
        width,
        height,
        fps,
        encodePreset,
        outputPath: clipPath,
        tmpDir,
        signal,
      });
    }

    onProgress(65, 'Compositing audio, subtitles, and H.264/AAC stream');

    const concatContent = sceneClipPaths
      .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
      .join('\n');
    fs.writeFileSync(concatListPath, concatContent, 'utf-8');

    // Prepare BOM-free SRT copy for libass if chapter subtitles exist
    let hasSubtitles = false;
    if (chapter.subtitleFile) {
      const subDir = getProjectSubdir(project.id, 'subtitles');
      const srtPath = resolveSafePath(subDir, chapter.subtitleFile);
      if (fs.existsSync(srtPath)) {
        const rawSrt = fs.readFileSync(srtPath, 'utf-8').replace(/^\uFEFF/, '');
        if (rawSrt.trim().length > 0) {
          fs.writeFileSync(cleanSrtPath, rawSrt, 'utf-8');
          hasSubtitles = true;
        }
      }
    }

    // Check optional background music
    let musicPath: string | null = null;
    if (project.backgroundMusic?.enabled && project.backgroundMusic.fileName) {
      const musicDir = getProjectSubdir(project.id, 'music');
      const candidate = resolveSafePath(musicDir, project.backgroundMusic.fileName);
      if (fs.existsSync(candidate)) {
        musicPath = candidate;
      }
    }

    const args: string[] = [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-i',
      audioPath,
    ];

    if (musicPath) {
      args.push('-stream_loop', '-1', '-i', musicPath);
    }

    // Video filter: burn in Hindi Devanagari subtitles via libass if available
    const subFontSize = resolution === '1080p' ? 24 : 18;
    const vf = hasSubtitles
      ? `subtitles='${escapeFilterPath(
          cleanSrtPath
        )}':force_style='FontName=Noto Sans Devanagari,FontSize=${subFontSize},PrimaryColour=&H00F4F2EC,OutlineColour=&H0009090B,BackColour=&H9909090B,BorderStyle=4,Outline=1,Shadow=0,MarginV=24,Alignment=2'`
      : null;

    if (musicPath) {
      const vol = Math.max(0.03, Math.min(0.45, project.backgroundMusic.volume || 0.14));
      const fadeOutStart = Math.max(0, totalDurationSec - 2.0);
      args.push(
        '-filter_complex',
        `[2:a]volume=${vol.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(
          2
        )}:d=2[bg];[1:a][bg]amix=inputs=2:duration=first:dropout_transition=2[aout]`
      );
      if (vf) {
        args.push('-vf', vf);
      }
      args.push('-map', '0:v:0', '-map', '[aout]');
    } else {
      if (vf) {
        args.push('-vf', vf);
      }
      args.push('-map', '0:v:0', '-map', '1:a:0');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      encodePreset,
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '44100',
      '-movflags',
      '+faststart',
      '-shortest',
      '-progress',
      'pipe:1',
      '-nostats',
      finalOutputPath
    );

    const totalUs = totalDurationSec * 1_000_000;
    await runProcess('ffmpeg', args, {
      signal,
      onStdout: (chunk) => {
        const match = chunk.match(/out_time_us=(\d+)/);
        if (match && totalUs > 0) {
          const outUs = Number.parseInt(match[1], 10);
          const ratio = Math.min(1, Math.max(0, outUs / totalUs));
          const pct = Math.min(99, 65 + Math.round(ratio * 34));
          onProgress(pct, `Encoding MP4 (${resolution} H.264/AAC)`);
        }
      },
    });

    const stat = fs.statSync(finalOutputPath);
    onProgress(100, 'Chapter render complete');
    return {
      videoFile,
      fullPath: finalOutputPath,
      sizeBytes: stat.size,
      resolution,
    };
  } finally {
    for (const p of sceneClipPaths) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    if (fs.existsSync(concatListPath)) fs.unlinkSync(concatListPath);
    if (fs.existsSync(cleanSrtPath)) fs.unlinkSync(cleanSrtPath);
  }
}

/**
 * MERGE COMPLETED CHAPTER MP4 FILES INTO ONE MASTER DOCUMENTARY MP4
 */
export async function mergeChapterVideos(options: {
  project: DocumentaryProject;
  chapterIndices: number[];
  onProgress: (percent: number, detail: string) => void;
  signal?: AbortSignal;
}): Promise<{ videoFile: string; fullPath: string; sizeBytes: number; mergedChapters: number[] }> {
  const { project, chapterIndices, onProgress, signal } = options;
  const rendersDir = getProjectSubdir(project.id, 'renders');
  const tmpDir = getProjectSubdir(project.id, 'tmp');

  const chaptersToMerge = project.chapters
    .filter((c) => chapterIndices.includes(c.index) && c.renderStatus === 'completed' && c.videoFile)
    .sort((a, b) => a.index - b.index);

  if (chaptersToMerge.length === 0) {
    throw new Error('No completed chapter MP4 files available to merge.');
  }

  const paths: string[] = [];
  let totalDurationSec = 0;
  const resolutions = new Set<string>();

  for (const ch of chaptersToMerge) {
    const fp = resolveSafePath(rendersDir, ch.videoFile!);
    if (!fs.existsSync(fp)) {
      throw new Error(`Rendered file for Chapter ${ch.index} is missing on disk.`);
    }
    paths.push(fp);
    resolutions.add(ch.videoResolution || project.resolution);
    totalDurationSec += await probeMediaDuration(fp);
  }

  const videoFile = 'full_documentary.mp4';
  const outputPath = resolveSafePath(rendersDir, videoFile);
  const batchId = crypto.randomBytes(4).toString('hex');
  const listPath = resolveSafePath(tmpDir, `merge_${batchId}.txt`);

  try {
    fs.writeFileSync(
      listPath,
      paths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf-8'
    );

    const sameResolution = resolutions.size <= 1;
    onProgress(10, sameResolution ? 'Fast-merging matching chapter MP4 streams' : 'Normalizing & merging mixed-resolution chapters');

    const args = sameResolution
      ? [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listPath,
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          '-progress',
          'pipe:1',
          '-nostats',
          outputPath,
        ]
      : [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listPath,
          '-vf',
          project.resolution === '1080p'
            ? 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2'
            : 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '23',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          '-progress',
          'pipe:1',
          '-nostats',
          outputPath,
        ];

    const totalUs = totalDurationSec * 1_000_000;
    await runProcess('ffmpeg', args, {
      signal,
      onStdout: (chunk) => {
        const match = chunk.match(/out_time_us=(\d+)/);
        if (match && totalUs > 0) {
          const ratio = Math.min(1, Number.parseInt(match[1], 10) / totalUs);
          onProgress(Math.min(99, 10 + Math.round(ratio * 89)), 'Writing master documentary MP4');
        }
      },
    });

    const stat = fs.statSync(outputPath);
    onProgress(100, 'Master documentary merged');
    return {
      videoFile,
      fullPath: outputPath,
      sizeBytes: stat.size,
      mergedChapters: chaptersToMerge.map((c) => c.index),
    };
  } finally {
    if (fs.existsSync(listPath)) fs.unlinkSync(listPath);
  }
}
