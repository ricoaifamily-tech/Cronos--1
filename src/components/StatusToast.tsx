import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'error';
  text: string;
}

interface StatusToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function StatusToast({ toast, onDismiss }: StatusToastProps) {
  if (!toast) return null;

  const palette =
    toast.kind === 'error'
      ? 'border-rose-200 bg-rose-50 text-rose-800'
      : toast.kind === 'success'
        ? 'border-blue-200 bg-blue-50 text-blue-900'
        : 'border-slate-200 bg-white text-slate-800';

  const Icon =
    toast.kind === 'error' ? AlertCircle : toast.kind === 'success' ? CheckCircle2 : Info;

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm">
      <div
        role="status"
        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg ${palette}`}
      >
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="flex-1 leading-relaxed font-medium">{toast.text}</p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded p-0.5 opacity-60 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
