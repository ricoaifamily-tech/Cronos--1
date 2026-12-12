import { Cpu, FolderGit2, Settings2, TerminalSquare } from 'lucide-react';

export type WorkspaceTab = 'studio' | 'notebook';

interface TopHeaderProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  onOpenSettings: () => void;
  onlineMeshCount: number;
  totalMeshCount: number;
}

export function TopHeader({
  activeTab,
  onTabChange,
  onOpenSettings,
  onlineMeshCount,
  totalMeshCount,
}: TopHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight whitespace-nowrap text-slate-900 sm:text-base">
              AOX <span className="text-blue-600">//</span> KRONOS-0
            </h1>
            <p className="hidden text-[11px] font-medium text-slate-500 sm:block">
              Pure Node.js Swarm &amp; Drive RAG Workbench
            </p>
          </div>
        </div>

        <nav
          aria-label="Workspace Views"
          className="order-3 flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 sm:order-none sm:w-auto"
        >
          <button
            type="button"
            onClick={() => onTabChange('studio')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition sm:flex-initial ${
              activeTab === 'studio'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <TerminalSquare className="h-3.5 w-3.5" />
            <span>KRONOS-0 Studio</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('notebook')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition sm:flex-initial ${
              activeTab === 'notebook'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            <span>Notebook &amp; Node</span>
          </button>
        </nav>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Nodes Settings"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
        >
          <Settings2 className="h-3.5 w-3.5 text-blue-600" />
          <span>Nodes</span>
          <span className="font-mono text-[11px] text-slate-400">
            {onlineMeshCount}/{totalMeshCount}
          </span>
        </button>
      </div>
    </header>
  );
}
