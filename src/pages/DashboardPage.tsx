import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Mic,
  Play,
  Plus,
  Search,
  Subtitles,
  XCircle,
} from 'lucide-react';
import type { DocumentaryProject, JobState } from '../../shared/types';
import { formatBytes, formatDuration, mediaUrl } from '../lib/api';
import { ProgressBar, StatusText } from '../components/StatusText';

interface DashboardPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onNavigate: (page: string) => void;
  onCancelJob: (jobId: string) => void;
  onQuickAction: (
    action: 'research' | 'scripts' | 'voice' | 'visuals' | 'subtitles' | 'render' | 'full_end_to_end'
  ) => void;
}

export function DashboardPage({
  project,
  activeJob,
  onNavigate,
  onCancelJob,
  onQuickAction,
}: DashboardPageProps) {
  const [selectedPreview, setSelectedPreview] = useState<'master' | number>('master');
  const [logsOpen, setLogsOpen] = useState(false);

  if (!project) {
    return (
      <div className="max-w-4xl mx-auto py-12 space-y-8">
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-[#c8a45d]/10 border border-[#c8a45d]/30 flex items-center justify-center mx-auto">
            <Film className="w-7 h-7 text-[#c8a45d]" />
          </div>
          <div className="space-y-2 max-w-xl mx-auto">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f4f2ec]">
              AI Documentary Studio
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Produce full-length historical documentaries from grounded research and chapter-wise
              Hindi scripts to Gemini narration, Wikimedia archival storyboards, SRT subtitles, and
              rendered H.264 MP4 video.
            </p>
          </div>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('create')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] font-semibold text-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              Create New Documentary
            </button>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-zinc-200 font-medium text-sm transition-colors"
            >
              Browse Saved Projects
            </button>
          </div>
        </div>
      </div>
    );
  }

  const totalChapters = project.chapters.length;
  const scriptsDone = project.chapters.filter((c) => c.scriptStatus === 'completed').length;
  const totalWords = project.chapters.reduce((s, c) => s + (c.wordCount || 0), 0);
  const targetWords = project.chapters.reduce((s, c) => s + (c.targetWords || 0), 0);
  const audioDone = project.chapters.filter((c) => c.audioStatus === 'completed').length;
  const totalAudioSec = project.chapters.reduce((s, c) => s + (c.audioDurationSec || 0), 0);
  const visualsDone = project.chapters.filter((c) => c.visualsStatus === 'completed').length;
  const subtitlesDone = project.chapters.filter((c) => c.subtitleStatus === 'completed').length;
  const rendersDone = project.chapters.filter((c) => c.renderStatus === 'completed').length;
  const renderedChapters = project.chapters.filter(
    (c) => c.renderStatus === 'completed' && c.videoFile
  );

  // Determine which actual MP4 file to load in the cinema preview monitor
  const hasMasterVideo =
    project.finalRender?.status === 'completed' && Boolean(project.finalRender.videoFile);
  let activeVideoUrl: string | null = null;
  let activeVideoDownloadUrl: string | null = null;
  let activeVideoLabel = '';
  let activeVideoMeta = '';

  if (selectedPreview === 'master' && hasMasterVideo && project.finalRender.videoFile) {
    activeVideoUrl = mediaUrl(project.id, 'renders', project.finalRender.videoFile);
    activeVideoDownloadUrl = mediaUrl(project.id, 'renders', project.finalRender.videoFile, true);
    activeVideoLabel = 'Master Documentary MP4';
    activeVideoMeta = `${project.finalRender.mergedChapters.length} chapters · ${formatBytes(
      project.finalRender.videoSizeBytes
    )}`;
  } else {
    const ch =
      typeof selectedPreview === 'number'
        ? renderedChapters.find((c) => c.index === selectedPreview)
        : renderedChapters[0];
    if (ch && ch.videoFile) {
      activeVideoUrl = mediaUrl(project.id, 'renders', ch.videoFile);
      activeVideoDownloadUrl = mediaUrl(project.id, 'renders', ch.videoFile, true);
      activeVideoLabel = `Chapter ${ch.index}: ${ch.title}`;
      activeVideoMeta = `${ch.videoResolution || project.resolution} · ${formatDuration(
        ch.audioDurationSec
      )} · ${formatBytes(ch.videoSizeBytes)}`;
    }
  }

  const stages = [
    {
      num: '01',
      name: 'Research & Sources',
      page: 'research',
      icon: Search,
      status: project.researchStatus,
      detail: project.research
        ? `${project.research.facts.length} facts · ${project.research.disputedClaims.length} disputed · ${project.research.sources.length} sources`
        : 'Historical facts, timeline & grounding URLs',
      actionLabel: project.research ? 'Open Dossier' : 'Run Research',
      onAction: () => (project.research ? onNavigate('research') : onQuickAction('research')),
    },
    {
      num: '02',
      name: 'Chapter Scripts',
      page: 'script',
      icon: FileText,
      status:
        totalChapters > 0 && scriptsDone === totalChapters
          ? ('completed' as const)
          : project.chapters.some((c) => c.scriptStatus === 'generating')
            ? ('generating' as const)
            : project.chapters.some((c) => c.scriptStatus === 'failed')
              ? ('failed' as const)
              : ('idle' as const),
      detail:
        totalChapters > 0
          ? `${scriptsDone}/${totalChapters} chapters · ${totalWords.toLocaleString()} / ${targetWords.toLocaleString()} words`
          : `Target ~${project.durationMinutes} min chapter-wise script`,
      actionLabel: scriptsDone < totalChapters || totalChapters === 0 ? 'Generate / Resume' : 'Edit Scripts',
      onAction: () =>
        scriptsDone < totalChapters || totalChapters === 0
          ? onQuickAction('scripts')
          : onNavigate('script'),
    },
    {
      num: '03',
      name: 'Voice Narration',
      page: 'voice',
      icon: Mic,
      status:
        totalChapters > 0 && audioDone === totalChapters
          ? ('completed' as const)
          : project.chapters.some((c) => c.audioStatus === 'generating')
            ? ('generating' as const)
            : project.chapters.some((c) => c.audioStatus === 'failed')
              ? ('failed' as const)
              : ('idle' as const),
      detail:
        audioDone > 0
          ? `${audioDone}/${totalChapters} chapters · ${formatDuration(totalAudioSec)} recorded`
          : `Gemini TTS · ${project.narratorVoice}`,
      actionLabel: audioDone < scriptsDone ? 'Generate Audio' : 'Voice Studio',
      onAction: () => (audioDone < scriptsDone && scriptsDone > 0 ? onQuickAction('voice') : onNavigate('voice')),
    },
    {
      num: '04',
      name: 'Visual Storyboard',
      page: 'visuals',
      icon: ImageIcon,
      status:
        totalChapters > 0 && visualsDone === totalChapters
          ? ('completed' as const)
          : project.chapters.some((c) => c.visualsStatus === 'generating')
            ? ('generating' as const)
            : project.chapters.some((c) => c.visualsStatus === 'failed')
              ? ('failed' as const)
              : ('idle' as const),
      detail:
        visualsDone > 0
          ? `${visualsDone}/${totalChapters} chapters · Wikimedia Commons & title cards`
          : 'Archival photographs, licenses & pan/zoom',
      actionLabel: visualsDone < scriptsDone ? 'Build Storyboards' : 'Edit Visuals',
      onAction: () =>
        visualsDone < scriptsDone && scriptsDone > 0 ? onQuickAction('visuals') : onNavigate('visuals'),
    },
    {
      num: '05',
      name: 'Hindi Subtitles (SRT)',
      page: 'subtitles',
      icon: Subtitles,
      status:
        totalChapters > 0 && subtitlesDone === totalChapters
          ? ('completed' as const)
          : project.chapters.some((c) => c.subtitleStatus === 'failed')
            ? ('failed' as const)
            : ('idle' as const),
      detail:
        subtitlesDone > 0
          ? `${subtitlesDone}/${totalChapters} chapters · SRT files saved`
          : 'Timed Devanagari captions & SRT export',
      actionLabel: subtitlesDone < scriptsDone ? 'Generate SRT' : 'Edit Subtitles',
      onAction: () =>
        subtitlesDone < scriptsDone && scriptsDone > 0
          ? onQuickAction('subtitles')
          : onNavigate('subtitles'),
    },
    {
      num: '06–07',
      name: 'Music & MP4 Rendering',
      page: 'render',
      icon: Film,
      status:
        totalChapters > 0 && rendersDone === totalChapters
          ? ('completed' as const)
          : project.chapters.some((c) => c.renderStatus === 'rendering')
            ? ('rendering' as const)
            : project.chapters.some((c) => c.renderStatus === 'failed')
              ? ('failed' as const)
              : ('idle' as const),
      detail:
        rendersDone > 0
          ? `${rendersDone}/${totalChapters} chapters rendered · ${project.resolution} H.264/AAC`
          : `FFmpeg chapter-wise MP4 (${project.resolution})`,
      actionLabel: rendersDone < audioDone ? 'Render MP4' : 'Render Studio',
      onAction: () =>
        rendersDone < audioDone && audioDone > 0 ? onQuickAction('render') : onNavigate('render'),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Project Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Active Production</span>
            <span aria-hidden="true">·</span>
            <span>{project.language}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{project.durationMinutes} min target</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{project.resolution}</span>
            <span aria-hidden="true">·</span>
            <span>{project.style}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-zinc-300">
              {project.routingMode === 'omniroute_only'
                ? 'OmniRoute Strict'
                : project.routingMode === 'gemini_only'
                  ? 'Gemini Direct'
                  : 'Hybrid Routing'}
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f4f2ec] tracking-tight truncate">
            {project.title}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={activeJob?.status === 'running'}
            onClick={() => onQuickAction('full_end_to_end')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-45 text-[#09090b] font-semibold text-xs transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {totalChapters > 0
              ? 'Resume Full Pipeline (1–7)'
              : `Run Full ${project.durationMinutes}-Min Pipeline (1–7)`}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('render')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-zinc-200 font-medium text-xs transition-colors whitespace-nowrap"
          >
            <Film className="w-4 h-4" />
            Render Studio
          </button>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-zinc-200 font-medium text-xs transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Project
          </button>
        </div>
      </div>

      {/* Live Background Job Banner (only shown when a real server job is active or just failed) */}
      {activeJob && (activeJob.status === 'running' || activeJob.status === 'failed') && (
        <div
          className={`p-5 rounded-xl border space-y-3 ${
            activeJob.status === 'failed'
              ? 'bg-red-950/25 border-red-500/30'
              : 'bg-[#121217] border-[#c8a45d]/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-3">
                <StatusText status={activeJob.status} />
                <span className="text-sm font-medium text-[#f4f2ec]">{activeJob.currentStep}</span>
              </div>
              {activeJob.error && <p className="text-xs text-red-300 mt-1">{activeJob.error}</p>}
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono-tabular text-zinc-300">
                {activeJob.completedItems}/{activeJob.totalItems} · {activeJob.progress}%
              </span>
              {activeJob.logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLogsOpen((o) => !o)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-white/[0.08] text-xs text-zinc-300"
                >
                  Activity ({activeJob.logs.length})
                  {logsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              {activeJob.status === 'running' && (
                <button
                  type="button"
                  onClick={() => onCancelJob(activeJob.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-white/[0.1] text-xs text-zinc-300"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
            </div>
          </div>
          {activeJob.status === 'running' && <ProgressBar value={activeJob.progress} />}
          {logsOpen && activeJob.logs.length > 0 && (
            <div className="mt-2 max-h-48 overflow-y-auto rounded-lg bg-[#09090b] border border-white/[0.08] p-3 space-y-1 font-mono-tabular text-[11px]">
              {activeJob.logs
                .slice(-20)
                .reverse()
                .map((entry, i) => (
                  <div
                    key={`${entry.time}_${i}`}
                    className={`flex items-start gap-2 ${
                      entry.level === 'error'
                        ? 'text-red-300'
                        : entry.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-zinc-400'
                    }`}
                  >
                    <span className="text-zinc-600 shrink-0">
                      {new Date(entry.time).toLocaleTimeString()}
                    </span>
                    <span className="break-words">{entry.message}</span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Main Split: Cinema Video Preview Monitor + Pipeline Metrics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Cinema Preview Monitor */}
        <div className="xl:col-span-7 bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-[#f4f2ec]">Video Preview Monitor</h2>
              <p className="text-xs text-zinc-400">
                {activeVideoUrl ? `${activeVideoLabel} · ${activeVideoMeta}` : 'No rendered MP4 chapter yet'}
              </p>
            </div>
            {renderedChapters.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Select rendered video preview"
                  value={
                    selectedPreview === 'master' && hasMasterVideo
                      ? 'master'
                      : String(
                          typeof selectedPreview === 'number' &&
                            renderedChapters.some((c) => c.index === selectedPreview)
                            ? selectedPreview
                            : renderedChapters[0].index
                        )
                  }
                  onChange={(e) =>
                    setSelectedPreview(
                      e.target.value === 'master' ? 'master' : Number(e.target.value)
                    )
                  }
                  className="px-2.5 py-1.5 rounded-md bg-[#09090b] border border-white/[0.12] text-xs text-zinc-200 focus:outline-none focus:border-[#c8a45d]"
                >
                  {hasMasterVideo && <option value="master">Master Full Documentary</option>}
                  {renderedChapters.map((c) => (
                    <option key={c.index} value={String(c.index)}>
                      Chapter {c.index} ({c.videoResolution || project.resolution})
                    </option>
                  ))}
                </select>
                {activeVideoDownloadUrl && (
                  <a
                    href={activeVideoDownloadUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] text-xs text-zinc-200 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    MP4
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="aspect-video bg-[#070709] relative flex items-center justify-center">
            {activeVideoUrl ? (
              <video
                key={activeVideoUrl}
                src={activeVideoUrl}
                controls
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <div className="text-center px-8 py-10 max-w-md space-y-4">
                <div className="w-12 h-12 rounded-full border border-[#c8a45d]/30 bg-[#c8a45d]/10 flex items-center justify-center mx-auto">
                  <Film className="w-5 h-5 text-[#c8a45d]" />
                </div>
                <div className="space-y-1.5">
                  <p className="font-display text-xl text-[#f4f2ec]">Preview Monitor Standby</p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Complete a chapter&apos;s script, voice narration, and FFmpeg render to stream
                    and download the genuine H.264 MP4 video right here.
                  </p>
                </div>
                <div className="flex justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate(totalChapters === 0 ? 'research' : 'script')}
                    className="px-4 py-2 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] text-xs font-semibold transition-colors"
                  >
                    {totalChapters === 0 ? 'Start Stage 1: Research' : 'Continue Production'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Honest Production Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] border-t border-white/[0.08] bg-[#0e0e12]">
            <div className="p-4">
              <p className="text-xs text-zinc-500">Script Words</p>
              <p className="text-lg font-mono-tabular font-semibold text-[#f4f2ec] mt-1">
                {totalWords.toLocaleString()}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-zinc-500">Chapters Scripted</p>
              <p className="text-lg font-mono-tabular font-semibold text-[#f4f2ec] mt-1">
                {scriptsDone}/{totalChapters || '—'}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-zinc-500">Audio Recorded</p>
              <p className="text-lg font-mono-tabular font-semibold text-[#f4f2ec] mt-1">
                {formatDuration(totalAudioSec)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-zinc-500">Chapters Rendered</p>
              <p className="text-lg font-mono-tabular font-semibold text-[#f4f2ec] mt-1">
                {rendersDone}/{totalChapters || '—'}
              </p>
            </div>
          </div>
        </div>

        {/* 7-Stage Pipeline Checklist */}
        <div className="xl:col-span-5 bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#f4f2ec]">Production Pipeline</h2>
            <span className="text-xs text-zinc-500">Stages 1 – 7</span>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {stages.map((stage) => {
              const Icon = stage.icon;
              return (
                <div
                  key={stage.num}
                  className="p-4 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#09090b] border border-white/[0.08] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4 text-[#c8a45d]" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onNavigate(stage.page)}
                          className="text-sm font-medium text-[#f4f2ec] hover:text-[#c8a45d] transition-colors text-left"
                        >
                          {stage.num}. {stage.name}
                        </button>
                        <StatusText status={stage.status} />
                      </div>
                      <p className="text-xs text-zinc-400 truncate">{stage.detail}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeJob?.status === 'running') {
                        onNavigate(stage.page);
                      } else {
                        stage.onAction();
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-xs font-medium text-zinc-200 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {activeJob?.status === 'running' ? 'View Stage' : stage.actionLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chapter Progress Matrix */}
      {project.chapters.length > 0 && (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#f4f2ec]">Chapter Status Matrix</h2>
              <p className="text-xs text-zinc-500">
                Each chapter is persisted independently on the server for safe editing and resuming.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('script')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#c8a45d] hover:text-[#dfc07f]"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Open Script Editor
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-zinc-500 bg-[#0e0e12]">
                  <th className="py-3 px-4 font-medium">Chapter</th>
                  <th className="py-3 px-4 font-medium text-right">Words</th>
                  <th className="py-3 px-4 font-medium">Script</th>
                  <th className="py-3 px-4 font-medium">Voice</th>
                  <th className="py-3 px-4 font-medium">Visuals</th>
                  <th className="py-3 px-4 font-medium">Subtitles</th>
                  <th className="py-3 px-4 font-medium">MP4 Render</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {project.chapters.map((ch) => (
                  <tr key={ch.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#f4f2ec] font-devanagari">
                        {String(ch.index).padStart(2, '0')}. {ch.title}
                      </div>
                      <div className="text-zinc-500 text-[11px]">{ch.englishTitle}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-zinc-300">
                      {ch.wordCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={ch.scriptStatus} />
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        status={ch.audioStatus}
                        labelOverride={
                          ch.audioStatus === 'completed' && ch.audioDurationSec
                            ? formatDuration(ch.audioDurationSec)
                            : undefined
                        }
                      />
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        status={ch.visualsStatus}
                        labelOverride={
                          ch.visuals.length > 0 ? `${ch.visuals.length} scenes` : undefined
                        }
                      />
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        status={ch.subtitleStatus}
                        labelOverride={
                          ch.subtitles.length > 0 ? `${ch.subtitles.length} cues` : undefined
                        }
                      />
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        status={ch.renderStatus}
                        labelOverride={
                          ch.renderStatus === 'rendering'
                            ? `${ch.renderProgress}%`
                            : ch.renderStatus === 'completed'
                              ? formatBytes(ch.videoSizeBytes)
                              : undefined
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
