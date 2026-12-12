export type CellType = 'code' | 'markdown';
export type CellRuntime = 'PYTHON' | 'BASH' | 'KRONOS';

export type RemoteNodeId =
  | 'ORACLE-01'
  | 'ORACLE-02'
  | 'ORACLE-03'
  | 'ORACLE-04'
  | 'ORACLE-05'
  | 'RENDER-GATEWAY';

export type RuntimeNodeId =
  | 'COLAB-GPU'
  | 'KAGGLE-GPU'
  | RemoteNodeId
  | 'LOCAL SANDBOX';

export interface CellOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  executedOn: RuntimeNodeId | string;
  runtime: CellRuntime;
  durationMs: number;
  timestamp: string;
}

export interface NotebookCell {
  id: string;
  type: CellType;
  runtime: CellRuntime;
  code: string;
  executionCount: number | null;
  isRunning: boolean;
  output: CellOutput | null;
}

export interface MeshNodeStatus {
  nodeId: RuntimeNodeId;
  status: 'online' | 'offline' | 'unconfigured' | 'connecting';
  specLabel: string;
  detail: string;
  ramGb?: number;
  cpuCores?: number;
}

export interface RuntimeNodeDefinition {
  id: RuntimeNodeId;
  label: string;
  specLabel: string;
  url: string;
  isLocal?: boolean;
}

export interface WorkspaceConfig {
  notebookTitle: string;
  masterApiKey: string;
  driveFolderId: string;
  driveAccessToken: string;
  driveRefreshToken: string;
  oracleDriveWorkerUrl: string;
  colabUrl: string;
  kaggleUsername: string;
  kaggleKey: string;
  kaggleAccelerator: string;
  keepaliveEnabled: boolean;
  serverUrls: Record<RemoteNodeId, string>;
}

export interface CodeToken {
  kind: 'keyword' | 'builtin' | 'string' | 'number' | 'comment' | 'plain';
  value: string;
}
