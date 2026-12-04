import { useState } from 'react';
import { AlertTriangle, Clapperboard, Loader2, Play, Sparkles } from 'lucide-react';
import {
  DOCUMENTARY_STYLES,
  NARRATOR_VOICES,
  SUPPORTED_LANGUAGES,
  getTargetChapterSpec,
  type DocumentaryProject,
  type JobState,
  type RoutingMode,
  type SystemCapabilities,
  type VideoResolution,
} from '../../shared/types';
import { api } from '../lib/api';

interface CreateDocumentaryPageProps {
  capabilities: SystemCapabilities | null;
  onProjectCreated: (project: DocumentaryProject, job: JobState | null, nextPage: string) => void;
}

const DURATION_PRESETS = [3, 5, 10, 20, 30, 50, 60];

export function CreateDocumentaryPage({
  capabilities,
  onProjectCreated,
}: CreateDocumentaryPageProps) {
  const [topic, setTopic] = useState('The Mystery of Subhas Chandra Bose');
  const [language, setLanguage] = useState<string>('Hindi (Devanagari)');
  const [durationMinutes, setDurationMinutes] = useState<number>(50);
  const [narratorVoice, setNarratorVoice] = useState<string>('Charon');
  const [resolution, setResolution] = useState<VideoResolution>('720p');
  const [style, setStyle] = useState<string>('Cinematic historical documentary');
  const [routingMode, setRoutingMode] = useState<RoutingMode>('hybrid');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spec = getTargetChapterSpec(durationMinutes);
  const selectedVoice = NARRATOR_VOICES.find((v) => v.id === narratorVoice) || NARRATOR_VOICES[0];

  async function handleCreate(autoStart: boolean) {
    if (topic.trim().length < 3) {
      setError('Please enter a documentary topic of at least 3 characters.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { project, job } = await api.createProject({
        topic: topic.trim(),
        language,
        durationMinutes,
        narratorVoice,
        resolution,
        style,
        routingMode,
        ttsModel: 'gemini-3.8-flash-lite-tts',
        autoStart,
      });
      onProjectCreated(project, job, autoStart ? 'script' : 'dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="space-y-2 border-b border-white/[0.08] pb-6">
        <p className="text-xs font-medium text-[#c8a45d] tracking-wide">New Production</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f4f2ec] tracking-tight text-balance">
          Configure Documentary Production
        </h1>
        <p className="text-sm text-zinc-400 max-w-2xl leading-relaxed">
          Define your subject, target runtime, Hindi Devanagari narration persona, and rendering
          profile. The studio builds chapter-by-chapter so long-form documentaries can be edited,
          resumed, and downloaded cleanly.
        </p>
      </div>

      {capabilities && !capabilities.geminiConfigured && (
        <div className="p-4 rounded-lg bg-amber-950/30 border border-amber-500/30 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-200/90 space-y-1">
            <p className="font-medium text-amber-200">Gemini API Key Not Detected on Server</p>
            <p className="text-xs text-amber-200/75 leading-relaxed">
              You can create and organize projects now, and configure your server{' '}
              <span className="font-mono-tabular">GEMINI_API_KEY</span> in Settings &gt; Secrets to
              run live Research, Scriptwriting, and Voice Generation.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-red-950/40 border border-red-500/30 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Main Form */}
        <div className="lg:col-span-2 space-y-6 bg-[#121217] border border-white/[0.08] rounded-xl p-6">
          {/* 1. Topic Input */}
          <div className="space-y-2">
            <label htmlFor="doc-topic" className="block text-sm font-medium text-zinc-200">
              Documentary Topic
            </label>
            <input
              id="doc-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g., The Mystery of Subhas Chandra Bose"
              className="w-full px-4 py-3 rounded-lg bg-[#09090b] border border-white/[0.12] text-[#f4f2ec] placeholder:text-zinc-600 focus:outline-none focus:border-[#c8a45d] transition-colors text-base"
            />
            <p className="text-xs text-zinc-500">
              Used for Google Search grounded historical research, chapter outlining, and Wikimedia
              Commons archival photography queries.
            </p>
          </div>

          {/* 2. Language & 6. Style */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label htmlFor="doc-lang" className="block text-sm font-medium text-zinc-200">
                Narration & Subtitle Language
              </label>
              <select
                id="doc-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d] text-sm"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label htmlFor="doc-style" className="block text-sm font-medium text-zinc-200">
                Documentary Style
              </label>
              <select
                id="doc-style"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d] text-sm"
              >
                {DOCUMENTARY_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Documentary Duration */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label className="text-sm font-medium text-zinc-200">Documentary Duration</label>
              <span className="text-xs font-mono-tabular text-[#c8a45d]">
                {durationMinutes} min · {spec.chapterCount} chapters · ~
                {spec.totalTargetWords.toLocaleString()} words
              </span>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              {DURATION_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setDurationMinutes(mins)}
                  className={`py-2 px-3 rounded-lg text-xs font-mono-tabular transition-colors border whitespace-nowrap ${
                    durationMinutes === mins
                      ? 'bg-[#c8a45d]/15 border-[#c8a45d] text-[#f4f2ec] font-medium'
                      : 'bg-[#09090b] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                  }`}
                >
                  {mins} min
                </button>
              ))}
            </div>
            <p className="text-xs text-zinc-500">
              A 50-minute Hindi documentary divides into 11 chapters (~615 words each, ~6,750 words
              total) generated individually to avoid truncation. Tip: Choose 5 or 10 min for quick
              end-to-end render tests on free-tier quotas.
            </p>
          </div>

          {/* 4. Narrator Voice Selection */}
          <div className="space-y-2.5">
            <label htmlFor="doc-voice" className="block text-sm font-medium text-zinc-200">
              Narrator Voice
            </label>
            <select
              id="doc-voice"
              value={narratorVoice}
              onChange={(e) => setNarratorVoice(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d] text-sm"
            >
              {NARRATOR_VOICES.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label} ({voice.id})
                </option>
              ))}
            </select>
            <p className="text-xs text-zinc-400">{selectedVoice.persona}</p>
          </div>

          {/* 5. Video Resolution */}
          <div className="space-y-2.5">
            <label className="block text-sm font-medium text-zinc-200">
              Video Rendering Resolution
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setResolution('720p')}
                className={`p-3.5 rounded-lg border text-left transition-colors ${
                  resolution === '720p'
                    ? 'bg-[#c8a45d]/12 border-[#c8a45d]'
                    : 'bg-[#09090b] border-white/[0.08] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[#f4f2ec]">720p HD (1280×720)</span>
                  <span className="text-xs text-[#c8a45d] font-medium">Default</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Recommended for hosted free-tier FFmpeg rendering speed, lower memory use, and
                  fast chapter MP4 downloads.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setResolution('1080p')}
                className={`p-3.5 rounded-lg border text-left transition-colors ${
                  resolution === '1080p'
                    ? 'bg-[#c8a45d]/12 border-[#c8a45d]'
                    : 'bg-[#09090b] border-white/[0.08] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[#f4f2ec]">1080p Full HD (1920×1080)</span>
                  <span className="text-xs text-zinc-400">Higher CPU</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Crisper archival photo detail and typography. Takes ~2× longer per chapter; render
                  chapter-wise to keep server load steady.
                </p>
              </button>
            </div>
          </div>

          {/* AI Agent Routing (OmniRoute + Gemini Hybrid) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="doc-routing" className="block text-sm font-medium text-zinc-200">
                AI Agent Routing (Token Optimization)
              </label>
              <span
                className={`text-xs font-mono-tabular ${
                  capabilities?.omnirouteConfigured ? 'text-emerald-400' : 'text-zinc-500'
                }`}
              >
                {capabilities?.omnirouteConfigured
                  ? `OmniRoute Ready (${capabilities.omnirouteModel})`
                  : 'OmniRoute Not Set · Uses Gemini Fallback'}
              </span>
            </div>
            <select
              id="doc-routing"
              value={routingMode}
              onChange={(e) => setRoutingMode(e.target.value as RoutingMode)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d] text-sm"
            >
              <option value="hybrid">
                Hybrid (Recommended) — OmniRoute for Scripts/Outlines/Storyboards + Gemini for Research &amp; Voice
              </option>
              <option value="gemini_only">
                Gemini Direct — Run all stages directly on Gemini API
              </option>
              <option value="omniroute_only">
                OmniRoute Strict (Text) — Require OmniRoute for Outlines/Scripts/Storyboards
              </option>
            </select>
            <p className="text-xs text-zinc-500">
              Hybrid mode offloads heavy 50-minute Hindi chapter scripting (~6,750 words) to your
              OmniRoute gateway to maximize tokens while preserving Gemini for Google Search
              grounding and Hindi TTS voice narration.
            </p>
          </div>

          {/* 7. Generate Documentary CTA */}
          <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCreate(true)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-sm transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              Generate Documentary
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCreate(false)}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.10] disabled:opacity-50 text-zinc-200 font-medium text-sm transition-colors whitespace-nowrap"
            >
              <Clapperboard className="w-4 h-4" />
              Create Project &amp; Run Manually
            </button>
          </div>
        </div>

        {/* Production Plan & Free-Tier Guardrails Sidebar */}
        <div className="space-y-5">
          <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#f4f2ec]">Production Blueprint</h2>
            <dl className="space-y-3 text-xs">
              <div className="flex justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                <dt className="text-zinc-500">Target Chapters</dt>
                <dd className="font-mono-tabular text-zinc-200">{spec.chapterCount} chapters</dd>
              </div>
              <div className="flex justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                <dt className="text-zinc-500">Script Volume</dt>
                <dd className="font-mono-tabular text-zinc-200">
                  ~{spec.totalTargetWords.toLocaleString()} words ({spec.wordsPerChapter}/ch)
                </dd>
              </div>
              <div className="flex justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                <dt className="text-zinc-500">Text Agent Routing</dt>
                <dd className="font-mono-tabular text-zinc-200">
                  {routingMode === 'hybrid'
                    ? capabilities?.omnirouteConfigured
                      ? `OmniRoute → Gemini`
                      : 'Hybrid (Gemini active)'
                    : routingMode === 'omniroute_only'
                      ? 'OmniRoute Strict'
                      : 'Gemini Direct'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                <dt className="text-zinc-500">Research &amp; Voice</dt>
                <dd className="font-mono-tabular text-zinc-200">Gemini Search + TTS</dd>
              </div>
              <div className="flex justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                <dt className="text-zinc-500">Archival Photography</dt>
                <dd className="text-zinc-200">Wikimedia Commons</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Video Encoder</dt>
                <dd className="font-mono-tabular text-zinc-200">FFmpeg H.264 / AAC</dd>
              </div>
            </dl>
          </div>

          <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[#c8a45d]">
              <Sparkles className="w-4 h-4" />
              Free-Tier &amp; Accuracy Safeguards
            </div>
            <ul className="space-y-2 text-xs text-zinc-400 leading-relaxed">
              <li>
                Uses free-tier compatible Gemini models and Wikimedia Commons open-license archives.
                No paid video generation or GPU APIs are called.
              </li>
              <li>
                Every chapter is saved to server storage immediately after completion. If rate
                limits pause generation, click Resume to pick up from the exact next chapter.
              </li>
              <li>
                Historical claims are separated into Verified Facts vs. Disputed/Unverified Claims,
                and title cards are never misrepresented as archival photographs.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
