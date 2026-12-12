import crypto from 'node:crypto';
import { normalizeExecutionMode, type ExecutionMode } from './swarmRouter';

export interface ChatbotMessageItem {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ParsedChatbotRequest {
  ok: boolean;
  error?: string;
  userPrompt: string;
  systemPrompt?: string;
  history: ChatbotMessageItem[];
  mode: ExecutionMode;
  maxTokens: number;
  temperature: number;
}

const MAX_MESSAGE_CHARS = 8000;
const MAX_SYSTEM_CHARS = 1500;
const MAX_HISTORY_MESSAGES = 12;

export function parseChatbotRequest(rawBody: unknown): ParsedChatbotRequest {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      ok: false,
      error: 'Request body must be a JSON object with "message", "prompt", or "messages".',
      userPrompt: '',
      history: [],
      mode: 'local',
      maxTokens: 256,
      temperature: 0.2,
    };
  }

  const body = rawBody as Record<string, unknown>;
  const mode: ExecutionMode =
    body.mode === undefined ? 'local' : normalizeExecutionMode(body.mode);

  const rawMaxTokens = Number(body.maxTokens);
  const maxTokens = Number.isFinite(rawMaxTokens)
    ? Math.min(512, Math.max(32, Math.round(rawMaxTokens)))
    : 256;

  const rawTemp = Number(body.temperature);
  const temperature = Number.isFinite(rawTemp)
    ? Math.min(1.2, Math.max(0, Number(rawTemp.toFixed(2))))
    : 0.2;

  let systemPrompt =
    typeof body.systemPrompt === 'string'
      ? body.systemPrompt.trim().slice(0, MAX_SYSTEM_CHARS)
      : undefined;

  const history: ChatbotMessageItem[] = [];

  if (Array.isArray(body.messages) && body.messages.length > 0) {
    const sliced = body.messages.slice(-MAX_HISTORY_MESSAGES);
    for (const item of sliced) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const role = rec.role;
      const content = typeof rec.content === 'string' ? rec.content.trim() : '';
      if (!content) continue;
      if (role === 'system') {
        if (!systemPrompt) systemPrompt = content.slice(0, MAX_SYSTEM_CHARS);
      } else if (role === 'user' || role === 'assistant') {
        history.push({ role, content: content.slice(0, MAX_MESSAGE_CHARS) });
      }
    }

    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    if (!lastUser) {
      return {
        ok: false,
        error: 'The "messages" array must include at least one non-empty "user" message.',
        userPrompt: '',
        systemPrompt,
        history: [],
        mode,
        maxTokens,
        temperature,
      };
    }

    return {
      ok: true,
      userPrompt: lastUser.content,
      systemPrompt,
      history,
      mode,
      maxTokens,
      temperature,
    };
  }

  const singleInput =
    typeof body.message === 'string'
      ? body.message
      : typeof body.prompt === 'string'
        ? body.prompt
        : '';

  const trimmed = singleInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Provide a non-empty "message", "prompt", or "messages" field.',
      userPrompt: '',
      systemPrompt,
      history: [],
      mode,
      maxTokens,
      temperature,
    };
  }

  if (trimmed.length > MAX_MESSAGE_CHARS) {
    return {
      ok: false,
      error: `Message exceeds maximum length of ${MAX_MESSAGE_CHARS} characters.`,
      userPrompt: '',
      systemPrompt,
      history: [],
      mode,
      maxTokens,
      temperature,
    };
  }

  return {
    ok: true,
    userPrompt: trimmed,
    systemPrompt,
    history: [{ role: 'user', content: trimmed }],
    mode,
    maxTokens,
    temperature,
  };
}

export function buildChatbotPrompt(parsed: ParsedChatbotRequest): string {
  const parts: string[] = [];
  if (parsed.systemPrompt) {
    parts.push(`Website System Instructions:\n${parsed.systemPrompt}`);
  }

  if (parsed.history.length > 1) {
    const prior = parsed.history.slice(0, -1);
    const transcript = prior
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n');
    parts.push(`Conversation Context:\n${transcript}`);
  }

  parts.push(
    parsed.history.length > 1
      ? `User: ${parsed.userPrompt}\nAssistant:`
      : parsed.userPrompt
  );

  return parts.join('\n\n');
}

export function verifyApiKeyMatch(
  providedKey: string | undefined,
  configuredKey: string | undefined
): boolean {
  const expected = (configuredKey || '').trim();
  if (!expected) return true;
  const supplied = (providedKey || '').trim();
  if (!supplied) return false;

  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  const suppliedDigest = crypto.createHash('sha256').update(supplied).digest();
  return crypto.timingSafeEqual(expectedDigest, suppliedDigest);
}

export function extractChatbotApiKey(headers: {
  authorization?: string | string[];
  'x-api-key'?: string | string[];
}): string {
  const rawXKey = Array.isArray(headers['x-api-key'])
    ? headers['x-api-key'][0]
    : headers['x-api-key'];
  if (typeof rawXKey === 'string' && rawXKey.trim()) {
    return rawXKey.trim();
  }

  const rawAuth = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;
  if (typeof rawAuth === 'string' && rawAuth.toLowerCase().startsWith('bearer ')) {
    return rawAuth.slice(7).trim();
  }

  return '';
}

export function resolveChatbotCorsOrigin(
  requestOrigin: string | undefined,
  allowedOriginsCsv: string | undefined,
  hasConfiguredApiKey: boolean
): string | null {
  const origin = (requestOrigin || '').trim();
  const allowlist = (allowedOriginsCsv || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (allowlist.length > 0) {
    if (origin && allowlist.includes(origin)) {
      return origin;
    }
    return null;
  }

  if (hasConfiguredApiKey) {
    return origin || null;
  }

  return origin || '*';
}

export class ChatbotRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequests = 30,
    private readonly windowMs = 60_000
  ) {}

  public check(clientId: string, now = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  } {
    const key = clientId || 'unknown';
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.hits.set(key, recent);
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSec: 0,
    };
  }
}
