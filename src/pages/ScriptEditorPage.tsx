import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  ListTree,
  Loader2,
  Play,
  RefreshCw,
  Save,
} from 'lucide-react';
import {
  getTargetChapterSpec,
  type DocumentaryProject,
  type JobState,
} from '../../shared/types';
import { api } from '../lib/api';
import { ProgressBar, StatusText } from '../components/StatusText';

interface ScriptEditorPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onJobStarted: (job: JobState) => void;
  onProjectUpdated: (project: DocumentaryProject) => void;
  onNavigate: (page: string) => void;
}

export function ScriptEditorPage({
  project,
  activeJob,
  onJobStarted,
  onProjectUpdated,
  onNavigate,
}: ScriptEditorPageProps) {
  const [selectedIndex, setSelectedIndex] = useState<number>(1);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftScript, setDraftScript] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedChapter =
    project?.chapters.find((c) => c.index === selectedIndex) || project?.chapters[0] || null;

  useEffect(() => {
    setSelectedIndex(1);
    setDirty(false);
    setSavedNotice(false);
    setError(null);
  }, [project?.id]);

  useEffect(() => {
    if (selectedChapter && !dirty) {
      setSelectedIndex(selectedChapter.index);
      setDraftTitle(selectedChapter.title);
      setDraftScript(selectedChapter.script);
    }
  }, [selectedChapter?.id, selectedChapter?.script, selectedChapter?.title, dirty]);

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

  const spec = getTargetChapterSpec(project.durationMinutes);
  const totalWords = project.chapters.reduce((sum, c) => sum + (c.wordCount || 0), 0);
  const completedCount = project.chapters.filter((c) => c.scriptStatus === 'completed').length;
  const isJobRunning =
    activeJob?.status === 'running' &&
    ['outline', 'script_chapter', 'script_all', 'full_pipeline', 'full_end_to_end'].includes(
      activeJob.type
    );

  const draftWordCount = draftScript.trim()
    ? draftScript.trim().split(/\s+/).filter(Boolean).length
    : 0;

  function selectChapter(index: number) {
    const ch = project?.chapters.find((c) => c.index === index);
    if (!ch) return;
    setSelectedIndex(ch.index);
    setDraftTitle(ch.title);
    setDraftScript(ch.script);
    setDirty(false);
    setSavedNotice(false);
  }

  async function handleGenerateOutline() {
    if (!project) return;
    setBusyAction('outline');
    setError(null);
    try {
      const { job } = await api.startOutline(project.id);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate outline.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateAll(onlyIncomplete: boolean) {
    if (!project) return;
    setBusyAction('all');
    setError(null);
    try {
      const { job } = await api.startScriptsAll(project.id, onlyIncomplete);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start chapter generation.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateSingle(chapterIndex: number) {
    if (!project) return;
    setBusyAction(`ch_${chapterIndex}`);
    setError(null);
    setDirty(false);
    try {
      const { job } = await api.startChapterScript(project.id, chapterIndex);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate chapter.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveChapter() {
    if (!project || !selectedChapter) return;
    setSaving(true);
    setError(null);
    try {
      const { project: updated } = await api.saveChapterScript(project.id, selectedChapter.index, {
        title: draftTitle,
        script: draftScript,
      });
      onProjectUpdated(updated);
      setDirty(false);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save chapter.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Stage 2 · Script Editor</span>
            <span aria-hidden="true">·</span>
            <span>{project.language}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-zinc-200">
              {totalWords.toLocaleString()} / ~{spec.totalTargetWords.toLocaleString()} words
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {completedCount}/{project.chapters.length || spec.chapterCount} chapters saved
            </span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">
            Chapter-Wise Documentary Script
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {project.chapters.length === 0 ? (
            <button
              type="button"
              disabled={isJobRunning || busyAction !== null}
              onClick={handleGenerateOutline}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] disabled:opacity-50 text-xs font-medium text-zinc-200 whitespace-nowrap"
            >
              <ListTree className="w-4 h-4" />
              Generate Outline First
            </button>
          ) : null}

          <button
            type="button"
            disabled={isJobRunning || busyAction !== null}
            onClick={() => handleGenerateAll(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs transition-colors whitespace-nowrap"
          >
            {isJobRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4 fill-current" />
            )}
            {completedCount > 0 && completedCount < project.chapters.length
              ? 'Resume Missing Chapters'
              : 'Generate All Chapters'}
          </button>

          {completedCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('voice')}
              className="px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap"
            >
              Proceed to Voice Studio
            </button>
          )}
        </div>
      </div>

      {/* Overall Word Progress */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>
            {isJobRunning && activeJob
              ? activeJob.currentStep
              : 'Chapters are generated and saved individually to prevent truncation and allow resuming.'}
          </span>
          <span className="font-mono-tabular">
            {Math.min(100, Math.round((totalWords / Math.max(1, spec.totalTargetWords)) * 100))}%
          </span>
        </div>
        <ProgressBar
          value={
            isJobRunning && activeJob
              ? activeJob.progress
              : Math.min(100, Math.round((totalWords / Math.max(1, spec.totalTargetWords)) * 100))
          }
        />
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          {error}
        </div>
      )}

      {project.chapters.length === 0 ? (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
          <FileText className="w-8 h-8 text-[#c8a45d] mx-auto" />
          <div className="space-y-1 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-[#f4f2ec]">No Chapter Outline Yet</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Generate a {spec.chapterCount}-chapter structure (~{spec.wordsPerChapter} words per
              chapter) for your {project.durationMinutes}-minute documentary in {project.language}.
            </p>
          </div>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              disabled={isJobRunning}
              onClick={() => handleGenerateAll(true)}
              className="px-5 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] text-xs font-semibold"
            >
              Generate Outline &amp; All Chapters
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Chapter Selector Rail */}
          <div className="lg:col-span-4 bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#f4f2ec]">
                Chapters ({project.chapters.length})
              </span>
              <span className="text-zinc-500 font-mono-tabular">
                Target ~{spec.wordsPerChapter}w/ch
              </span>
            </div>
            <div className="divide-y divide-white/[0.06] max-h-[680px] overflow-y-auto">
              {project.chapters.map((ch) => {
                const active = selectedChapter?.index === ch.index;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => selectChapter(ch.index)}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                      active ? 'bg-[#c8a45d]/12' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-mono-tabular ${
                          active ? 'text-[#c8a45d] font-medium' : 'text-zinc-500'
                        }`}
                      >
                        Chapter {String(ch.index).padStart(2, '0')}
                      </span>
                      <StatusText status={ch.scriptStatus} />
                    </div>
                    <p className="text-sm font-medium text-[#f4f2ec] font-devanagari line-clamp-1">
                      {ch.title}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span className="truncate pr-2">{ch.englishTitle}</span>
                      <span className="font-mono-tabular shrink-0">{ch.wordCount} w</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Chapter Editor */}
          {selectedChapter && (
            <div className="lg:col-span-8 bg-[#121217] border border-white/[0.08] rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
                <div className="space-y-1 flex-1 min-w-[240px]">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    <span className="font-mono-tabular text-[#c8a45d]">
                      Chapter {selectedChapter.index} of {project.chapters.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedChapter.englishTitle}</span>
                    {selectedChapter.scriptProvider && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular text-zinc-300">
                          Written by {selectedChapter.scriptProvider}
                        </span>
                      </>
                    )}
                  </div>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => {
                      setDraftTitle(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full bg-transparent text-xl font-semibold text-[#f4f2ec] font-devanagari focus:outline-none border-b border-transparent focus:border-[#c8a45d] pb-0.5"
                  />
                  <p className="text-xs text-zinc-400 leading-relaxed">{selectedChapter.summary}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isJobRunning || busyAction !== null}
                    onClick={() => handleGenerateSingle(selectedChapter.index)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] disabled:opacity-50 text-xs font-medium text-zinc-200 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        selectedChapter.scriptStatus === 'generating' ? 'animate-spin' : ''
                      }`}
                    />
                    {selectedChapter.script ? 'Regenerate' : 'Generate Chapter'}
                  </button>

                  <button
                    type="button"
                    disabled={saving || !dirty}
                    onClick={handleSaveChapter}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-40 text-[#09090b] text-xs font-semibold whitespace-nowrap"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : savedNotice ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {savedNotice ? 'Saved' : 'Save Script'}
                  </button>
                </div>
              </div>

              {selectedChapter.scriptError && (
                <div className="p-3.5 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200">
                  <span className="font-medium">Generation failed:</span>{' '}
                  {selectedChapter.scriptError}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Spoken Narration Script ({project.language})</span>
                  <span className="font-mono-tabular">
                    {draftWordCount.toLocaleString()} words · target ~{selectedChapter.targetWords}w
                  </span>
                </div>
                <textarea
                  value={draftScript}
                  onChange={(e) => {
                    setDraftScript(e.target.value);
                    setDirty(true);
                  }}
                  rows={18}
                  placeholder="Click 'Generate Chapter' to write this chapter's narration script via Gemini, or write/paste your own narration text here..."
                  className="w-full p-4 rounded-lg bg-[#09090b] border border-white/[0.1] text-[#f4f2ec] font-devanagari text-[15px] leading-relaxed focus:outline-none focus:border-[#c8a45d] resize-y"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
