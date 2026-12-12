import { ArrowDown, ArrowUp, Eraser, Play, Trash2 } from 'lucide-react';
import type { NotebookCell } from '../types/notebook';

interface NotebookCellCardProps {
  cell: NotebookCell;
  index: number;
  totalCells: number;
  onChangeCode: (cellId: string, code: string) => void;
  onRunCell: (cellId: string) => void;
  onCycleRuntime: (cellId: string) => void;
  onMoveCell: (cellId: string, direction: 'up' | 'down') => void;
  onClearOutput: (cellId: string) => void;
  onDeleteCell: (cellId: string) => void;
}

export function NotebookCellCard({
  cell,
  index,
  totalCells,
  onChangeCode,
  onRunCell,
  onCycleRuntime,
  onMoveCell,
  onClearOutput,
  onDeleteCell,
}: NotebookCellCardProps) {
  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-slate-400">
            [{cell.executionCount ?? index + 1}]
          </span>
          {cell.type === 'code' ? (
            <button
              type="button"
              onClick={() => onCycleRuntime(cell.id)}
              className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
            >
              {cell.runtime}
            </button>
          ) : (
            <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
              MARKDOWN
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {cell.type === 'code' && (
            <button
              type="button"
              onClick={() => onRunCell(cell.id)}
              disabled={cell.isRunning}
              aria-label={`Run cell ${index + 1}`}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Play className="h-3 w-3" />
              <span>{cell.isRunning ? 'Running...' : 'Run'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onMoveCell(cell.id, 'up')}
            disabled={index === 0}
            aria-label={`Move cell ${index + 1} up`}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/60 disabled:opacity-30"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMoveCell(cell.id, 'down')}
            disabled={index === totalCells - 1}
            aria-label={`Move cell ${index + 1} down`}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/60 disabled:opacity-30"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          {cell.output && (
            <button
              type="button"
              onClick={() => onClearOutput(cell.id)}
              aria-label={`Clear output ${index + 1}`}
              className="rounded p-1 text-slate-500 hover:bg-slate-200/60"
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onDeleteCell(cell.id)}
            aria-label={`Delete cell ${index + 1}`}
            className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <textarea
        value={cell.code}
        onChange={(e) => onChangeCode(cell.id, e.target.value)}
        rows={Math.min(12, Math.max(3, cell.code.split('\n').length))}
        spellCheck={false}
        aria-label={`Cell ${index + 1} editor`}
        className="w-full resize-y border-0 bg-white px-4 py-3 font-mono text-xs leading-relaxed text-slate-800 focus:outline-none"
      />

      {cell.output && (
        <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
            <span>
              {cell.output.executedOn} · {cell.output.durationMs}ms
            </span>
            <span className={cell.output.exitCode === 0 ? 'text-blue-600' : 'text-rose-600'}>
              exit {cell.output.exitCode}
            </span>
          </div>
          {cell.output.stdout && (
            <pre className="overflow-x-auto font-mono text-xs whitespace-pre-wrap text-slate-800">
              {cell.output.stdout}
            </pre>
          )}
          {cell.output.stderr && (
            <pre className="mt-1 overflow-x-auto font-mono text-xs whitespace-pre-wrap text-rose-600">
              {cell.output.stderr}
            </pre>
          )}
        </div>
      )}
    </article>
  );
}
