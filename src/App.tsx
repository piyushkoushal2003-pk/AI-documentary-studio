/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Clapperboard,
  FileText,
  Film,
  FolderKanban,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Mic,
  Plus,
  Search,
  Settings,
  Subtitles,
  X,
  XCircle,
} from 'lucide-react';
import { ProgressBar, StatusText } from './components/StatusText';
import { PrivateGate } from './components/PrivateGate';
import type {
  AuthStatus,
  DocumentaryProject,
  JobState,
  ProjectSummary,
  SystemCapabilities,
} from '../shared/types';
import { api, clearAuthSession, setMediaToken, setOnUnauthorized } from './lib/api';
import { DashboardPage } from './pages/DashboardPage';
import { CreateDocumentaryPage } from './pages/CreateDocumentaryPage';
import { ResearchSourcesPage } from './pages/ResearchSourcesPage';
import { ScriptEditorPage } from './pages/ScriptEditorPage';
import { VoiceStudioPage } from './pages/VoiceStudioPage';
import { VisualStoryboardPage } from './pages/VisualStoryboardPage';
import { SubtitleEditorPage } from './pages/SubtitleEditorPage';
import { VideoRenderingPage } from './pages/VideoRenderingPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { SettingsPage } from './pages/SettingsPage';

type PageId =
  | 'dashboard'
  | 'create'
  | 'research'
  | 'script'
  | 'voice'
  | 'visuals'
  | 'subtitles'
  | 'render'
  | 'projects'
  | 'settings';

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard; group: 'workspace' | 'stages' | 'library' }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'workspace' },
  { id: 'create', label: 'Create Documentary', icon: Plus, group: 'workspace' },
  { id: 'research', label: 'Research Sources', icon: Search, group: 'stages' },
  { id: 'script', label: 'Script Editor', icon: FileText, group: 'stages' },
  { id: 'voice', label: 'Voice Studio', icon: Mic, group: 'stages' },
  { id: 'visuals', label: 'Visual Storyboard', icon: ImageIcon, group: 'stages' },
  { id: 'subtitles', label: 'Subtitle Editor', icon: Subtitles, group: 'stages' },
  { id: 'render', label: 'Video Rendering', icon: Film, group: 'stages' },
  { id: 'projects', label: 'My Projects', icon: FolderKanban, group: 'library' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'library' },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [page, setPage] = useState<PageId>('create');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<DocumentaryProject | null>(null);
  const [activeJob, setActiveJob] = useState<JobState | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const checkAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
      if (status.mediaToken) {
        setMediaToken(status.mediaToken);
      }
      return status;
    } catch {
      return null;
    } finally {
      setAuthChecking(false);
    }
  }, []);

  const loadProjectsList = useCallback(async () => {
    try {
      const { projects: list } = await api.listProjects();
      setProjects(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const loadProjectById = useCallback(async (id: string) => {
    try {
      const { project, jobs } = await api.getProject(id);
      setActiveProject(project);
      const running = jobs.find((j) => j.status === 'running') || jobs[0] || null;
      if (running) {
        setActiveJob(running);
      }
      return project;
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load project.');
      return null;
    }
  }, []);

  const bootstrapWorkspace = useCallback(async () => {
    const [caps, list] = await Promise.all([
      api.getCapabilities().catch(() => null),
      loadProjectsList(),
    ]);
    if (caps) setCapabilities(caps);
    if (list.length > 0) {
      const loaded = await loadProjectById(list[0].id);
      if (loaded) setPage('dashboard');
    } else {
      setPage('create');
    }
  }, [loadProjectsList, loadProjectById]);

  // Register global 401 handler and check private studio lock on mount
  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false, mediaToken: undefined } : prev
      );
      setActiveJob(null);
    });
    void checkAuthStatus();
    return () => setOnUnauthorized(null);
  }, [checkAuthStatus]);

  // Load workspace data once authenticated
  useEffect(() => {
    if (!authStatus?.authenticated) return;
    void bootstrapWorkspace();
  }, [authStatus?.authenticated, bootstrapWorkspace]);

  // Periodically refresh signed HMAC media token while unlocked (every 15 min)
  useEffect(() => {
    if (!authStatus?.authenticated) return;
    const timer = window.setInterval(async () => {
      try {
        const { mediaToken: fresh } = await api.refreshMediaToken();
        setMediaToken(fresh);
      } catch {
        // Handled by 401 listener if session expired
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [authStatus?.authenticated]);

  // Poll active background job and refresh project state smoothly without blocking UI
  useEffect(() => {
    if (!activeJob || activeJob.status !== 'running') return;

    const timer = window.setInterval(async () => {
      try {
        const { job } = await api.getJob(activeJob.id);
        setActiveJob(job);
        if (activeProject) {
          const { project } = await api.getProject(activeProject.id);
          setActiveProject(project);
        }
        if (job.status !== 'running') {
          void loadProjectsList();
        }
      } catch {
        // Transient network error while polling
      }
    }, 1800);

    return () => window.clearInterval(timer);
  }, [activeJob?.id, activeJob?.status, activeProject?.id, loadProjectsList]);

  const handleNavigate = (target: string) => {
    setPage(target as PageId);
    setMobileMenuOpen(false);
    setBannerError(null);
  };

  const handleProjectCreated = (
    project: DocumentaryProject,
    job: JobState | null,
    nextPage: string
  ) => {
    setActiveProject(project);
    setActiveJob(job);
    void loadProjectsList();
    setPage(nextPage as PageId);
  };

  const handleSelectProject = async (id: string) => {
    const loaded = await loadProjectById(id);
    if (loaded) {
      setPage('dashboard');
      setMobileMenuOpen(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    await api.deleteProject(id);
    const list = await loadProjectsList();
    if (activeProject?.id === id) {
      if (list.length > 0) {
        await loadProjectById(list[0].id);
      } else {
        setActiveProject(null);
        setActiveJob(null);
      }
    }
  };

  const handleRefreshActiveProject = async () => {
    if (!activeProject) return;
    await loadProjectById(activeProject.id);
    void loadProjectsList();
  };

  const handleProjectUpdated = (updated: DocumentaryProject) => {
    setActiveProject(updated);
    void loadProjectsList();
  };

  const handleJobStarted = (job: JobState) => {
    setActiveJob(job);
    setBannerError(null);
    void handleRefreshActiveProject();
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      await api.cancelJob(jobId);
      const { job } = await api.getJob(jobId);
      setActiveJob(job);
      await handleRefreshActiveProject();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to cancel job.');
    }
  };

  const handleQuickAction = async (
    action: 'research' | 'scripts' | 'voice' | 'visuals' | 'subtitles' | 'render' | 'full_end_to_end'
  ) => {
    if (!activeProject) return;
    setBannerError(null);
    try {
      let res: { job: JobState };
      if (action === 'full_end_to_end') {
        res = await api.startFullEndToEndPipeline(activeProject.id, activeProject.resolution);
      } else if (action === 'research') {
        res = await api.startResearch(activeProject.id);
        setPage('research');
      } else if (action === 'scripts') {
        res = await api.startScriptsAll(activeProject.id, true);
        setPage('script');
      } else if (action === 'voice') {
        res = await api.startVoiceAll(activeProject.id, true);
        setPage('voice');
      } else if (action === 'visuals') {
        res = await api.startVisualsAll(activeProject.id, true);
        setPage('visuals');
      } else if (action === 'subtitles') {
        res = await api.startSubtitlesAll(activeProject.id);
        setPage('subtitles');
      } else {
        res = await api.startRenderAll(activeProject.id, activeProject.resolution, true);
        setPage('render');
      }
      handleJobStarted(res.job);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not start production stage.');
    }
  };

  const handleLockStudio = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless
    }
    clearAuthSession();
    setActiveProject(null);
    setActiveJob(null);
    setProjects([]);
    await checkAuthStatus();
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-400 flex items-center justify-center gap-2.5 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-[#c8a45d]" />
        Verifying Private Studio access...
      </div>
    );
  }

  if (!authStatus?.authenticated) {
    return (
      <PrivateGate
        requiresSetup={Boolean(authStatus?.requiresSetup)}
        source={authStatus?.source || 'unclaimed'}
        onAuthenticated={() => {
          void checkAuthStatus();
        }}
      />
    );
  }

  const currentNavLabel = NAV_ITEMS.find((i) => i.id === page)?.label || 'Dashboard';

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0d0d10] border-r border-white/[0.08]">
      {/* Studio Wordmark */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => handleNavigate(activeProject ? 'dashboard' : 'create')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
        >
          <Clapperboard className="w-5 h-5 text-[#c8a45d] shrink-0" />
          <span className="font-display text-lg font-semibold tracking-tight text-[#f4f2ec]">
            AI Documentary Studio
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden text-zinc-400 hover:text-white p-1"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {(
          [
            { key: 'workspace', heading: 'Studio' },
            { key: 'stages', heading: 'Production Stages' },
            { key: 'library', heading: 'Workspace' },
          ] as const
        ).map((section) => (
          <div key={section.key} className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-medium text-zinc-500">
              {section.heading}
            </div>
            {NAV_ITEMS.filter((item) => item.group === section.key).map((item) => {
              const Icon = item.icon;
              const isActive = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#c8a45d]/14 text-[#f4f2ec]'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#c8a45d]' : 'text-zinc-500'}`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Active Project & Private Lock Footer */}
      <div className="p-4 border-t border-white/[0.08] bg-[#0a0a0d] space-y-3">
        {activeProject && (
          <div className="space-y-1">
            <p className="text-[11px] text-zinc-500">Loaded Project</p>
            <p className="text-xs font-medium text-[#f4f2ec] truncate">{activeProject.title}</p>
            <p className="text-[11px] font-mono-tabular text-zinc-500">
              {activeProject.durationMinutes} min · {activeProject.resolution}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={() => void handleLockStudio()}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#14141a] hover:bg-[#1c1c24] border border-white/[0.08] text-xs font-medium text-zinc-300 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5 text-zinc-400" />
          Lock Studio
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f2ec] flex">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{SidebarContent}</div>
          <div
            className="flex-1 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar */}
        <header className="h-16 sticky top-0 z-20 bg-[#09090b]/95 backdrop-blur border-b border-white/[0.08] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-zinc-400 min-w-0">
              <span className="hidden sm:inline text-zinc-500 whitespace-nowrap">Studio</span>
              <span className="hidden sm:inline text-zinc-600" aria-hidden="true">
                /
              </span>
              <span className="text-[#f4f2ec] font-medium whitespace-nowrap">
                {currentNavLabel}
              </span>
              {activeProject && page !== 'create' && page !== 'projects' && (
                <>
                  <span className="hidden md:inline text-zinc-600" aria-hidden="true">
                    /
                  </span>
                  <span className="hidden md:inline text-zinc-400 truncate max-w-[260px]">
                    {activeProject.title}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeJob?.status === 'running' && (
              <span className="hidden sm:inline-flex items-center gap-2 text-xs font-mono-tabular text-[#dfc07f] whitespace-nowrap">
                {activeJob.progress}% · {activeJob.currentStep.slice(0, 36)}
              </span>
            )}
            <button
              type="button"
              onClick={() => handleNavigate('create')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] text-[#09090b] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Documentary
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-5 sm:p-8 max-w-[1440px] w-full mx-auto">
          {bannerError && (
            <div className="mb-6 p-4 rounded-lg bg-red-950/35 border border-red-500/30 flex items-center justify-between gap-4 text-xs text-red-200">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-red-300 hover:text-white shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {page !== 'dashboard' &&
            activeJob &&
            (activeJob.status === 'running' || activeJob.status === 'failed') && (
              <div
                className={`mb-6 p-4 rounded-xl border space-y-2.5 ${
                  activeJob.status === 'failed'
                    ? 'bg-red-950/25 border-red-500/30'
                    : 'bg-[#121217] border-[#c8a45d]/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusText status={activeJob.status} />
                    <span className="text-xs font-medium text-[#f4f2ec]">
                      {activeJob.currentStep}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono-tabular text-zinc-300">
                      {activeJob.completedItems}/{activeJob.totalItems} · {activeJob.progress}%
                    </span>
                    {activeJob.status === 'running' ? (
                      <button
                        type="button"
                        onClick={() => void handleCancelJob(activeJob.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-white/[0.1] text-xs text-zinc-300"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveJob(null)}
                        className="text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
                {activeJob.error && <p className="text-xs text-red-300">{activeJob.error}</p>}
                {activeJob.status === 'running' && <ProgressBar value={activeJob.progress} />}
              </div>
            )}

          {page === 'dashboard' && (
            <DashboardPage
              project={activeProject}
              activeJob={activeJob}
              onNavigate={handleNavigate}
              onCancelJob={handleCancelJob}
              onQuickAction={handleQuickAction}
            />
          )}

          {page === 'create' && (
            <CreateDocumentaryPage
              capabilities={capabilities}
              onProjectCreated={handleProjectCreated}
            />
          )}

          {page === 'research' && (
            <ResearchSourcesPage
              project={activeProject}
              activeJob={activeJob}
              onJobStarted={handleJobStarted}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'script' && (
            <ScriptEditorPage
              project={activeProject}
              activeJob={activeJob}
              onJobStarted={handleJobStarted}
              onProjectUpdated={handleProjectUpdated}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'voice' && (
            <VoiceStudioPage
              project={activeProject}
              activeJob={activeJob}
              onJobStarted={handleJobStarted}
              onProjectUpdated={handleProjectUpdated}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'visuals' && (
            <VisualStoryboardPage
              project={activeProject}
              activeJob={activeJob}
              onJobStarted={handleJobStarted}
              onRefreshProject={handleRefreshActiveProject}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'subtitles' && (
            <SubtitleEditorPage
              project={activeProject}
              activeJob={activeJob}
              onJobStarted={handleJobStarted}
              onRefreshProject={handleRefreshActiveProject}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'render' && (
            <VideoRenderingPage
              project={activeProject}
              activeJob={activeJob}
              onJobStarted={handleJobStarted}
              onProjectUpdated={handleProjectUpdated}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'projects' && (
            <ProjectsPage
              projects={projects}
              activeProjectId={activeProject?.id || null}
              onSelectProject={handleSelectProject}
              onDeleteProject={handleDeleteProject}
              onNavigate={handleNavigate}
            />
          )}

          {page === 'settings' && (
            <SettingsPage
              capabilities={capabilities}
              project={activeProject}
              onProjectUpdated={handleProjectUpdated}
            />
          )}
        </main>
      </div>
    </div>
  );
}
