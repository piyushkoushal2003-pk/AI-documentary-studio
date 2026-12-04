import { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import {
  NARRATOR_VOICES,
  type DocumentaryProject,
  type JobState,
} from '../../shared/types';
import { api, formatDuration, mediaUrl, mp3DownloadUrl } from '../lib/api';
import { ProgressBar, StatusText } from '../components/StatusText';

interface VoiceStudioPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onJobStarted: (job: JobState) => void;
  onProjectUpdated: (project: DocumentaryProject) => void;
  onNavigate: (page: string) => void;
}

export function VoiceStudioPage({
  project,
  activeJob,
  onJobStarted,
  onProjectUpdated,
  onNavigate,
}: VoiceStudioPageProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const scriptedChapters = project.chapters.filter((c) => c.script.trim().length > 0);
  const completedAudio = project.chapters.filter(
    (c) => c.audioStatus === 'completed' && Boolean(c.audioFile)
  );
  const totalAudioSec = completedAudio.reduce((s, c) => s + (c.audioDurationSec || 0), 0);
  const isVoiceJobRunning =
    activeJob?.status === 'running' &&
    (activeJob.type === 'voice_all' || activeJob.type === 'voice_chapter');

  async function handleVoiceSettingChange(patch: {
    narratorVoice?: string;
    ttsModel?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  }) {
    if (!project) return;
    setError(null);
    try {
      const { project: updated } = await api.updateProject(project.id, patch);
      onProjectUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update voice settings.');
    }
  }

  async function handleGenerateAll() {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startVoiceAll(project.id, true);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start voice generation.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateChapter(chapterIndex: number) {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startChapterVoice(project.id, chapterIndex);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start chapter narration.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Stage 3 · Voice Studio</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {completedAudio.length}/{scriptedChapters.length} chapters narrated
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{formatDuration(totalAudioSec)} total audio</span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">
            Gemini TTS Narration Studio
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy || isVoiceJobRunning || scriptedChapters.length === 0}
            onClick={handleGenerateAll}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs whitespace-nowrap"
          >
            {isVoiceJobRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4 fill-current" />
            )}
            {completedAudio.length > 0 && completedAudio.length < scriptedChapters.length
              ? 'Resume Missing Narration'
              : 'Generate All Chapter Audio'}
          </button>

          {completedAudio.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('visuals')}
              className="px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap"
            >
              Proceed to Visual Storyboard
            </button>
          )}
        </div>
      </div>

      {/* Narrator Configuration Bar */}
      <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="space-y-2">
          <label htmlFor="voice-persona" className="block text-xs font-medium text-zinc-300">
            Narrator Voice Persona
          </label>
          <select
            id="voice-persona"
            value={project.narratorVoice}
            onChange={(e) => handleVoiceSettingChange({ narratorVoice: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-sm text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
          >
            {NARRATOR_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} ({v.id})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label htmlFor="tts-model" className="block text-xs font-medium text-zinc-300">
            Gemini TTS Model
          </label>
          <select
            id="tts-model"
            value={project.ttsModel}
            onChange={(e) =>
              handleVoiceSettingChange({
                ttsModel: e.target.value as 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts',
              })
            }
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-sm text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
          >
            <option value="gemini-3.8-flash-lite-tts">
              gemini-3.8-flash-lite-tts (Recommended · High-throughput narration)
            </option>
            <option value="gemini-3.8-flash-tts">
              gemini-3.8-flash-tts (Expressive voice design)
            </option>
          </select>
        </div>
      </div>

      {isVoiceJobRunning && activeJob && (
        <div className="bg-[#121217] border border-[#c8a45d]/40 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#f4f2ec] font-medium">{activeJob.currentStep}</span>
            <span className="font-mono-tabular text-[#c8a45d]">{activeJob.progress}%</span>
          </div>
          <ProgressBar value={activeJob.progress} />
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          {error}
        </div>
      )}

      {scriptedChapters.length === 0 ? (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
          <Mic className="w-8 h-8 text-[#c8a45d] mx-auto" />
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-[#f4f2ec]">No Chapter Scripts Ready</h2>
            <p className="text-xs text-zinc-400">
              Generate at least one chapter script in Stage 2 before synthesizing Gemini TTS audio.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('script')}
            className="px-4 py-2 rounded-lg bg-[#c8a45d] text-[#09090b] text-xs font-semibold"
          >
            Go to Script Editor
          </button>
        </div>
      ) : (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {project.chapters.map((ch) => {
            const hasScript = ch.script.trim().length > 0;
            const hasAudio = ch.audioStatus === 'completed' && Boolean(ch.audioFile);
            const wavSrc = ch.audioFile
              ? mediaUrl(project.id, 'audio', ch.audioFile, false, project.updatedAt)
              : null;

            return (
              <div key={ch.id} className="p-5 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-mono-tabular text-[#c8a45d]">
                        Chapter {String(ch.index).padStart(2, '0')}
                      </span>
                      <StatusText
                        status={ch.audioStatus}
                        labelOverride={
                          hasAudio && ch.audioDurationSec
                            ? `Ready · ${formatDuration(ch.audioDurationSec)}`
                            : undefined
                        }
                      />
                      <span className="text-zinc-500 font-mono-tabular">{ch.wordCount} words</span>
                    </div>
                    <h3 className="text-sm font-medium text-[#f4f2ec] font-devanagari">
                      {ch.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasAudio && ch.audioFile && (
                      <>
                        <a
                          href={mediaUrl(project.id, 'audio', ch.audioFile, true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-xs text-zinc-200 whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          WAV
                        </a>
                        <a
                          href={mp3DownloadUrl(project.id, ch.index)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-xs text-zinc-200 whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          MP3
                        </a>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={!hasScript || busy || isVoiceJobRunning}
                      onClick={() => handleGenerateChapter(ch.index)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#c8a45d]/15 hover:bg-[#c8a45d]/25 border border-[#c8a45d]/40 disabled:opacity-40 text-xs font-medium text-[#f4f2ec] whitespace-nowrap"
                    >
                      {ch.audioStatus === 'generating' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : hasAudio ? (
                        <RefreshCw className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      {hasAudio ? 'Regenerate Audio' : 'Generate Audio'}
                    </button>
                  </div>
                </div>

                {ch.audioError && (
                  <div className="p-3 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200">
                    <span className="font-medium">TTS Error:</span> {ch.audioError}
                  </div>
                )}

                {hasAudio && wavSrc && (
                  <div className="pt-1">
                    <audio
                      controls
                      preload="metadata"
                      src={wavSrc}
                      className="w-full h-10 accent-[#c8a45d]"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
