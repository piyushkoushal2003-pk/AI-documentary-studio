import { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Film,
  Layers,
  Loader2,
  Music,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  DocumentaryProject,
  JobState,
  VideoResolution,
} from '../../shared/types';
import { api, formatBytes, formatDuration, mediaUrl } from '../lib/api';
import { ProgressBar, StatusText } from '../components/StatusText';

interface VideoRenderingPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onJobStarted: (job: JobState) => void;
  onProjectUpdated: (project: DocumentaryProject) => void;
  onNavigate: (page: string) => void;
}

export function VideoRenderingPage({
  project,
  activeJob,
  onJobStarted,
  onProjectUpdated,
  onNavigate,
}: VideoRenderingPageProps) {
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<{ url: string; label: string } | null>(null);
  const [selectedMergeIndices, setSelectedMergeIndices] = useState<number[]>([]);

  if (!project) {
    return (
      <div className="p-10 text-center bg-[#121217] border border-white/[0.08] rounded-xl space-y-4">
        <p className="text-sm text-zinc-400">Select or create a documentary project first.</p>
        <button
          type="button"
          onClick={() => onNavigate('create')}
          className="px-4 py-2 rounded-lg bg-[#c8a45d] text-[#09090b] text-xs font-semibold"
        >
          Create Documentary
        </button>
      </div>
    );
  }

  const audioReadyChapters = project.chapters.filter(
    (c) => c.audioStatus === 'completed' && Boolean(c.audioFile)
  );
  const renderedChapters = project.chapters.filter(
    (c) => c.renderStatus === 'completed' && Boolean(c.videoFile)
  );
  const validSelectedMerge = selectedMergeIndices.filter((idx) =>
    renderedChapters.some((c) => c.index === idx)
  );
  const isRenderJobRunning =
    activeJob?.status === 'running' &&
    (activeJob.type === 'render_chapter' ||
      activeJob.type === 'render_all' ||
      activeJob.type === 'merge_video' ||
      activeJob.type === 'full_end_to_end');

  async function handleResolutionChange(res: VideoResolution) {
    if (!project) return;
    setError(null);
    try {
      const { project: updated } = await api.updateProject(project.id, { resolution: res });
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update resolution.');
    }
  }

  async function handleMusicToggle(enabled: boolean) {
    if (!project) return;
    try {
      const { project: updated } = await api.updateProject(project.id, {
        backgroundMusic: { enabled },
      });
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update background music.');
    }
  }

  async function handleMusicVolume(volume: number) {
    if (!project) return;
    try {
      const { project: updated } = await api.updateProject(project.id, {
        backgroundMusic: { volume },
      });
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update volume.');
    }
  }

  async function handleUploadMusic(file: File) {
    if (!project) return;
    if (!rightsConfirmed) {
      setError(
        'Please confirm you hold rights or a royalty-free license for this audio track before uploading.'
      );
      return;
    }
    setUploadingMusic(true);
    setError(null);
    try {
      const { project: updated } = await api.uploadBackgroundMusic(project.id, file, true);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload background music.');
    } finally {
      setUploadingMusic(false);
    }
  }

  async function handleRemoveMusic() {
    if (!project) return;
    try {
      const { project: updated } = await api.deleteBackgroundMusic(project.id);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove background music.');
    }
  }

  async function handleRenderChapter(chapterIndex: number) {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startRenderChapter(project.id, chapterIndex, project.resolution);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start chapter render.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRenderAll() {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startRenderAll(project.id, project.resolution, true);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start batch render.');
    } finally {
      setBusy(false);
    }
  }

  function toggleMergeChapter(chapterIndex: number) {
    setSelectedMergeIndices((prev) =>
      prev.includes(chapterIndex)
        ? prev.filter((i) => i !== chapterIndex)
        : [...prev, chapterIndex].sort((a, b) => a - b)
    );
  }

  async function handleMergeAll() {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const targetIndices = validSelectedMerge.length > 0 ? validSelectedMerge : undefined;
      const { job } = await api.startMerge(project.id, targetIndices);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to merge chapter videos.');
    } finally {
      setBusy(false);
    }
  }

  const masterReady =
    project.finalRender?.status === 'completed' && Boolean(project.finalRender.videoFile);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Stages 6 &amp; 7 · Audio Mix &amp; FFmpeg Render</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {renderedChapters.length}/{project.chapters.length} chapters rendered
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">H.264 / AAC MP4</span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">
            Background Music &amp; Video Rendering
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy || isRenderJobRunning || audioReadyChapters.length === 0}
            onClick={handleRenderAll}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs whitespace-nowrap"
          >
            {isRenderJobRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4 fill-current" />
            )}
            Render Missing Chapters ({project.resolution})
          </button>

          <button
            type="button"
            disabled={busy || isRenderJobRunning || renderedChapters.length === 0}
            onClick={handleMergeAll}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] disabled:opacity-40 text-xs font-medium text-zinc-200 whitespace-nowrap"
          >
            <Layers className="w-4 h-4" />
            {validSelectedMerge.length > 0
              ? `Merge Selected (${validSelectedMerge.length})`
              : `Merge Master MP4 (${renderedChapters.length})`}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          {error}
        </div>
      )}

      {/* Stage 6: Background Music & Resolution Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Music className="w-4 h-4 text-[#c8a45d]" />
              <h2 className="text-sm font-semibold text-[#f4f2ec]">
                Stage 6 · Background Music (Optional)
              </h2>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={!project.backgroundMusic.enabled}
                onChange={(e) => void handleMusicToggle(!e.target.checked)}
                className="accent-[#c8a45d]"
              />
              Render without background music
            </label>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">
            Upload your own original, Creative Commons, or properly licensed background score
            (MP3/WAV/M4A). Never use copyrighted music without permission.
          </p>

          {project.backgroundMusic.fileName ? (
            <div className="p-3.5 rounded-lg bg-[#09090b] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#f4f2ec] truncate">
                    {project.backgroundMusic.originalName || project.backgroundMusic.fileName}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {project.backgroundMusic.enabled ? 'Active in render mix' : 'Muted (disabled)'}
                    {project.backgroundMusic.durationSec
                      ? ` · Loops smoothly (${formatDuration(project.backgroundMusic.durationSec)})`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoveMusic()}
                  className="p-1.5 text-zinc-500 hover:text-red-400"
                  aria-label="Remove background music"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] text-zinc-400 whitespace-nowrap">
                  Music Mix Level
                </span>
                <input
                  type="range"
                  min={0.04}
                  max={0.4}
                  step={0.02}
                  value={project.backgroundMusic.volume}
                  onChange={(e) => void handleMusicVolume(Number(e.target.value))}
                  className="flex-1 accent-[#c8a45d]"
                />
                <span className="text-xs font-mono-tabular text-zinc-300 w-10 text-right">
                  {Math.round(project.backgroundMusic.volume * 100)}%
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#c8a45d]"
                />
                <span>
                  I confirm I own the rights or have permission / royalty-free licensing for the
                  background music I upload.
                </span>
              </label>

              <label
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  rightsConfirmed
                    ? 'bg-[#18181f] hover:bg-[#24242f] border-white/[0.12] text-zinc-200 cursor-pointer'
                    : 'bg-[#0e0e12] border-white/[0.06] text-zinc-500 cursor-not-allowed'
                }`}
              >
                {uploadingMusic ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                {uploadingMusic ? 'Uploading Track...' : 'Upload Background Music (MP3 / WAV)'}
                <input
                  type="file"
                  accept="audio/*"
                  disabled={!rightsConfirmed || uploadingMusic}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadMusic(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          )}
        </div>

        {/* Output Resolution & Master Video Box */}
        <div className="lg:col-span-5 bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-[#f4f2ec]">Output Resolution</h2>
            <div className="grid grid-cols-2 gap-2">
              {(['720p', '1080p'] as VideoResolution[]).map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => void handleResolutionChange(res)}
                  className={`py-2 px-3 rounded-lg border text-xs font-mono-tabular transition-colors ${
                    project.resolution === res
                      ? 'bg-[#c8a45d]/15 border-[#c8a45d] text-[#f4f2ec] font-medium'
                      : 'bg-[#09090b] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {res === '720p' ? '720p HD (Default)' : '1080p Full HD'}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">
              720p renders significantly faster on hosted CPU instances. Chapter MP4 files are saved
              independently so large documentaries can be downloaded chapter-by-chapter or merged.
            </p>
          </div>

          <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#f4f2ec]">Master Documentary MP4</span>
              <StatusText status={project.finalRender?.status || 'idle'} />
            </div>

            {project.finalRender?.status === 'rendering' && (
              <ProgressBar value={project.finalRender.progress} />
            )}

            {project.finalRender?.error && (
              <p className="text-xs text-red-300">{project.finalRender.error}</p>
            )}

            {masterReady && project.finalRender.videoFile ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs font-mono-tabular text-zinc-400">
                  {project.finalRender.mergedChapters.length} chapters ·{' '}
                  {formatBytes(project.finalRender.videoSizeBytes)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewSrc({
                        url: mediaUrl(
                          project.id,
                          'renders',
                          project.finalRender.videoFile!,
                          false,
                          project.updatedAt
                        ),
                        label: `Master Documentary (${project.finalRender.mergedChapters.length} Chapters)`,
                      })
                    }
                    className="px-3 py-1.5 rounded bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] text-xs text-zinc-200"
                  >
                    Preview
                  </button>
                  <a
                    href={mediaUrl(project.id, 'renders', project.finalRender.videoFile, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Master
                  </a>
                </div>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Render chapter MP4s below, then click &ldquo;Merge Master MP4&rdquo; to combine them
                into one downloadable documentary video.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Inline Cinema Video Player when previewing a rendered file */}
      {previewSrc && (
        <div className="bg-[#121217] border border-[#c8a45d]/40 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-white/[0.08] flex items-center justify-between">
            <span className="text-xs font-medium text-[#f4f2ec]">{previewSrc.label}</span>
            <button
              type="button"
              onClick={() => setPreviewSrc(null)}
              className="text-xs text-zinc-400 hover:text-zinc-200"
            >
              Close Player
            </button>
          </div>
          <div className="aspect-video bg-black max-h-[520px] mx-auto">
            <video
              key={previewSrc.url}
              src={previewSrc.url}
              controls
              autoPlay
              playsInline
              className="w-full h-full object-contain"
            />
          </div>
        </div>
      )}

      {/* Chapter-wise FFmpeg Render Queue */}
      <div className="bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#f4f2ec]">
              Chapter-Wise MP4 Render Queue
            </h2>
            <p className="text-xs text-zinc-500">
              Combines chapter narration WAV, Ken Burns visual storyboard, burned-in Hindi
              subtitles, and optional background score.
            </p>
          </div>
        </div>

        {project.chapters.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            No chapters yet. Complete Research, Scripts, and Voice Narration first.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {project.chapters.map((ch) => {
              const canRender = ch.audioStatus === 'completed' && Boolean(ch.audioFile);
              const isRendered = ch.renderStatus === 'completed' && Boolean(ch.videoFile);
              return (
                <div key={ch.id} className="p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        {isRendered && (
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={validSelectedMerge.includes(ch.index)}
                              onChange={() => toggleMergeChapter(ch.index)}
                              className="accent-[#c8a45d]"
                              aria-label={`Select Chapter ${ch.index} for partial merge`}
                            />
                            Merge
                          </label>
                        )}
                        <span className="font-mono-tabular text-[#c8a45d]">
                          Chapter {String(ch.index).padStart(2, '0')}
                        </span>
                        <StatusText
                          status={ch.renderStatus}
                          labelOverride={
                            ch.renderStatus === 'rendering'
                              ? `Rendering ${ch.renderProgress}%`
                              : isRendered
                                ? `Ready · ${ch.videoResolution || project.resolution} · ${formatBytes(
                                    ch.videoSizeBytes
                                  )}`
                                : undefined
                          }
                        />
                        <span className="text-zinc-500 font-mono-tabular">
                          Audio: {ch.audioDurationSec ? formatDuration(ch.audioDurationSec) : 'Missing'} ·
                          Visuals: {ch.visuals.length} · SRT: {ch.subtitles.length}
                        </span>
                      </div>
                      <h3 className="text-sm font-medium text-[#f4f2ec] font-devanagari">
                        {ch.title}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isRendered && ch.videoFile && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSrc({
                                url: mediaUrl(
                                  project.id,
                                  'renders',
                                  ch.videoFile!,
                                  false,
                                  project.updatedAt
                                ),
                                label: `Chapter ${ch.index}: ${ch.title}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] text-xs text-zinc-200 whitespace-nowrap"
                          >
                            <Film className="w-3.5 h-3.5" />
                            Preview
                          </button>
                          <a
                            href={mediaUrl(project.id, 'renders', ch.videoFile, true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] text-xs text-zinc-200 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            MP4
                          </a>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={!canRender || busy || isRenderJobRunning}
                        onClick={() => handleRenderChapter(ch.index)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#c8a45d]/15 hover:bg-[#c8a45d]/25 border border-[#c8a45d]/40 disabled:opacity-40 text-xs font-medium text-[#f4f2ec] whitespace-nowrap"
                      >
                        {ch.renderStatus === 'rendering' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isRendered ? (
                          <RefreshCw className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        {isRendered ? 'Re-render' : 'Render MP4'}
                      </button>
                    </div>
                  </div>

                  {ch.renderStatus === 'rendering' && (
                    <div className="space-y-1">
                      <ProgressBar value={ch.renderProgress} />
                    </div>
                  )}

                  {!canRender && (
                    <p className="text-xs text-zinc-500">
                      Generate chapter voice narration in Voice Studio before rendering this MP4.
                    </p>
                  )}

                  {ch.renderError && (
                    <div className="p-3 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200">
                      <span className="font-medium">Render Error:</span> {ch.renderError}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
