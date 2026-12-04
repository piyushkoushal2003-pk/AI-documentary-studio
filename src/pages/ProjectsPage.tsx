import { useState } from 'react';
import { FolderOpen, Plus, Trash2 } from 'lucide-react';
import type { ProjectSummary } from '../../shared/types';
import { formatDateTime } from '../lib/api';

interface ProjectsPageProps {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onDeleteProject: (id: string) => Promise<void>;
  onNavigate: (page: string) => void;
}

export function ProjectsPage({
  projects,
  activeProjectId,
  onSelectProject,
  onDeleteProject,
  onNavigate,
}: ProjectsPageProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteProject(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#c8a45d]">Studio Archive</p>
          <h1 className="font-display text-3xl font-semibold text-[#f4f2ec]">My Projects</h1>
          <p className="text-xs text-zinc-400">
            All documentary metadata, chapters, narration WAVs, Wikimedia visuals, SRTs, and MP4
            renders are saved on the server.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('create')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] font-semibold text-xs whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Documentary
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl p-12 text-center space-y-4">
          <FolderOpen className="w-8 h-8 text-[#c8a45d] mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#f4f2ec]">No Saved Projects Yet</h2>
            <p className="text-xs text-zinc-400">
              Create your first documentary production to begin researching and scripting.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="px-5 py-2.5 rounded-lg bg-[#c8a45d] text-[#09090b] text-xs font-semibold"
          >
            Create Documentary
          </button>
        </div>
      ) : (
        <div className="bg-[#121217] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {projects.map((p) => {
            const isActive = p.id === activeProjectId;
            return (
              <div
                key={p.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.015] transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    {isActive && <span className="text-[#c8a45d] font-medium">Active</span>}
                    {isActive && <span aria-hidden="true">·</span>}
                    <span>{p.language}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{p.durationMinutes} min</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{p.resolution}</span>
                    <span aria-hidden="true">·</span>
                    <span>Updated {formatDateTime(p.updatedAt)}</span>
                  </div>
                  <h2 className="text-lg font-display font-semibold text-[#f4f2ec] truncate">
                    {p.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular text-zinc-400">
                    <span>Research: {p.researchCompleted ? 'Done' : 'Pending'}</span>
                    <span>
                      Scripts: {p.scriptsCompleted}/{p.totalChapters} ({p.totalWords.toLocaleString()}w)
                    </span>
                    <span>
                      Audio: {p.audioCompleted}/{p.totalChapters}
                    </span>
                    <span>
                      MP4s: {p.rendersCompleted}/{p.totalChapters}
                    </span>
                    {p.finalVideoReady && (
                      <span className="text-emerald-400">Master MP4 Ready</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectProject(p.id)}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#c8a45d] text-[#09090b]'
                        : 'bg-[#18181f] hover:bg-[#24242f] border border-white/[0.1] text-zinc-200'
                    }`}
                  >
                    {isActive ? 'Open Dashboard' : 'Load Project'}
                  </button>

                  {confirmDeleteId === p.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === p.id}
                        onClick={() => void handleConfirmDelete(p.id)}
                        className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium"
                      >
                        {deletingId === p.id ? 'Deleting...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-2 rounded-lg bg-zinc-800 text-zinc-300 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(p.id)}
                      aria-label={`Delete ${p.title}`}
                      className="p-2 rounded-lg bg-[#18181f] hover:bg-red-950/50 border border-white/[0.08] text-zinc-400 hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
