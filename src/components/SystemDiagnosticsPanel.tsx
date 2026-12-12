import { HardDrive, RefreshCw, Server } from 'lucide-react';
import type { NodeDiagnostics } from '../utils/systemDiagnostics';

interface SystemDiagnosticsPanelProps {
  diagnostics: NodeDiagnostics | null;
  loading: boolean;
  onRefresh: () => void;
}

export function SystemDiagnosticsPanel({
  diagnostics,
  loading,
  onRefresh,
}: SystemDiagnosticsPanelProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Host Container Diagnostics (Pure Node.js)
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {diagnostics && (
            <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-medium text-blue-700">
              {diagnostics.runtimeMode}
              {diagnostics.kService ? ` (${diagnostics.kService})` : ''}
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh Host Diagnostics"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {!diagnostics ? (
        <p className="py-4 text-xs text-slate-500">Reading host RAM, CPU, and filesystem metrics...</p>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Memory (RAM)
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
              {diagnostics.ramTotalGb} GB Total
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-600">
              {diagnostics.ramUsedGb} GB used · {diagnostics.ramFreeGb} GB free
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              CPU Runtime
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
              {diagnostics.cpuCores} Cores · {diagnostics.nodeVersion}
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] text-slate-600">
              {diagnostics.cpuModel}
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
            <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <HardDrive className="h-3 w-3 text-blue-600" />
              <span>Disk /</span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
              {diagnostics.diskTotalGb} GB Total
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-600">
              {diagnostics.diskUsedGb} GB used · {diagnostics.diskAvailableGb} GB avail
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
