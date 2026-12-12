import { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  HardDrive,
  LogOut,
  RotateCcw,
  Save,
  Server,
  Wifi,
  X,
} from 'lucide-react';
import type { RemoteNodeId, WorkspaceConfig } from '../types/notebook';
import type { DriveConnectionStatus } from '../utils/driveArchive';
import { buildDriveOAuthPlaygroundUrl } from '../utils/googleDriveAuth';

interface ConfigDrawerProps {
  isOpen: boolean;
  config: WorkspaceConfig;
  driveStatus: DriveConnectionStatus | null;
  signedInEmail: string | null;
  onClose: () => void;
  onSave: (nextConfig: WorkspaceConfig) => void;
  onReset: () => void;
  onTestPing: (draft: WorkspaceConfig) => void;
  onConnectDrivePopup: () => Promise<void>;
  onDisconnectDrivePopup: () => Promise<void>;
}

const REMOTE_NODE_KEYS: RemoteNodeId[] = [
  'ORACLE-01',
  'ORACLE-02',
  'ORACLE-03',
  'ORACLE-04',
  'ORACLE-05',
  'RENDER-GATEWAY',
];

export function ConfigDrawer({
  isOpen,
  config,
  driveStatus,
  signedInEmail,
  onClose,
  onSave,
  onReset,
  onTestPing,
  onConnectDrivePopup,
  onDisconnectDrivePopup,
}: ConfigDrawerProps) {
  const [draft, setDraft] = useState<WorkspaceConfig>(config);
  const [isConnectingPopup, setIsConnectingPopup] = useState(false);
  const [copiedScopes, setCopiedScopes] = useState(false);
  const [copiedApiSnippet, setCopiedApiSnippet] = useState(false);

  if (!isOpen) return null;

  const playgroundUrl = buildDriveOAuthPlaygroundUrl();
  const baseOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-studio-url';
  const chatbotEndpoint = `${baseOrigin}/api/v1/unified/chat`;
  const chatbotFetchSnippet = `const res = await fetch('${chatbotEndpoint}', {\n  method: 'POST',\n  headers: {\n    'Content-Type': 'application/json',\n    'x-api-key': 'YOUR_UNIFIED_API_KEY'\n  },\n  body: JSON.stringify({\n    message: userMessage,\n    model: 'Kronos - V3'\n  })\n});\nconst data = await res.json();\nconsole.log(data.reply);`;

  const handleCopyApiSnippet = async () => {
    try {
      await navigator.clipboard.writeText(chatbotFetchSnippet);
      setCopiedApiSnippet(true);
      setTimeout(() => setCopiedApiSnippet(false), 2000);
    } catch {
      setCopiedApiSnippet(false);
    }
  };

  const handleCopyScopes = async () => {
    try {
      await navigator.clipboard.writeText(
        'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file'
      );
      setCopiedScopes(true);
      setTimeout(() => setCopiedScopes(false), 2000);
    } catch {
      setCopiedScopes(false);
    }
  };

  const handlePopupClick = async () => {
    setIsConnectingPopup(true);
    try {
      await onConnectDrivePopup();
    } finally {
      setIsConnectingPopup(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nodes and Drive Configuration"
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        {/* Fixed Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Nodes &amp; Google Drive Settings
            </h2>
            <p className="text-[11px] text-slate-500">
              Connect Abirmiddya0000@gmail.com Drive archive &amp; remote nodes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings Drawer"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* Google Drive Connection */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-blue-600" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Google Drive Archive (83 GB)
                </h3>
              </div>
              <span
                className={`text-[11px] font-semibold ${
                  driveStatus?.connected ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                {driveStatus?.connected ? 'Connected' : 'Not Set'}
              </span>
            </div>

            {signedInEmail ? (
              <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs">
                <span className="font-medium text-blue-900">
                  Signed in: {signedInEmail}
                </span>
                <button
                  type="button"
                  onClick={onDisconnectDrivePopup}
                  className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                >
                  <LogOut className="h-3 w-3" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handlePopupClick}
                disabled={isConnectingPopup}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 shadow-xs transition hover:border-blue-400 hover:bg-blue-50/40 disabled:opacity-60"
              >
                <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span className="text-center leading-snug">
                  {isConnectingPopup
                    ? 'Opening Google Sign-In...'
                    : 'Connect Google Drive (Abirmiddya0000@gmail.com)'}
                </span>
              </button>
            )}

            {/* 2-Step OTP Helper for Separate Drive Account */}
            <div className="rounded-lg border border-blue-200/80 bg-white p-3 text-[11px] leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-800">
                Verify Abirmiddya0000@gmail.com with Phone OTP:
              </p>
              <p className="mt-1">
                1. Open Google OAuth Playground below, sign into{' '}
                <span className="font-mono text-slate-900">Abirmiddya0000@gmail.com</span>{' '}
                &amp; complete your Google 2-Step OTP.
                <br />
                2. Exchange authorization code for tokens and paste the Access Token or
                Refresh Token below.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href={playgroundUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  <span>Open OAuth Playground</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={handleCopyScopes}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copiedScopes ? (
                    <Check className="h-3 w-3 text-blue-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedScopes ? 'Copied Scopes' : 'Copy Drive Scopes'}</span>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="drive-access-token"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Google Drive Access Token (in-memory only)
              </label>
              <input
                id="drive-access-token"
                type="password"
                value={draft.driveAccessToken}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, driveAccessToken: e.target.value }))
                }
                placeholder="ya29.a0..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="drive-refresh-token"
                className="block text-[11px] font-semibold text-slate-700"
              >
                GDRIVE_REFRESH_TOKEN (in-memory only)
              </label>
              <input
                id="drive-refresh-token"
                type="password"
                value={draft.driveRefreshToken}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, driveRefreshToken: e.target.value }))
                }
                placeholder="1//04..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="oracle-drive-worker"
                className="block text-[11px] font-semibold text-slate-700"
              >
                ORACLE_DRIVE_WORKER_URL (optional rclone bridge)
              </label>
              <input
                id="oracle-drive-worker"
                type="url"
                value={draft.oracleDriveWorkerUrl}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    oracleDriveWorkerUrl: e.target.value,
                  }))
                }
                placeholder="https://drive-worker.example.com"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </section>

          {/* Website Chatbot Backend API */}
          <section className="space-y-3 rounded-xl border border-blue-200/80 bg-blue-50/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-blue-600" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  Website Chatbot API
                </h3>
              </div>
              <span className="font-mono text-[11px] font-semibold text-blue-700">
                POST /api/v1/unified/chat
              </span>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-600">
              Connect external apps to your local{' '}
              <span className="font-semibold text-slate-800">Kronos - V3</span> (SmolVLM2-500M)
              multimodal engine. Pass <span className="font-mono">x-api-key</span> matching{' '}
              <span className="font-mono">UNIFIED_API_KEY</span>, or mint extra user keys via{' '}
              <span className="font-mono">POST /api/v1/keys/generate</span>.
            </p>

            <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[10px] leading-relaxed text-slate-800">
              {chatbotFetchSnippet}
            </pre>

            <button
              type="button"
              onClick={handleCopyApiSnippet}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
            >
              {copiedApiSnippet ? (
                <Check className="h-3 w-3 text-blue-600" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedApiSnippet ? 'Copied JS Snippet' : 'Copy Fetch Snippet'}</span>
            </button>
          </section>

          {/* Compute Mesh URLs */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-blue-600" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                Compute Mesh Nodes
              </h3>
            </div>

            <div>
              <label
                htmlFor="colab-url"
                className="block text-[11px] font-semibold text-slate-700"
              >
                COLAB-GPU Endpoint
              </label>
              <input
                id="colab-url"
                type="url"
                value={draft.colabUrl}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, colabUrl: e.target.value }))
                }
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {REMOTE_NODE_KEYS.map((nodeKey) => (
              <div key={nodeKey}>
                <label
                  htmlFor={`node-${nodeKey}`}
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  {nodeKey}
                </label>
                <input
                  id={`node-${nodeKey}`}
                  type="url"
                  value={draft.serverUrls[nodeKey] || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      serverUrls: {
                        ...prev.serverUrls,
                        [nodeKey]: e.target.value,
                      },
                    }))
                  }
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>
            ))}
          </section>
        </div>

        {/* Fixed Footer outside Scrollable Body */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onTestPing(draft)}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              <Wifi className="h-3.5 w-3.5" />
              <span>Test Ping</span>
            </button>
            <button
              type="button"
              onClick={() => onSave(draft)}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
