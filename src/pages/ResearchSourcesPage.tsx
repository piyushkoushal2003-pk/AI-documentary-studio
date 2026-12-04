import { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type { DocumentaryProject, JobState } from '../../shared/types';
import { api, formatDateTime } from '../lib/api';
import { StatusText } from '../components/StatusText';

interface ResearchSourcesPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onJobStarted: (job: JobState) => void;
  onNavigate: (page: string) => void;
}

export function ResearchSourcesPage({
  project,
  activeJob,
  onJobStarted,
  onNavigate,
}: ResearchSourcesPageProps) {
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

  const isRunning =
    busy ||
    project.researchStatus === 'generating' ||
    (activeJob?.status === 'running' &&
      (activeJob.type === 'research' || activeJob.type === 'full_pipeline'));

  async function handleRunResearch() {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startResearch(project.id);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start research.');
    } finally {
      setBusy(false);
    }
  }

  const research = project.research;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Stage 1 · Research Dossier</span>
            <span aria-hidden="true">·</span>
            <StatusText status={project.researchStatus} />
            {research?.generatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {formatDateTime(research.generatedAt)}</span>
              </>
            )}
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">
            Historical Research &amp; Sources
          </h1>
          <p className="text-xs text-zinc-400">Topic: {project.topic}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={isRunning}
            onClick={handleRunResearch}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs transition-colors whitespace-nowrap"
          >
            {isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : research ? (
              <RefreshCw className="w-4 h-4" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            {isRunning ? 'Researching...' : research ? 'Refresh Research' : 'Run Gemini Research'}
          </button>
          {research && (
            <button
              type="button"
              onClick={() => onNavigate('script')}
              className="px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap"
            >
              Proceed to Script Editor
            </button>
          )}
        </div>
      </div>

      {(error || project.researchError) && (
        <div className="p-4 rounded-lg bg-red-950/35 border border-red-500/30 text-sm text-red-200 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Research Error</p>
            <p className="text-xs text-red-200/85 mt-1">{error || project.researchError}</p>
          </div>
        </div>
      )}

      {!research ? (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
          <Search className="w-8 h-8 text-[#c8a45d] mx-auto" />
          <div className="space-y-1 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-[#f4f2ec]">
              No Research Dossier Generated Yet
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Run Gemini Research with Google Search grounding to collect documented historical
              dates, verifiable source URLs, and a strict audit of disputed or unverified claims
              before scripting begins.
            </p>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={handleRunResearch}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Start Research Dossier
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Summary & Grounding Notice */}
          <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#f4f2ec]">Editorial Overview</h2>
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                <Globe className="w-3.5 h-3.5 text-[#c8a45d]" />
                {research.groundedWithSearch
                  ? `Grounded with Google Search (${research.sources.length} external sources)`
                  : 'Generated via Gemini historical knowledge (Google Search grounding unavailable for this request)'}
              </span>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">{research.summary}</p>
          </div>

          {/* Disputed & Unverified Claims — Explicitly Separated */}
          <div className="bg-[#121217] border border-amber-500/25 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-[#f4f2ec]">
                  Disputed &amp; Unverified Claims
                </h2>
              </div>
              <span className="text-xs text-amber-300/80">
                Must be framed as contested in narration
              </span>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {research.disputedClaims.map((item, idx) => (
                <div key={idx} className="p-5 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-amber-400">{item.status}</span>
                    <span aria-hidden="true" className="text-zinc-600">
                      ·
                    </span>
                    <span className="text-sm font-medium text-[#f4f2ec]">{item.claim}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.perspectives}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Two-column: Chronological Timeline + Documented Facts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#c8a45d]" />
                <h2 className="text-sm font-semibold text-[#f4f2ec]">
                  Historical Timeline ({research.timeline.length})
                </h2>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {research.timeline.map((ev, idx) => (
                  <div key={idx} className="p-4 space-y-1">
                    <div className="text-xs font-mono-tabular text-[#c8a45d]">{ev.date}</div>
                    <div className="text-sm font-medium text-[#f4f2ec]">{ev.event}</div>
                    <p className="text-xs text-zinc-400 leading-relaxed">{ev.significance}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.08]">
                <h2 className="text-sm font-semibold text-[#f4f2ec]">
                  Documented Facts &amp; References ({research.facts.length})
                </h2>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {research.facts.map((fact, idx) => (
                  <div key={idx} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      {fact.date && (
                        <>
                          <span className="font-mono-tabular text-[#c8a45d]">{fact.date}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{fact.confidence}</span>
                      {fact.sourceTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-zinc-400">{fact.sourceTitle}</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-zinc-200 leading-relaxed">{fact.fact}</p>
                    {fact.sourceUrl && /^https?:\/\//i.test(fact.sourceUrl) && (
                      <a
                        href={fact.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#c8a45d] hover:underline"
                      >
                        Verify reference
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Grounded External Source URLs */}
          <div className="bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#f4f2ec]">
                Grounded Web Sources ({research.sources.length})
              </h2>
              <span className="text-xs text-zinc-500">
                Extracted directly from Google Search grounding metadata
              </span>
            </div>
            {research.sources.length === 0 ? (
              <div className="p-6 text-xs text-zinc-500">
                No external grounding URLs were returned for this query. The studio never fabricates
                placeholder links.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {research.sources.map((src, idx) => (
                  <a
                    key={idx}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-[#f4f2ec] truncate">{src.title}</p>
                      <p className="text-xs text-zinc-500 truncate font-mono-tabular">
                        {src.domain || src.url}
                      </p>
                    </div>
                    <ExternalLink className="w-4 h-4 text-zinc-500 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
