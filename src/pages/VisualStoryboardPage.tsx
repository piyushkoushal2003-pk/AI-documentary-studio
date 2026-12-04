import { useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Loader2,
  Map,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Type as TypeIcon,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentaryProject,
  JobState,
  MotionEffect,
  VisualScene,
  WikimediaSearchResult,
} from '../../shared/types';
import { api, signedAssetUrl } from '../lib/api';
import { StatusText } from '../components/StatusText';

interface VisualStoryboardPageProps {
  project: DocumentaryProject | null;
  activeJob: JobState | null;
  onJobStarted: (job: JobState) => void;
  onRefreshProject: () => Promise<void>;
  onNavigate: (page: string) => void;
}

const MOTION_OPTIONS: { value: MotionEffect; label: string }[] = [
  { value: 'zoom_in', label: 'Slow Zoom In' },
  { value: 'zoom_out', label: 'Slow Zoom Out' },
  { value: 'pan_left', label: 'Slow Pan Left' },
  { value: 'pan_right', label: 'Slow Pan Right' },
  { value: 'static', label: 'Static Frame' },
];

export function VisualStoryboardPage({
  project,
  activeJob,
  onJobStarted,
  onRefreshProject,
  onNavigate,
}: VisualStoryboardPageProps) {
  const [selectedChapterIdx, setSelectedChapterIdx] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Wikimedia search modal state
  const [wikiModalScene, setWikiModalScene] = useState<VisualScene | null>(null);
  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiResults, setWikiResults] = useState<WikimediaSearchResult[]>([]);
  const [wikiLoading, setWikiLoading] = useState(false);
  const [applyingWiki, setApplyingWiki] = useState<string | null>(null);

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

  const chapter =
    project.chapters.find((c) => c.index === selectedChapterIdx) || project.chapters[0] || null;
  const isVisualsJobRunning =
    activeJob?.status === 'running' &&
    (activeJob.type === 'visuals_all' || activeJob.type === 'visuals_chapter');

  async function handleGenerateAllVisuals() {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startVisualsAll(project.id, true);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build storyboards.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateChapterVisuals(idx: number) {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.startChapterVisuals(project.id, idx);
      onJobStarted(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate chapter visuals.');
    } finally {
      setBusy(false);
    }
  }

  async function openWikiSearch(scene: VisualScene) {
    setWikiModalScene(scene);
    const q = scene.searchQuery || project?.topic || '';
    setWikiQuery(q);
    setWikiResults([]);
    await runWikiSearch(q);
  }

  async function runWikiSearch(q: string) {
    if (!q.trim()) return;
    setWikiLoading(true);
    setError(null);
    try {
      const { results } = await api.searchWikimedia(q);
      setWikiResults(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wikimedia Commons search failed.');
    } finally {
      setWikiLoading(false);
    }
  }

  async function handlePickWikimedia(result: WikimediaSearchResult) {
    if (!project || !chapter || !wikiModalScene) return;
    setApplyingWiki(result.imageUrl);
    setError(null);
    try {
      await api.updateVisualScene(project.id, chapter.index, wikiModalScene.id, {
        wikimediaSelection: result,
      });
      await onRefreshProject();
      setWikiModalScene(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply Wikimedia image.');
    } finally {
      setApplyingWiki(null);
    }
  }

  async function handleUploadImage(sceneId: string, file: File) {
    if (!project || !chapter) return;
    setBusy(true);
    setError(null);
    try {
      await api.uploadSceneImage(project.id, chapter.index, sceneId, file);
      await onRefreshProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleScenePatch(
    sceneId: string,
    patch: { caption?: string; motionEffect?: MotionEffect; type?: 'title_card' | 'map_card' }
  ) {
    if (!project || !chapter) return;
    try {
      await api.updateVisualScene(project.id, chapter.index, sceneId, patch);
      await onRefreshProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update scene.');
    }
  }

  async function handleAddCard(type: 'title_card' | 'map_card') {
    if (!project || !chapter) return;
    try {
      await api.addVisualScene(project.id, chapter.index, {
        type,
        caption: chapter.title,
      });
      await onRefreshProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add scene.');
    }
  }

  async function handleDeleteScene(sceneId: string) {
    if (!project || !chapter) return;
    try {
      await api.deleteVisualScene(project.id, chapter.index, sceneId);
      await onRefreshProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove scene.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="text-[#c8a45d] font-medium">Stage 4 · Visual Storyboard</span>
            <span aria-hidden="true">·</span>
            <span>Wikimedia Commons Archival &amp; Title Cards</span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">
            Archival Visual Storyboard
          </h1>
          <p className="text-xs text-zinc-400">
            Authentic archival photographs show full Wikimedia author &amp; license attribution.
            Title and map cards are labeled clearly and never presented as archival photos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy || isVisualsJobRunning || project.chapters.length === 0}
            onClick={handleGenerateAllVisuals}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-xs whitespace-nowrap"
          >
            {isVisualsJobRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Layers className="w-4 h-4" />
            )}
            Build All Missing Storyboards
          </button>
          <button
            type="button"
            onClick={() => onNavigate('subtitles')}
            className="px-4 py-2.5 rounded-lg bg-[#18181f] hover:bg-[#22222c] border border-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap"
          >
            Proceed to Subtitles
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
          <ImageIcon className="w-8 h-8 text-[#c8a45d] mx-auto" />
          <p className="text-xs text-zinc-400">
            Generate your chapter scripts in Stage 2 before creating visual storyboards.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('script')}
            className="px-4 py-2 rounded-lg bg-[#c8a45d] text-[#09090b] text-xs font-semibold"
          >
            Go to Script Editor
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Chapter Selector Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#121217] border border-white/[0.08] rounded-xl p-4">
            <div className="flex items-center gap-3 flex-wrap">
              <label htmlFor="sb-chapter" className="text-xs font-medium text-zinc-400">
                Chapter
              </label>
              <select
                id="sb-chapter"
                value={chapter?.index || 1}
                onChange={(e) => setSelectedChapterIdx(Number(e.target.value))}
                className="px-3 py-2 rounded-lg bg-[#09090b] border border-white/[0.12] text-xs text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
              >
                {project.chapters.map((c) => (
                  <option key={c.id} value={c.index}>
                    Chapter {String(c.index).padStart(2, '0')} · {c.englishTitle} ({c.visuals.length}{' '}
                    scenes)
                  </option>
                ))}
              </select>
              {chapter && <StatusText status={chapter.visualsStatus} />}
            </div>

            {chapter && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy || isVisualsJobRunning || !chapter.script.trim()}
                  onClick={() => handleGenerateChapterVisuals(chapter.index)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] disabled:opacity-40 text-xs text-zinc-200 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {chapter.visuals.length > 0 ? 'Rebuild Chapter Storyboard' : 'Auto-Build Storyboard'}
                </button>
                <button
                  type="button"
                  onClick={() => handleAddCard('title_card')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-xs text-zinc-300 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Title Card
                </button>
                <button
                  type="button"
                  onClick={() => handleAddCard('map_card')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-xs text-zinc-300 whitespace-nowrap"
                >
                  <Map className="w-3.5 h-3.5" />
                  Map Card
                </button>
              </div>
            )}
          </div>

          {/* Scenes Grid */}
          {chapter && chapter.visuals.length === 0 ? (
            <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-[#f4f2ec]">
                No storyboard scenes for Chapter {chapter.index} yet
              </p>
              <p className="text-xs text-zinc-400">
                Click Auto-Build Storyboard to search Wikimedia Commons for historical photographs
                and pair them with cinematic title cards.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {chapter?.visuals.map((scene) => (
                <div
                  key={scene.id}
                  className="bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col"
                >
                  {/* Visual Preview */}
                  <div className="aspect-video bg-[#09090b] relative overflow-hidden border-b border-white/[0.06]">
                    {scene.imageUrl && (scene.type === 'wikimedia' || scene.type === 'uploaded') ? (
                      <img
                        src={signedAssetUrl(scene.imageUrl)}
                        alt={scene.caption}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0c0c10] relative">
                        {scene.type === 'map_card' && (
                          <div className="absolute inset-0 opacity-15 bg-[linear-gradient(to_right,#c8a45d_1px,transparent_1px),linear-gradient(to_bottom,#c8a45d_1px,transparent_1px)] bg-[size:32px_32px]" />
                        )}
                        <div className="relative space-y-2 max-w-xs">
                          <div className="text-[10px] font-mono-tabular text-[#c8a45d] tracking-wider uppercase">
                            {scene.type === 'map_card'
                              ? 'Cartographic Context Card'
                              : `Chapter ${String(chapter.index).padStart(2, '0')} Title Card`}
                          </div>
                          <div className="h-px w-16 bg-[#c8a45d]/50 mx-auto" />
                          <p className="text-base font-semibold text-[#f4f2ec] font-devanagari line-clamp-2">
                            {scene.caption}
                          </p>
                        </div>
                      </div>
                    )}
                    <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/75 text-[11px] font-mono-tabular text-zinc-200">
                      Scene {scene.sceneNumber}
                    </div>
                  </div>

                  {/* Scene Metadata & Controls */}
                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                        <span className={scene.isArchival ? 'text-emerald-400' : 'text-[#c8a45d]'}>
                          {scene.type === 'wikimedia'
                            ? 'Archival · Wikimedia Commons'
                            : scene.type === 'uploaded'
                              ? 'User Uploaded Visual'
                              : scene.type === 'map_card'
                                ? 'Editorial Map Card (Non-Archival)'
                                : 'Cinematic Title Card (Non-Archival)'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteScene(scene.id)}
                          aria-label="Remove scene"
                          className="text-zinc-500 hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <input
                        type="text"
                        defaultValue={scene.caption}
                        onBlur={(e) => {
                          if (e.target.value !== scene.caption) {
                            void handleScenePatch(scene.id, { caption: e.target.value });
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded bg-[#09090b] border border-white/[0.08] text-xs text-[#f4f2ec] font-devanagari focus:outline-none focus:border-[#c8a45d]"
                        placeholder="On-screen caption"
                      />

                      {scene.isArchival && (
                        <div className="text-[11px] text-zinc-400 space-y-0.5">
                          <p className="truncate">
                            <span className="text-zinc-500">Author:</span>{' '}
                            {scene.author || 'Unknown'}
                          </p>
                          <p className="truncate">
                            <span className="text-zinc-500">License:</span>{' '}
                            {scene.license || 'Wikimedia Commons'}
                          </p>
                          {scene.sourcePageUrl && (
                            <a
                              href={scene.sourcePageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#c8a45d] hover:underline pt-0.5"
                            >
                              Wikimedia Source Page
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-500">Camera Motion</span>
                        <select
                          value={scene.motionEffect}
                          onChange={(e) =>
                            void handleScenePatch(scene.id, {
                              motionEffect: e.target.value as MotionEffect,
                            })
                          }
                          className="px-2 py-1 rounded bg-[#09090b] border border-white/[0.1] text-[11px] text-zinc-200 focus:outline-none focus:border-[#c8a45d]"
                        >
                          {MOTION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => void openWikiSearch(scene)}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-[11px] text-zinc-200"
                        >
                          <Search className="w-3 h-3" />
                          Wikimedia
                        </button>

                        <label className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#18181f] hover:bg-[#24242f] border border-white/[0.08] text-[11px] text-zinc-200 cursor-pointer">
                          <Upload className="w-3 h-3" />
                          Upload
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleUploadImage(scene.id, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>

                      {scene.type !== 'title_card' && (
                        <button
                          type="button"
                          onClick={() => void handleScenePatch(scene.id, { type: 'title_card' })}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-[11px] text-zinc-500 hover:text-zinc-300"
                        >
                          <TypeIcon className="w-3 h-3" />
                          Switch to Title Card
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Wikimedia Commons Archival Search Modal */}
      {wikiModalScene && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#121217] border border-white/[0.12] rounded-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#f4f2ec]">
                  Search Wikimedia Commons Archival Media
                </h2>
                <p className="text-xs text-zinc-400">
                  Replacing Scene {wikiModalScene.sceneNumber} · Public domain &amp; open-licensed
                  historical media
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWikiModalScene(null)}
                className="text-zinc-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-white/[0.08] flex gap-2">
              <input
                type="text"
                value={wikiQuery}
                onChange={(e) => setWikiQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runWikiSearch(wikiQuery);
                }}
                placeholder="Search historical photos (e.g., Subhas Chandra Bose, Indian National Army, Calcutta 1940)"
                className="flex-1 px-3.5 py-2 rounded-lg bg-[#09090b] border border-white/[0.12] text-sm text-[#f4f2ec] focus:outline-none focus:border-[#c8a45d]"
              />
              <button
                type="button"
                disabled={wikiLoading}
                onClick={() => void runWikiSearch(wikiQuery)}
                className="px-4 py-2 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] text-xs font-semibold whitespace-nowrap"
              >
                {wikiLoading ? 'Searching...' : 'Search'}
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1">
              {wikiLoading ? (
                <div className="py-12 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-[#c8a45d]" />
                  Querying Wikimedia Commons...
                </div>
              ) : wikiResults.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No archival photographs matched that query. Try broader English historical keywords.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {wikiResults.map((res) => (
                    <div
                      key={res.imageUrl}
                      className="bg-[#09090b] border border-white/[0.08] rounded-lg overflow-hidden flex flex-col"
                    >
                      <div className="aspect-video bg-black overflow-hidden">
                        <img
                          src={res.thumbUrl}
                          alt={res.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-[#f4f2ec] line-clamp-2">
                            {res.title}
                          </p>
                          <p className="text-[11px] text-zinc-500 truncate">
                            {res.license} · {res.author}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={applyingWiki !== null}
                          onClick={() => void handlePickWikimedia(res)}
                          className="w-full py-1.5 rounded bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] text-xs font-semibold"
                        >
                          {applyingWiki === res.imageUrl ? 'Downloading...' : 'Use This Photo'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
