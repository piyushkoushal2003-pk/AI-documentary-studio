import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Subtitles,
  Trash2,
} from 'lucide-react';
import type { DocumentaryProject, JobState, SubtitleCue } from '../../shared/types';
import { api, formatDuration, mediaUrl } from '../lib/api';
import { StatusText } from '../components/StatusText';

interface SubtitleEditorPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onJobStarted: (job: JobState) => void;
  onRefreshProject: () => Promise<void>;
  onNavigate: (page: string) => void;
}

export function SubtitleEditorPage({
  project,
  activeJob,
  onJobStarted,
  onRefreshProject,
  onNavigate,
}: SubtitleEditorPageProps) {
  const [selectedChapterIdx, setSelectedChapterIdx] = useState<number>(1);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chapter =
    project?.chapters.find((c) => c.index === selectedChapterIdx) || project?.chapters[0] || null;

  useEffect(() => {
    setSelectedChapterIdx(1);
    setDirty(false);
    setSavedNotice(false);
    setError(null);
  }, [project?.id]);

  useEffect(() => {
    if (chapter && !dirty) {
      setSelectedChapterIdx(chapter.index);
      setCues(chapter.subtitles || []);
    }
  }, [chapter?.id, chapter?.subtitles, dirty]);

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

  const isRunning =
    activeJob?.status === 'running' &&
    (activeJob.type === 'subtitles_all' || activeJob.type === 'subtitles_chapter');

  function handleSelectChapter(idx: number) {
    const ch = project?.chapters.find((c) => c.index === idx);
    if (!ch) return;
    setSelectedChapterIdx(idx);
    setCues(ch.subtitles || []);
    setDirty(false);
    setSavedNotice(false);
  }

  async function handleGenerateAll() {
    if (!project) return;
    setBusy(true);
    setError(null);
    setDirty(false);
    try {
      const { job } = await api.startSubtitlesAll(project.id);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate subtitles.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateChapter(idx: number) {
    if (!project) return;
    setBusy(true);
    setError(null);
    setDirty(false);
    try {
      const { job } = await api.startChapterSubtitles(project.id, idx);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate chapter subtitles.');
    } finally {
      setBusy(false);
    }
  }

  function updateCue(index: number, field: 'startTime' | 'endTime' | 'text', value: string) {
    setCues((prev) =>
      prev.map((c, i) => (i === index ? { ...c, [field]: value } : c))
    );
    setDirty(true);
  }

  function addCue() {
    const last = cues[cues.length - 1];
    setCues((prev) => [
      ...prev,
      {
        index: prev.length + 1,
        startTime: last?.endTime || '00:00:00,000',
        endTime: last?.endTime || '00:00:04,000',
        text: '',
      },
    ]);
    setDirty(true);
  }

  function removeCue(idx: number) {
    setCues((prev) =>
      prev.filter((_, i) => i !== idx).map((c, i) => ({ ...c, index: i + 1 }))
    );
    setDirty(true);
  }

  async function handleSaveSrt() {
    if (!project || !chapter) return;
    setSaving(true);
    setError(null);
    try {
      await api.saveChapterSubtitles(project.id, chapter.index, cues);
      await onRefreshProject();
      setDirty(false);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save SRT subtitles.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Stage 5 · Subtitles</span>
            <span aria-hidden="true">·</span>
            <span>UTF-8 Devanagari SRT Timed to Chapter Audio</span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">
            Subtitle Editor (SRT)
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy || isRunning || project.chapters.length === 0}
            onClick={handleGenerateAll}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs whitespace-nowrap"
          >
            {isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Subtitles className="w-4 h-4" />
            )}
            Generate All Chapter SRTs
          </button>

          <button
            type="button"
            onClick={() => onNavigate('render')}
            className="px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap"
          >
            Proceed to Video Rendering
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          {error}
        </div>
      )}

      {project.chapters.length === 0 ? (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
          <Subtitles className="w-8 h-8 text-[#c8a45d] mx-auto" />
          <p className="text-xs text-zinc-400">
            Generate chapter scripts first to produce timed SRT subtitle files.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Chapter Toolbar */}
          <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Select chapter for subtitles"
                value={chapter?.index || 1}
                onChange={(e) => handleSelectChapter(Number(e.target.value))}
                className="px-3 py-2 rounded-lg bg-[#09090b] border border-white/[0.12] text-xs text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
              >
                {project.chapters.map((c) => (
                  <option key={c.id} value={c.index}>
                    Chapter {String(c.index).padStart(2, '0')} · {c.englishTitle} ({c.subtitles.length}{' '}
                    cues)
                  </option>
                ))}
              </select>

              {chapter && <StatusText status={chapter.subtitleStatus} />}

              {chapter && chapter.subtitleStatus === 'completed' && (
                <span className="text-xs text-zinc-400">
                  {chapter.subtitleTimedToAudio
                    ? `Synced to real audio (${formatDuration(chapter.audioDurationSec)})`
                    : 'Estimated pace — regenerate after Voice Studio for exact audio sync'}
                </span>
              )}
            </div>

            {chapter && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy || isRunning || !chapter.script.trim()}
                  onClick={() => handleGenerateChapter(chapter.index)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] disabled:opacity-40 text-xs text-zinc-200 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync from Script &amp; Audio
                </button>

                {chapter.subtitleFile && (
                  <a
                    href={mediaUrl(project.id, 'subtitles', chapter.subtitleFile, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] text-xs text-zinc-200 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download SRT
                  </a>
                )}

                <button
                  type="button"
                  disabled={saving || !dirty}
                  onClick={handleSaveSrt}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-40 text-[#09090b] text-xs font-semibold whitespace-nowrap"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : savedNotice ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {savedNotice ? 'Saved SRT' : 'Save Changes'}
                </button>
              </div>
            )}
          </div>

          {/* Cue Table */}
          {cues.length === 0 ? (
            <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-3">
              <p className="text-sm text-[#f4f2ec]">
                No subtitle cues for Chapter {chapter?.index} yet
              </p>
              <p className="text-xs text-zinc-400">
                Click &ldquo;Sync from Script &amp; Audio&rdquo; to generate timed Devanagari SRT
                cues.
              </p>
            </div>
          ) : (
            <div className="bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between text-xs text-zinc-400">
                <span className="font-mono-tabular">{cues.length} subtitle cues</span>
                <button
                  type="button"
                  onClick={addCue}
                  className="inline-flex items-center gap-1 text-[#c8a45d] hover:text-[#dfc07f] font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Cue
                </button>
              </div>
              <div className="divide-y divide-white/[0.06] max-h-[600px] overflow-y-auto">
                {cues.map((cue, idx) => (
                  <div
                    key={`${cue.index}_${idx}`}
                    className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
                  >
                    <div className="md:col-span-1 text-xs font-mono-tabular text-zinc-500 pt-2">
                      #{idx + 1}
                    </div>
                    <div className="md:col-span-3 grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        aria-label={`Cue ${idx + 1} start time`}
                        value={cue.startTime}
                        onChange={(e) => updateCue(idx, 'startTime', e.target.value)}
                        className="px-2 py-1.5 rounded bg-[#09090b] border border-white/[0.1] font-mono-tabular text-xs text-zinc-200 focus:outline-none focus:border-[#c8a45d]"
                      />
                      <input
                        type="text"
                        aria-label={`Cue ${idx + 1} end time`}
                        value={cue.endTime}
                        onChange={(e) => updateCue(idx, 'endTime', e.target.value)}
                        className="px-2 py-1.5 rounded bg-[#09090b] border border-white/[0.1] font-mono-tabular text-xs text-zinc-200 focus:outline-none focus:border-[#c8a45d]"
                      />
                    </div>
                    <div className="md:col-span-7">
                      <textarea
                        rows={2}
                        aria-label={`Cue ${idx + 1} text`}
                        value={cue.text}
                        onChange={(e) => updateCue(idx, 'text', e.target.value)}
                        className="w-full px-3 py-1.5 rounded bg-[#09090b] border border-white/[0.1] text-sm text-[#f4f2ec] font-devanagari focus:outline-none focus:border-[#c8a45d] resize-none"
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => removeCue(idx)}
                        aria-label={`Remove cue ${idx + 1}`}
                        className="p-1.5 text-zinc-500 hover:text-red-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
