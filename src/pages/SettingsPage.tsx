import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  Lock,
  Network,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  DocumentaryProject,
  OmniRouteTestResult,
  RoutingMode,
  SystemCapabilities,
  VideoResolution,
} from '../../shared/types';
import { api } from '../lib/api';

interface SettingsPageProps {
  capabilities: SystemCapabilities | null;
  project: DocumentaryProject | null;
  onProjectUpdated: (project: DocumentaryProject) => void;
}

export function SettingsPage({
  capabilities,
  project,
  onProjectUpdated,
}: SettingsPageProps) {
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [testingOmni, setTestingOmni] = useState(false);
  const [omniResult, setOmniResult] = useState<OmniRouteTestResult | null>(null);

  async function updateActiveProject(
    patch: Partial<{
      resolution: VideoResolution;
      ttsModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
      routingMode: RoutingMode;
    }>
  ) {
    if (!project) return;
    setError(null);
    try {
      const { project: updated } = await api.updateProject(project.id, patch);
      onProjectUpdated(updated);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save project settings.');
    }
  }

  async function handleTestOmniRoute() {
    setTestingOmni(true);
    setOmniResult(null);
    try {
      const result = await api.testOmniRoute();
      setOmniResult(result);
    } catch (err) {
      setOmniResult({
        ok: false,
        latencyMs: 0,
        baseHost: capabilities?.omnirouteBaseHost || '',
        model: capabilities?.omnirouteModel || 'auto',
        availableModels: [],
        error: err instanceof Error ? err.message : 'OmniRoute connection test failed.',
      });
    } finally {
      setTestingOmni(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-8">
      <div className="space-y-1.5 border-b border-white/[0.08] pb-5">
        <p className="text-xs font-medium text-[#c8a45d]">
          Private Studio · OmniRoute · Environment
        </p>
        <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">Studio Settings</h1>
        <p className="text-xs text-zinc-400">
          Private owner access lock, OmniRoute multi-provider token routing, server capabilities,
          and rendering defaults.
        </p>
      </div>

      {/* Server Capabilities Readout (No API Key UI!) */}
      <div className="bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#c8a45d]" />
          <h2 className="text-sm font-semibold text-[#f4f2ec]">Server Runtime &amp; Security</h2>
        </div>
        <div className="divide-y divide-white/[0.06] text-xs">
          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-zinc-200 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#c8a45d]" />
                Private Single-Owner Lock
              </p>
              <p className="text-zinc-500">
                Every API route, project, and media stream requires your owner authentication.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400 whitespace-nowrap">
              <Check className="w-4 h-4" />
              {capabilities?.ownerLockSource === 'env'
                ? 'Active (STUDIO_ADMIN_PASSCODE)'
                : 'Active (Owner Password)'}
            </span>
          </div>

          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-zinc-200">Gemini Server-Side Secret</p>
              <p className="text-zinc-500">
                Powers Google Search grounded research, Gemini Hindi TTS voice narration, and hybrid
                script fallback.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${
                capabilities?.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {capabilities?.geminiConfigured ? (
                <>
                  <Check className="w-4 h-4" /> Configured on Server
                </>
              ) : (
                <>
                  <X className="w-4 h-4" /> Set in Settings &gt; Secrets
                </>
              )}
            </span>
          </div>

          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-zinc-200">FFmpeg Video Engine</p>
              <p className="text-zinc-500">
                H.264 video, AAC audio, Ken Burns motion filters, and master chapter concatenation.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 font-mono-tabular whitespace-nowrap ${
                capabilities?.ffmpegAvailable ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {capabilities?.ffmpegAvailable
                ? `Available (${capabilities.ffmpegVersion})`
                : 'Unavailable'}
            </span>
          </div>

          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-zinc-200">Devanagari Subtitle &amp; Title Fonts</p>
              <p className="text-zinc-500">
                Noto Sans Devanagari server font for crisp burned-in Hindi subtitles and title cards.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${
                capabilities?.devanagariFontAvailable ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {capabilities?.devanagariFontAvailable ? 'Installed' : 'Fallback Font'}
            </span>
          </div>

          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-zinc-200">Active Gemini Free-Tier Models</p>
              <p className="text-zinc-500">
                Selected to stay compatible with free-tier quotas and avoid paid video/GPU APIs.
              </p>
            </div>
            <span className="font-mono-tabular text-zinc-300 text-right">
              {capabilities?.defaultTextModel || 'gemini-4-hydrogen'} ·{' '}
              {capabilities?.defaultTtsModel || 'gemini-3.8-flash-lite-tts'}
            </span>
          </div>
        </div>
      </div>

      {/* OmniRoute Gateway Diagnostics */}
      <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#f4f2ec] flex items-center gap-2">
              <Network className="w-4 h-4 text-[#c8a45d]" />
              OmniRoute Token-Maximizing Gateway
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
              Offload normal text generation (chapter outlines, 6,750-word Hindi scripts, and
              storyboard planning) to your own OmniRoute instance so your Gemini quota stays free
              for Google Search grounding and Hindi TTS narration.
            </p>
          </div>
          <button
            type="button"
            disabled={testingOmni}
            onClick={() => void handleTestOmniRoute()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] disabled:opacity-50 text-xs font-medium text-zinc-200 whitespace-nowrap"
          >
            {testingOmni ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Test OmniRoute Connection
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#09090b] border border-white/[0.06]">
            <p className="text-zinc-500">Server Status</p>
            <p
              className={`font-medium mt-1 ${
                capabilities?.omnirouteConfigured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {capabilities?.omnirouteConfigured ? 'Configured' : 'Not Configured Yet'}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#09090b] border border-white/[0.06]">
            <p className="text-zinc-500">Gateway Host</p>
            <p className="font-mono-tabular text-zinc-200 mt-1 truncate">
              {capabilities?.omnirouteBaseHost || '—'}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#09090b] border border-white/[0.06]">
            <p className="text-zinc-500">Target Model / Combo</p>
            <p className="font-mono-tabular text-zinc-200 mt-1 truncate">
              {capabilities?.omnirouteModel || 'auto'}
            </p>
          </div>
        </div>

        {omniResult && (
          <div
            className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
              omniResult.ok
                ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                : 'bg-red-950/35 border-red-500/30 text-red-200'
            }`}
          >
            {omniResult.ok ? (
              <>
                <p className="font-medium">
                  Connected to {omniResult.baseHost} in {omniResult.latencyMs}ms (model:{' '}
                  <span className="font-mono-tabular">{omniResult.model}</span>).
                </p>
                {omniResult.availableModels.length > 0 && (
                  <p className="text-[11px] text-emerald-200/80 font-mono-tabular">
                    Available models: {omniResult.availableModels.slice(0, 8).join(', ')}
                    {omniResult.availableModels.length > 8
                      ? ` (+${omniResult.availableModels.length - 8} more)`
                      : ''}
                  </p>
                )}
              </>
            ) : (
              <p>{omniResult.error}</p>
            )}
          </div>
        )}

        <div className="p-3.5 rounded-lg bg-[#09090b] border border-white/[0.06] text-xs text-zinc-400 space-y-1.5">
          <p className="font-medium text-zinc-200">Server Environment Variables (Settings &gt; Secrets)</p>
          <p className="leading-relaxed">
            Secrets are stored strictly on the server and never entered in the browser UI. Add these
            in <strong className="text-zinc-200">Settings &gt; Secrets</strong>:
          </p>
          <ul className="font-mono-tabular text-[11px] text-zinc-300 space-y-1 pt-1">
            <li>OMNIROUTE_BASE_URL = https://your-omniroute-endpoint/v1</li>
            <li>OMNIROUTE_API_KEY = your-omniroute-api-key</li>
            <li>OMNIROUTE_MODEL = auto (or your OmniRoute combo / model ID)</li>
            <li>STUDIO_ADMIN_PASSCODE = optional custom owner passcode override</li>
          </ul>
        </div>
      </div>

      {/* Active Project Preferences */}
      {project && (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#f4f2ec]">
                Active Project Settings · {project.title}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Changes apply immediately to subsequent Script, Voice Studio, and FFmpeg Rendering
                runs.
              </p>
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                <Check className="w-3.5 h-3.5" /> Saved
              </span>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-950/35 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="set-routing" className="block text-xs font-medium text-zinc-300">
                AI Agent Routing Mode
              </label>
              <select
                id="set-routing"
                value={project.routingMode || 'hybrid'}
                onChange={(e) =>
                  void updateActiveProject({ routingMode: e.target.value as RoutingMode })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#09090b] border border-white/[0.12] text-xs text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
              >
                <option value="hybrid">Hybrid (OmniRoute + Gemini Fallback)</option>
                <option value="gemini_only">Gemini Direct Only</option>
                <option value="omniroute_only">OmniRoute Strict (Text)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-res" className="block text-xs font-medium text-zinc-300">
                Default Render Resolution
              </label>
              <select
                id="set-res"
                value={project.resolution}
                onChange={(e) =>
                  void updateActiveProject({ resolution: e.target.value as VideoResolution })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#09090b] border border-white/[0.12] text-xs text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
              >
                <option value="720p">720p HD (Free-tier default)</option>
                <option value="1080p">1080p Full HD (Higher CPU/RAM)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-tts" className="block text-xs font-medium text-zinc-300">
                TTS Narration Model
              </label>
              <select
                id="set-tts"
                value={project.ttsModel}
                onChange={(e) =>
                  void updateActiveProject({
                    ttsModel: e.target.value as
                      | 'gemini-3.8-flash-lite-tts'
                      | 'gemini-3.8-flash-tts',
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#09090b] border border-white/[0.12] text-xs text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
              >
                <option value="gemini-3.8-flash-lite-tts">gemini-3.8-flash-lite-tts</option>
                <option value="gemini-3.8-flash-tts">gemini-3.8-flash-tts</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Free-Tier & 50-Minute Production Guidance */}
      <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#f4f2ec]">
          50-Minute Production &amp; Free-Tier Best Practices
        </h2>
        <ul className="space-y-2 text-xs text-zinc-400 leading-relaxed list-disc pl-4">
          <li>
            Use <strong className="text-zinc-200">Hybrid Routing</strong> with OmniRoute configured
            in Secrets to offload all 11 chapter scripts and storyboard plans while reserving Gemini
            for Google Search research and Hindi TTS narration.
          </li>
          <li>
            Click <strong className="text-zinc-200">Run / Resume Full Pipeline (1–7)</strong> on the
            Dashboard for hands-free 50-minute generation. Polite pacing cooldowns run automatically
            between chapters, and any completed chapter is preserved on disk so you can resume
            instantly after any quota pause.
          </li>
          <li>
            720p is the default rendering resolution for fast, memory-safe encoding. Long chapters
            (&gt;2 minutes) automatically use faster H.264 presets, and you can merge selected
            chapters in batches or download chapters individually.
          </li>
        </ul>
      </div>
    </div>
  );
}
