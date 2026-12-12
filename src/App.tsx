import { useCallback, useEffect, useState } from 'react';
import { TopHeader, type WorkspaceTab } from './components/TopHeader';
import { StudioChatWorkspace } from './components/StudioChatWorkspace';
import { SystemDiagnosticsPanel } from './components/SystemDiagnosticsPanel';
import { ActionToolbar } from './components/ActionToolbar';
import { NotebookCellCard } from './components/NotebookCellCard';
import { ConfigDrawer } from './components/ConfigDrawer';
import { StatusToast, type ToastMessage } from './components/StatusToast';
import type {
  MeshNodeStatus,
  NotebookCell,
  RuntimeNodeId,
  WorkspaceConfig,
} from './types/notebook';
import type {
  ExecutionMode,
  StudioChatTurn,
  StudioStatusResponse,
} from './utils/swarmRouter';
import type { NodeDiagnostics } from './utils/systemDiagnostics';
import {
  addCellAfter,
  buildHealthUrl,
  clearCellOutputById,
  countOnlineMeshNodes,
  createInitialMeshState,
  createStarterCells,
  cycleCellRuntime,
  DEFAULT_CONFIG,
  moveCellByDelta,
  removeCell,
  RUNTIME_NODES,
} from './utils/notebookLogic';
import {
  initDriveAuth,
  signInGoogleDrivePopup,
  signOutGoogleDrive,
} from './utils/googleDriveAuth';

const STORAGE_CONFIG_KEY = 'aox_kronos_workspace_config_v1';
const STORAGE_MODE_KEY = 'aox_kronos_studio_mode_v1';

function loadSafeConfig(): WorkspaceConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<WorkspaceConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      // Strict OAuth rule: never load tokens from localStorage
      driveAccessToken: '',
      driveRefreshToken: '',
      serverUrls: {
        ...DEFAULT_CONFIG.serverUrls,
        ...(parsed.serverUrls || {}),
      },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function saveSafeConfig(cfg: WorkspaceConfig): void {
  try {
    const sanitized: WorkspaceConfig = {
      ...cfg,
      // Strict OAuth rule: omit OAuth tokens from localStorage
      driveAccessToken: '',
      driveRefreshToken: '',
    };
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [config, setConfig] = useState<WorkspaceConfig>(() => loadSafeConfig());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mode, setMode] = useState<ExecutionMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MODE_KEY);
      if (saved === 'local' || saved === 'swarm' || saved === 'fallback') {
        return saved;
      }
      return 'fallback';
    } catch {
      return 'fallback';
    }
  });

  const [studioStatus, setStudioStatus] = useState<StudioStatusResponse | null>(null);
  const [diagnostics, setDiagnostics] = useState<NodeDiagnostics | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [turns, setTurns] = useState<StudioChatTurn[]>([]);
  const [isSending, setIsSending] = useState(false);

  const [cells, setCells] = useState<NotebookCell[]>(() => createStarterCells());
  const [selectedRuntime, setSelectedRuntime] = useState<RuntimeNodeId>('LOCAL SANDBOX');
  const [meshState, setMeshState] = useState<Record<RuntimeNodeId, MeshNodeStatus>>(() =>
    createInitialMeshState()
  );
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    setToast({ id: String(Date.now()), kind, text });
  }, []);

  const buildDriveHeaders = useCallback(
    (overrideConfig?: WorkspaceConfig): Record<string, string> => {
      const cfg = overrideConfig || config;
      const headers: Record<string, string> = {};
      if (cfg.driveAccessToken.trim()) {
        headers['Authorization'] = `Bearer ${cfg.driveAccessToken.trim()}`;
        headers['X-Drive-Access-Token'] = cfg.driveAccessToken.trim();
      }
      if (cfg.driveRefreshToken.trim()) {
        headers['X-Drive-Refresh-Token'] = cfg.driveRefreshToken.trim();
      }
      if (cfg.oracleDriveWorkerUrl.trim()) {
        headers['X-Oracle-Drive-Worker'] = cfg.oracleDriveWorkerUrl.trim();
      }
      if (cfg.driveFolderId.trim()) {
        headers['X-Drive-Folder-Id'] = cfg.driveFolderId.trim();
      }
      return headers;
    },
    [config]
  );

  const fetchStudioStatus = useCallback(
    async (overrideConfig?: WorkspaceConfig) => {
      try {
        const res = await fetch('/api/studio/status', {
          headers: buildDriveHeaders(overrideConfig),
        });
        if (!res.ok) return;
        const data = (await res.json()) as StudioStatusResponse;
        setStudioStatus(data);
      } catch {
        // Ignore transient polling failures
      }
    },
    [buildDriveHeaders]
  );

  const fetchDiagnostics = useCallback(async () => {
    setDiagnosticsLoading(true);
    try {
      const res = await fetch('/api/system/diagnostics');
      if (res.ok) {
        setDiagnostics((await res.json()) as NodeDiagnostics);
      }
    } finally {
      setDiagnosticsLoading(false);
    }
  }, []);

  const probeMeshNodes = useCallback(async (cfg: WorkspaceConfig) => {
    const nextState = createInitialMeshState();
    await Promise.all(
      RUNTIME_NODES.map(async (node) => {
        const url = buildHealthUrl(node.id, cfg);
        if (!url) {
          nextState[node.id] = {
            nodeId: node.id,
            status: 'unconfigured',
            specLabel: node.specLabel,
            detail: 'Not configured',
          };
          return;
        }
        try {
          const isPost = url !== '/api/sandbox/health';
          const res = await fetch(url, {
            method: isPost ? 'POST' : 'GET',
            headers: isPost ? { 'Content-Type': 'application/json' } : undefined,
            body: isPost
              ? JSON.stringify({
                  colabUrl: cfg.colabUrl,
                  targetUrl:
                    cfg.serverUrls[node.id as keyof WorkspaceConfig['serverUrls']] || '',
                  username: cfg.kaggleUsername,
                  key: cfg.kaggleKey,
                  accelerator: cfg.kaggleAccelerator,
                })
              : undefined,
          });
          nextState[node.id] = {
            nodeId: node.id,
            status: res.ok ? 'online' : 'offline',
            specLabel: node.specLabel,
            detail: res.ok ? 'Reachable' : `HTTP ${res.status}`,
          };
        } catch {
          nextState[node.id] = {
            nodeId: node.id,
            status: 'offline',
            specLabel: node.specLabel,
            detail: 'Unreachable',
          };
        }
      })
    );
    setMeshState(nextState);
  }, []);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (user, token) => {
        setSignedInEmail(user.email || 'Abirmiddya0000@gmail.com');
        setConfig((prev) => {
          const next = { ...prev, driveAccessToken: token };
          void fetchStudioStatus(next);
          return next;
        });
      },
      () => {
        setSignedInEmail(null);
      }
    );
    return unsubscribe;
  }, [fetchStudioStatus]);

  useEffect(() => {
    void fetchStudioStatus();
    void fetchDiagnostics();
    void probeMeshNodes(config);
  }, [fetchDiagnostics, fetchStudioStatus, probeMeshNodes, config]);

  const handleModeChange = (nextMode: ExecutionMode) => {
    setMode(nextMode);
    try {
      localStorage.setItem(STORAGE_MODE_KEY, nextMode);
    } catch {
      // Ignore storage error
    }
  };

  const handleSendPrompt = async (prompt: string) => {
    const userTurn: StudioChatTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: prompt,
      mode,
      timestamp: new Date().toISOString(),
    };
    setTurns((prev) => [...prev, userTurn]);
    setIsSending(true);

    try {
      const res = await fetch('/api/studio/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildDriveHeaders(),
        },
        body: JSON.stringify({ prompt, mode }),
      });

      const data = (await res.json()) as {
        answer?: string;
        error?: string;
        routedBy?: string;
        intent?: StudioChatTurn['intent'];
        toolResults?: StudioChatTurn['toolResults'];
        durationMs?: number;
      };

      const assistantTurn: StudioChatTurn = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: res.ok
          ? data.answer || 'Completed.'
          : data.error || `Request failed (${res.status}).`,
        mode,
        routedBy: data.routedBy,
        intent: data.intent,
        toolResults: data.toolResults,
        durationMs: data.durationMs,
        timestamp: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, assistantTurn]);
    } catch (error) {
      showToast(
        'error',
        error instanceof Error ? error.message : 'Failed to reach KRONOS-0 backend.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleRunCell = async (cellId: string) => {
    const cell = cells.find((c) => c.id === cellId);
    if (!cell || cell.type !== 'code') return;

    setCells((prev) =>
      prev.map((c) => (c.id === cellId ? { ...c, isRunning: true } : c))
    );

    try {
      const res = await fetch('/api/sandbox/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildDriveHeaders(),
        },
        body: JSON.stringify({ code: cell.code, runtime: cell.runtime }),
      });
      const data = (await res.json()) as {
        stdout?: string;
        stderr?: string;
        exitCode?: number;
        durationMs?: number;
      };
      setCells((prev) =>
        prev.map((c, idx) =>
          c.id === cellId
            ? {
                ...c,
                isRunning: false,
                executionCount: (c.executionCount ?? idx) + 1,
                output: {
                  stdout: data.stdout || '',
                  stderr: data.stderr || '',
                  exitCode: data.exitCode ?? 0,
                  executedOn: selectedRuntime,
                  runtime: c.runtime,
                  durationMs: data.durationMs ?? 0,
                  timestamp: new Date().toISOString(),
                },
              }
            : c
        )
      );
    } catch (error) {
      setCells((prev) =>
        prev.map((c) =>
          c.id === cellId
            ? {
                ...c,
                isRunning: false,
                output: {
                  stdout: '',
                  stderr: error instanceof Error ? error.message : 'Execution failed',
                  exitCode: 1,
                  executedOn: selectedRuntime,
                  runtime: c.runtime,
                  durationMs: 0,
                  timestamp: new Date().toISOString(),
                },
              }
            : c
        )
      );
    }
  };

  const handleSaveConfig = async (nextConfig: WorkspaceConfig) => {
    setConfig(nextConfig);
    saveSafeConfig(nextConfig);
    await fetchStudioStatus(nextConfig);
    await probeMeshNodes(nextConfig);
    setDrawerOpen(false);
    showToast('success', 'Settings saved. Active Drive & node status refreshed.');
  };

  const handleResetConfig = () => {
    setConfig(DEFAULT_CONFIG);
    saveSafeConfig(DEFAULT_CONFIG);
    setSignedInEmail(null);
    void fetchStudioStatus(DEFAULT_CONFIG);
    setDrawerOpen(false);
    showToast('info', 'Reset settings to workspace defaults.');
  };

  const handleTestPing = async (draftConfig: WorkspaceConfig) => {
    await fetchStudioStatus(draftConfig);
    await probeMeshNodes(draftConfig);
    showToast('info', 'Pinged Local Node, Drive REST status, and remote compute nodes.');
  };

  const handleConnectDrivePopup = async () => {
    try {
      const { user, accessToken } = await signInGoogleDrivePopup();
      const email = user.email || 'Abirmiddya0000@gmail.com';
      setSignedInEmail(email);
      const next = { ...config, driveAccessToken: accessToken };
      setConfig(next);
      await fetchStudioStatus(next);
      showToast('success', `Google Drive authorized for ${email}.`);
    } catch (error) {
      showToast(
        'error',
        error instanceof Error ? error.message : 'Google Drive popup authorization failed.'
      );
    }
  };

  const handleDisconnectDrivePopup = async () => {
    await signOutGoogleDrive();
    setSignedInEmail(null);
    const next = { ...config, driveAccessToken: '' };
    setConfig(next);
    await fetchStudioStatus(next);
    showToast('info', 'Signed out from Google Drive.');
  };

  const handleExportIpynb = () => {
    const nb = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: { name: config.notebookTitle },
      cells: cells.map((c) => ({
        cell_type: c.type,
        source: c.code.split('\n').map((l) => `${l}\n`),
        metadata: { runtime: c.runtime },
      })),
    };
    const blob = new Blob([JSON.stringify(nb, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = config.notebookTitle || 'kronos_0_engine.ipynb';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopHeader
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onOpenSettings={() => setDrawerOpen(true)}
        onlineMeshCount={countOnlineMeshNodes(meshState)}
        totalMeshCount={RUNTIME_NODES.length}
      />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === 'studio' ? (
          <StudioChatWorkspace
            status={studioStatus}
            mode={mode}
            onModeChange={handleModeChange}
            turns={turns}
            isSending={isSending}
            onSendPrompt={handleSendPrompt}
          />
        ) : (
          <div className="space-y-4">
            <SystemDiagnosticsPanel
              diagnostics={diagnostics}
              loading={diagnosticsLoading}
              onRefresh={fetchDiagnostics}
            />
            <ActionToolbar
              selectedRuntime={selectedRuntime}
              onSelectRuntime={setSelectedRuntime}
              onAddCodeCell={() => setCells((prev) => addCellAfter(prev, 'code'))}
              onAddMarkdownCell={() => setCells((prev) => addCellAfter(prev, 'markdown'))}
              onRunAll={() => {
                for (const c of cells) {
                  if (c.type === 'code') void handleRunCell(c.id);
                }
              }}
              onExportIpynb={handleExportIpynb}
            />
            <div className="space-y-3">
              {cells.map((cell, index) => (
                <NotebookCellCard
                  key={cell.id}
                  cell={cell}
                  index={index}
                  totalCells={cells.length}
                  onChangeCode={(id, code) =>
                    setCells((prev) =>
                      prev.map((c) => (c.id === id ? { ...c, code } : c))
                    )
                  }
                  onRunCell={handleRunCell}
                  onCycleRuntime={(id) =>
                    setCells((prev) =>
                      prev.map((c) =>
                        c.id === id ? { ...c, runtime: cycleCellRuntime(c.runtime) } : c
                      )
                    )
                  }
                  onMoveCell={(id, dir) =>
                    setCells((prev) => moveCellByDelta(prev, id, dir))
                  }
                  onClearOutput={(id) =>
                    setCells((prev) => clearCellOutputById(prev, id))
                  }
                  onDeleteCell={(id) => setCells((prev) => removeCell(prev, id))}
                />
              ))}
            </div>
          </div>
        )}
      </main>

      <ConfigDrawer
        key={drawerOpen ? 'open' : 'closed'}
        isOpen={drawerOpen}
        config={config}
        driveStatus={studioStatus?.drive ?? null}
        signedInEmail={signedInEmail}
        onClose={() => setDrawerOpen(false)}
        onSave={handleSaveConfig}
        onReset={handleResetConfig}
        onTestPing={handleTestPing}
        onConnectDrivePopup={handleConnectDrivePopup}
        onDisconnectDrivePopup={handleDisconnectDrivePopup}
      />

      <StatusToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
