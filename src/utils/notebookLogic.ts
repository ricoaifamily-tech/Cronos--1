import type {
  CellOutput,
  CellRuntime,
  CellType,
  CodeToken,
  MeshNodeStatus,
  NotebookCell,
  RemoteNodeId,
  RuntimeNodeDefinition,
  RuntimeNodeId,
  WorkspaceConfig,
} from '../types/notebook';

export const DEFAULT_CONFIG: WorkspaceConfig = {
  notebookTitle: 'kronos_0_engine.ipynb',
  masterApiKey: 'RHS_AOX_SECRET_2026',
  driveFolderId: '1Aox5TbKronosIndexRoot_2026',
  driveAccessToken: '',
  driveRefreshToken: '',
  oracleDriveWorkerUrl: '',
  colabUrl: '',
  kaggleUsername: '',
  kaggleKey: '',
  kaggleAccelerator: 'T4',
  keepaliveEnabled: true,
  serverUrls: {
    'ORACLE-01': '',
    'ORACLE-02': '',
    'ORACLE-03': '',
    'ORACLE-04': '',
    'ORACLE-05': '',
    'RENDER-GATEWAY': '',
  },
};

export const RUNTIME_NODES: Array<{
  id: RuntimeNodeId;
  label: string;
  specLabel: string;
  isLocal?: boolean;
}> = [
  { id: 'COLAB-GPU', label: 'COLAB-GPU', specLabel: 'T4 / A100 | colabtools' },
  { id: 'KAGGLE-GPU', label: 'KAGGLE-GPU', specLabel: 'P100 / T4x2 | kaggle-cli' },
  { id: 'ORACLE-01', label: 'ORACLE-01', specLabel: '24GB RAM | 4 CPU' },
  { id: 'ORACLE-02', label: 'ORACLE-02', specLabel: '24GB RAM | 4 CPU' },
  { id: 'ORACLE-03', label: 'ORACLE-03', specLabel: '24GB RAM | 4 CPU' },
  { id: 'ORACLE-04', label: 'ORACLE-04', specLabel: '24GB RAM | 4 CPU' },
  { id: 'ORACLE-05', label: 'ORACLE-05', specLabel: '24GB RAM | 4 CPU' },
  { id: 'RENDER-GATEWAY', label: 'RENDER-GATEWAY', specLabel: 'EDGE PROXY' },
  { id: 'LOCAL SANDBOX', label: 'LOCAL SANDBOX', specLabel: 'HOST CPU | colabtools', isLocal: true },
];

export const RUNTIME_SELECTOR_OPTIONS: RuntimeNodeId[] = [
  'COLAB-GPU',
  'KAGGLE-GPU',
  'ORACLE-01',
  'ORACLE-02',
  'ORACLE-03',
  'ORACLE-04',
  'ORACLE-05',
  'RENDER-GATEWAY',
  'LOCAL SANDBOX',
];

export const FAILOVER_PRIORITY: RuntimeNodeId[] = [
  'COLAB-GPU',
  'KAGGLE-GPU',
  'ORACLE-01',
  'ORACLE-02',
  'ORACLE-03',
  'ORACLE-04',
  'ORACLE-05',
  'RENDER-GATEWAY',
  'LOCAL SANDBOX',
];

export const CELL_RUNTIMES: CellRuntime[] = ['PYTHON', 'BASH', 'KRONOS'];

export function createInitialMeshState(): Record<RuntimeNodeId, MeshNodeStatus> {
  const entries = RUNTIME_NODES.map((node) => [
    node.id,
    {
      nodeId: node.id,
      status: 'connecting' as const,
      specLabel: node.specLabel,
      detail: 'Initializing mesh probe...',
    },
  ]);
  return Object.fromEntries(entries) as Record<RuntimeNodeId, MeshNodeStatus>;
}

export function selectFailoverNode(
  preferred: RuntimeNodeId,
  mesh: Record<RuntimeNodeId, MeshNodeStatus>
): RuntimeNodeId {
  if (mesh[preferred]?.status === 'online') {
    return preferred;
  }
  for (const candidate of FAILOVER_PRIORITY) {
    if (mesh[candidate]?.status === 'online') {
      return candidate;
    }
  }
  return 'LOCAL SANDBOX';
}

export function countOnlineMeshNodes(mesh: Record<RuntimeNodeId, MeshNodeStatus>): number {
  return Object.values(mesh).filter((node) => node.status === 'online').length;
}

export function createStarterCells(): NotebookCell[] {
  return [
    {
      id: 'cell-kronos-specs',
      type: 'code',
      runtime: 'PYTHON',
      executionCount: null,
      isRunning: false,
      output: null,
      code: `import os
import platform

print("KRONOS-0 // ENGINE & ARCHIVE DIAGNOSTICS")
print("  arch      :", platform.machine())
print("  drive_id  :", os.environ.get("AOX_DRIVE_FOLDER_ID", "1Aox5TbKronosIndexRoot_2026"))`,
    },
    {
      id: 'cell-kronos-train',
      type: 'code',
      runtime: 'BASH',
      executionCount: null,
      isRunning: false,
      output: null,
      code: `uname -a && free -m`,
    },
  ];
}

export function buildRuntimeDefinitions(config: WorkspaceConfig): RuntimeNodeDefinition[] {
  return RUNTIME_NODES.map((node) => {
    if (node.isLocal) return { ...node, url: '/api/sandbox' };
    if (node.id === 'COLAB-GPU') return { ...node, url: config.colabUrl.trim() };
    if (node.id === 'KAGGLE-GPU') {
      return {
        ...node,
        specLabel: `${config.kaggleAccelerator} | kaggle-cli`,
        url: config.kaggleUsername.trim() && config.kaggleKey.trim() ? '/api/kaggle' : '',
      };
    }
    return {
      ...node,
      url: (config.serverUrls[node.id as RemoteNodeId] || '').trim(),
    };
  });
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let withProto = trimmed;
  if (!/^https?:\/\//i.test(withProto)) {
    const looksLikeLocalOrIp = /^(localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/|$)/i.test(withProto);
    withProto = `${looksLikeLocalOrIp ? 'http' : 'https'}://${withProto}`;
  }
  return withProto
    .replace(/\/+$/, '')
    .replace(/\/(health|execute)$/i, '');
}

export function buildHealthUrl(nodeId: RuntimeNodeId, config: WorkspaceConfig): string | null {
  if (nodeId === 'LOCAL SANDBOX') {
    return '/api/sandbox/health';
  }
  if (nodeId === 'COLAB-GPU') {
    return normalizeBaseUrl(config.colabUrl) ? '/api/colab/health' : null;
  }
  if (nodeId === 'KAGGLE-GPU') {
    return config.kaggleUsername.trim() && config.kaggleKey.trim() ? '/api/kaggle/health' : null;
  }
  const raw = config.serverUrls[nodeId as RemoteNodeId] || '';
  const normalized = normalizeBaseUrl(raw);
  if (!normalized) {
    return null;
  }
  return '/api/remote/health';
}

export function buildExecuteUrl(nodeId: RuntimeNodeId, config: WorkspaceConfig): string | null {
  if (nodeId === 'LOCAL SANDBOX') {
    return '/api/sandbox/execute';
  }
  if (nodeId === 'COLAB-GPU') {
    return normalizeBaseUrl(config.colabUrl) ? '/api/colab/execute' : null;
  }
  if (nodeId === 'KAGGLE-GPU') {
    return config.kaggleUsername.trim() && config.kaggleKey.trim() ? '/api/kaggle/execute' : null;
  }
  const raw = config.serverUrls[nodeId as RemoteNodeId] || '';
  const normalized = normalizeBaseUrl(raw);
  if (!normalized) {
    return null;
  }
  return '/api/remote/execute';
}

export function addCellAfter(
  cells: NotebookCell[],
  type: CellType,
  afterId?: string | null,
  newId?: string
): NotebookCell[] {
  const id = newId || `cell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const newCell: NotebookCell = {
    id,
    type,
    runtime: 'PYTHON',
    code:
      type === 'markdown'
        ? '### Note\nDocument KRONOS-0 checkpoint parameters or dataset notes.'
        : 'print("AOX // KRONOS-0 ready")',
    executionCount: null,
    isRunning: false,
    output: null,
  };

  if (!afterId) {
    return [...cells, newCell];
  }
  const index = cells.findIndex((c) => c.id === afterId);
  if (index === -1) {
    return [...cells, newCell];
  }
  return [...cells.slice(0, index + 1), newCell, ...cells.slice(index + 1)];
}

export function moveCellByDelta(
  cells: NotebookCell[],
  cellId: string,
  direction: 'up' | 'down'
): NotebookCell[] {
  const index = cells.findIndex((c) => c.id === cellId);
  if (index === -1) return cells;
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= cells.length) return cells;

  const next = [...cells];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

export function removeCell(cells: NotebookCell[], cellId: string): NotebookCell[] {
  return cells.filter((c) => c.id !== cellId);
}

export function clearCellOutputById(cells: NotebookCell[], cellId: string): NotebookCell[] {
  return cells.map((c) => (c.id === cellId ? { ...c, output: null, executionCount: null } : c));
}

export function cycleCellRuntime(current: CellRuntime): CellRuntime {
  const idx = CELL_RUNTIMES.indexOf(current);
  return CELL_RUNTIMES[(idx + 1) % CELL_RUNTIMES.length];
}

export function formatCellOutputForCopy(output: CellOutput | null | undefined): string {
  if (!output) return '';
  const stdout = output.stdout ?? '';
  const stderr = output.stderr ?? '';
  if (stdout && stderr) {
    return `${stdout.replace(/\n+$/, '')}\n${stderr}`;
  }
  return stdout || stderr;
}

const KEYWORDS = new Set([
  'import', 'from', 'as', 'class', 'def', 'return', 'for', 'in', 'if', 'elif', 'else',
  'while', 'try', 'except', 'with', 'pass', 'break', 'continue', 'True', 'False', 'None',
  'and', 'or', 'not', 'is', 'export', 'echo', 'cd', 'mkdir', 'pip', 'python3', 'kronos',
]);

const BUILTINS = new Set([
  'print', 'len', 'range', 'round', 'dict', 'list', 'str', 'int', 'float', 'os', 'sys',
  'platform', 'self',
]);

export function tokenizeCodeLine(line: string): CodeToken[] {
  if (!line) return [];
  const tokens: CodeToken[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    if (ch === '#') {
      tokens.push({ kind: 'comment', value: line.slice(i) });
      break;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\' && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ kind: 'string', value: line.slice(i, j) });
      i = j;
      continue;
    }

    if ((ch === 'f' || ch === 'r') && (line[i + 1] === '"' || line[i + 1] === "'")) {
      const quote = line[i + 1];
      let j = i + 2;
      while (j < line.length) {
        if (line[j] === '\\' && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ kind: 'string', value: line.slice(i, j) });
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9._]/.test(line[j])) {
        j += 1;
      }
      tokens.push({ kind: 'number', value: line.slice(i, j) });
      i = j;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) {
        j += 1;
      }
      const word = line.slice(i, j);
      if (KEYWORDS.has(word)) {
        tokens.push({ kind: 'keyword', value: word });
      } else if (BUILTINS.has(word)) {
        tokens.push({ kind: 'builtin', value: word });
      } else {
        tokens.push({ kind: 'plain', value: word });
      }
      i = j;
      continue;
    }

    let j = i + 1;
    while (
      j < line.length &&
      line[j] !== '#' &&
      line[j] !== '"' &&
      line[j] !== "'" &&
      !/[A-Za-z0-9_]/.test(line[j])
    ) {
      j += 1;
    }
    tokens.push({ kind: 'plain', value: line.slice(i, j) });
    i = j;
  }

  return tokens;
}
