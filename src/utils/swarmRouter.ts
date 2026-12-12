import type { DriveConnectionStatus } from './driveArchive';

export type ExecutionMode = 'local' | 'fallback' | 'swarm';

export type SwarmToolName =
  | 'call_unified_mixing_api'
  | 'call_gemini_swarm'
  | 'call_nemotron_ultra'
  | 'call_gpt_oss_120b'
  | 'search_google_drive'
  | 'read_google_drive_file'
  | 'harvest_and_save_to_drive'
  | 'save_pure_data_to_drive'
  | 'verify_code_and_build'
  | 'verify_ui_preview';

export type LocalEngineStatus =
  | 'initializing'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'fallback'
  | 'error';

export type LocalEngineKind = 'node-llama-cpp' | 'transformers' | 'router-fallback';

export interface LocalModelStatus {
  modelId: string;
  fileName: string;
  quantization: string;
  engine: LocalEngineKind;
  status: LocalEngineStatus;
  progressPercent: number;
  downloadedMb: number;
  totalMb: number;
  ramBudgetGb: number;
  detail: string;
}

export interface ConnectedApisStatus {
  gemini: boolean;
  openrouter: boolean;
  groq: boolean;
}

export interface StudioStatusResponse {
  localModel: LocalModelStatus;
  apis: ConnectedApisStatus;
  drive?: DriveConnectionStatus;
  checkedAt: string;
}

export interface GeminiAttemptTrace {
  model: string;
  status: 'ok' | 'rate_limited' | 'error' | 'skipped';
  latencyMs: number;
  detail?: string;
}

export interface ToolExecutionResult {
  tool: SwarmToolName;
  provider:
    | 'Gemini'
    | 'OpenRouter'
    | 'Groq'
    | 'Google Drive'
    | 'Unified Swarm'
    | 'KRONOS Verifier'
    | 'Pure Harvester';
  modelUsed: string;
  ok: boolean;
  text: string;
  error?: string;
  latencyMs: number;
  attempts?: GeminiAttemptTrace[];
}

export interface StudioChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: ExecutionMode;
  routedBy?: string;
  intent?: PromptIntentResult;
  toolResults?: ToolExecutionResult[];
  durationMs?: number;
  timestamp: string;
}

export interface PromptIntentResult {
  needsExternalSwarm: boolean;
  recommendedTool: SwarmToolName;
  category: 'general' | 'coding' | 'architecture' | 'deep_logic';
  reason: string;
}

export const GEMINI_SWARM_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-4-carbon',
  'antigravity-preview-latest',
] as const;

export const OPENROUTER_NEMOTRON_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3-ultra-550b-a55b',
] as const;

export const GROQ_OSS_MODEL = 'openai/gpt-oss-120b';

export function normalizeExecutionMode(value: unknown): ExecutionMode {
  if (value === 'local') return 'local';
  if (value === 'swarm') return 'swarm';
  return 'fallback';
}

export function classifyPromptIntent(prompt: string): PromptIntentResult {
  const text = prompt.trim();
  if (!text) {
    return {
      needsExternalSwarm: false,
      recommendedTool: 'call_gemini_swarm',
      category: 'general',
      reason: 'Empty prompt defaults to local greeting.',
    };
  }

  const architecturePattern =
    /\b(architecture|system design|microservice|distributed|database schema|kubernetes|scalability|security audit|trade-?off|infrastructure)\b/i;
  const codingPattern =
    /```|\b(code|typescript|javascript|python|rust|golang|react|sql|api|endpoint|regex|function|class|bug|debug|refactor|algorithm|leetcode|compile|unit test|script|docker|bash|html|css|component|build)\b/i;
  const deepLogicPattern =
    /\b(prove|proof|theorem|derive|math|calculus|probability|optimize|complexity|analyze|compare|deep|step-by-step|reasoning|logic puzzle|strategy|research|latest|docs|documentation)\b/i;

  if (architecturePattern.test(text)) {
    return {
      needsExternalSwarm: true,
      recommendedTool: 'call_nemotron_ultra',
      category: 'architecture',
      reason: 'System architecture / heavy technical design detected.',
    };
  }

  if (codingPattern.test(text)) {
    return {
      needsExternalSwarm: true,
      recommendedTool: 'call_gpt_oss_120b',
      category: 'coding',
      reason: 'Code generation or debugging request detected.',
    };
  }

  if (deepLogicPattern.test(text) || text.length > 260) {
    return {
      needsExternalSwarm: true,
      recommendedTool: 'call_gemini_swarm',
      category: 'deep_logic',
      reason: 'Deep reasoning or complex multi-part prompt detected.',
    };
  }

  return {
    needsExternalSwarm: false,
    recommendedTool: 'call_gemini_swarm',
    category: 'general',
    reason: 'General conversation handled directly by Qwen3-1.7B.',
  };
}

export function getSequentialToolOrder(
  primaryTool: SwarmToolName,
  apis: ConnectedApisStatus
): SwarmToolName[] {
  const all: SwarmToolName[] = [
    'call_gemini_swarm',
    'call_gpt_oss_120b',
    'call_nemotron_ultra',
  ];
  const resolvedPrimary = all.includes(primaryTool) ? primaryTool : 'call_gemini_swarm';
  const ordered = [resolvedPrimary, ...all.filter((t) => t !== resolvedPrimary)];

  const hasKey = (tool: SwarmToolName): boolean => {
    if (tool === 'call_gemini_swarm') return apis.gemini;
    if (tool === 'call_nemotron_ultra') return apis.openrouter;
    return apis.groq;
  };

  const configured = ordered.filter(hasKey);
  return configured.length > 0 ? configured : ordered;
}

export function isRateLimitOrRetryableStatus(status: number, message = ''): boolean {
  if (status === 429 || status === 503 || status === 502 || status === 504 || status === 404) {
    return true;
  }
  return /rate limit|resource_exhausted|quota|429|too many requests|overloaded|not found|unavailable/i.test(
    message
  );
}

export function stripQwenThinkTags(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function countConnectedApis(apis: ConnectedApisStatus): number {
  return [apis.gemini, apis.openrouter, apis.groq].filter(Boolean).length;
}
