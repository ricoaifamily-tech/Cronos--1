import { Download, FileText, Play, Plus } from 'lucide-react';
import type { RuntimeNodeId } from '../types/notebook';
import { RUNTIME_SELECTOR_OPTIONS } from '../utils/notebookLogic';

interface ActionToolbarProps {
  selectedRuntime: RuntimeNodeId;
  onSelectRuntime: (runtime: RuntimeNodeId) => void;
  onAddCodeCell: () => void;
  onAddMarkdownCell: () => void;
  onRunAll: () => void;
  onExportIpynb: () => void;
}

export function ActionToolbar({
  selectedRuntime,
  onSelectRuntime,
  onAddCodeCell,
  onAddMarkdownCell,
  onRunAll,
  onExportIpynb,
}: ActionToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onAddCodeCell}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-3.5 w-3.5 text-blue-600" />
          <span>Code</span>
        </button>
        <button
          type="button"
          onClick={onAddMarkdownCell}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FileText className="h-3.5 w-3.5 text-slate-500" />
          <span>Markdown</span>
        </button>
        <button
          type="button"
          onClick={onRunAll}
          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Play className="h-3.5 w-3.5" />
          <span>Run All</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <label className="text-[11px] font-semibold text-slate-500" htmlFor="runtime-target">
          Target
        </label>
        <select
          id="runtime-target"
          value={selectedRuntime}
          onChange={(e) => onSelectRuntime(e.target.value as RuntimeNodeId)}
          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-medium text-slate-800"
        >
          {RUNTIME_SELECTOR_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onExportIpynb}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export .ipynb</span>
        </button>
      </div>
    </div>
  );
}
