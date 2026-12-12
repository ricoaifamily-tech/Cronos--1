import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Cpu,
  Layers,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type {
  ExecutionMode,
  StudioChatTurn,
  StudioStatusResponse,
} from '../utils/swarmRouter';

interface StudioChatWorkspaceProps {
  status: StudioStatusResponse | null;
  mode: ExecutionMode;
  onModeChange: (mode: ExecutionMode) => void;
  turns: StudioChatTurn[];
  isSending: boolean;
  onSendPrompt: (prompt: string) => void;
}

const STARTER_PROMPTS = [
  'Search my Drive for backend scripts or configs',
  'Build and verify a Node.js exponential backoff retry utility',
  'Design an offline-first RAG index architecture using Drive + Gemini',
];

export function StudioChatWorkspace({
  status,
  mode,
  onModeChange,
  turns,
  isSending,
  onSendPrompt,
}: StudioChatWorkspaceProps) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || isSending) return;
    setDraft('');
    onSendPrompt(cleaned);
  };

  const apis = status?.apis ?? { gemini: false, openrouter: false, groq: false };
  const localModel = status?.localModel;
  const driveConnected = Boolean(status?.drive?.connected);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* Subtle Clean Model & Connected APIs Status Strip */}
      <section
        aria-label="Model and API Status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs"
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                localModel?.status === 'ready'
                  ? 'bg-blue-600'
                  : localModel?.status === 'downloading' || localModel?.status === 'loading'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
              }`}
            />
            <span className="font-semibold text-slate-800">Local Model:</span>
            <span className="font-mono text-[11px] tabular-nums text-slate-600">
              {localModel?.fileName || 'Kronos - V3'} ({localModel?.quantization || 'Q4/INT8 ONNX'})
              {localModel?.status === 'downloading'
                ? ` · ${localModel.progressPercent}%`
                : localModel?.status === 'ready'
                  ? ' · Ready'
                  : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-semibold text-slate-800">Connected APIs:</span>
            <span className={apis.gemini ? 'font-medium text-blue-700' : 'text-slate-400'}>
              Gemini
            </span>
            <span className="text-slate-300">·</span>
            <span className={apis.openrouter ? 'font-medium text-blue-700' : 'text-slate-400'}>
              OpenRouter
            </span>
            <span className="text-slate-300">·</span>
            <span className={apis.groq ? 'font-medium text-blue-700' : 'text-slate-400'}>
              Groq
            </span>
          </div>

          {driveConnected && (
            <div className="flex items-center gap-1.5 font-medium text-blue-700">
              <span className="h-2 w-2 rounded-full bg-blue-600" />
              <span>Drive: Connected</span>
            </div>
          )}
        </div>

        {/* Execution Mode Toggle */}
        <div
          role="group"
          aria-label="Execution Mode Toggle"
          className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5"
        >
          <button
            type="button"
            aria-pressed={mode === 'local'}
            onClick={() => onModeChange('local')}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              mode === 'local'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Local Kronos-V3 Only
          </button>
          <button
            type="button"
            aria-pressed={mode === 'fallback'}
            onClick={() => onModeChange('fallback')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              mode === 'fallback'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Auto-Fallback Mode
          </button>
          <button
            type="button"
            aria-pressed={mode === 'swarm'}
            onClick={() => onModeChange('swarm')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              mode === 'swarm'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3 w-3" />
            <span>Swarm Mode</span>
          </button>
        </div>
      </section>

      {/* Main Conversation Surface */}
      <section className="flex min-h-[460px] flex-col justify-between rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {turns.length === 0 ? (
            <div className="mx-auto max-w-xl py-10 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                KRONOS-0 Autonomous Engineering Studio
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                Powered by local Kronos - V3 (SmolVLM2-500M ONNX), Google Drive Archive RAG,
                Pure Knowledge harvesting, and Node.js sandbox self-verification.
              </p>

              <div className="mt-5 grid grid-cols-1 gap-2 text-left sm:grid-cols-3">
                {STARTER_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => onSendPrompt(sample)}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/40 hover:text-blue-800"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${
                  turn.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-3xl rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    turn.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'w-full border border-slate-200 bg-slate-50/60 text-slate-800'
                  }`}
                >
                  {turn.role === 'assistant' && (
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                        <Cpu className="h-3.5 w-3.5" />
                        {turn.routedBy || 'KRONOS-0'}
                      </span>
                      {typeof turn.durationMs === 'number' && (
                        <span className="font-mono tabular-nums">{turn.durationMs}ms</span>
                      )}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed">
                    {turn.content}
                  </div>

                  {turn.toolResults && turn.toolResults.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-200/80 pt-2.5">
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                        <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                        <span>Executed Verification &amp; Swarm Tools</span>
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {turn.toolResults.map((tool, i) => (
                          <div
                            key={`${tool.tool}-${i}`}
                            className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="flex items-center gap-1.5 font-mono text-slate-700">
                              <Wrench className="h-3 w-3 text-blue-600" />
                              {tool.tool}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 font-mono ${
                                tool.ok ? 'text-blue-700' : 'text-rose-600'
                              }`}
                            >
                              {tool.ok && <CheckCircle2 className="h-3 w-3" />}
                              {tool.ok ? `${tool.latencyMs}ms` : 'err'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Prompt Input */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-200 bg-white p-3 sm:p-4"
        >
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              rows={2}
              placeholder="Ask KRONOS-0 (Drive, code, verify)..."
              aria-label="Studio prompt input"
              className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSending || !draft.trim()}
              aria-label="Send prompt"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isSending ? 'Running...' : 'Send'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
