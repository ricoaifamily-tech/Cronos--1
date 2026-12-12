export const KRONOS_V3_DISPLAY_NAME = 'Kronos - V3';
export const KRONOS_V3_HF_MODEL = 'HuggingFaceTB/SmolVLM2-500M-Video-Instruct';

export const UNIFIED_SYSTEM_WRAPPER = [
  'You are Kronos - V3, a helpful, concise local AI assistant inside AOX Studio.',
  'If the user asks to search their Google Drive files, coding archive, or notes, respond with: ACTION: SEARCH_DRIVE("<query>")',
  'If the task requires heavy multi-model coding, external web research, or complex API reasoning, respond with: ACTION: CALL_API("<task>")',
  'Otherwise reply directly, accurately, and concisely.',
].join('\n');

export type UnifiedActionType = 'SEARCH_DRIVE' | 'CALL_API';

export interface ParsedUnifiedAction {
  type: UnifiedActionType;
  argument: string;
  rawTag: string;
}

export interface ExecutedUnifiedAction {
  type: UnifiedActionType;
  argument: string;
  ok: boolean;
  provider: string;
  output: string;
  latencyMs: number;
}

export interface ParsedUnifiedChatPayload {
  ok: boolean;
  error?: string;
  message: string;
  image?: string;
  model: string;
  systemPrompt?: string;
  maxTokens: number;
  temperature: number;
}

const MAX_MESSAGE_CHARS = 8000;
const MAX_IMAGE_URL_CHARS = 6_000_000;

export function isValidUnifiedImageInput(image: string): boolean {
  const trimmed = image.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_CHARS) return false;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return true;
  if (/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(trimmed)) return true;
  return false;
}

export function parseUnifiedChatPayload(rawBody: unknown): ParsedUnifiedChatPayload {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      ok: false,
      error: 'Request body must be a JSON object with "message" (or "image") and optional "model".',
      message: '',
      model: KRONOS_V3_DISPLAY_NAME,
      maxTokens: 192,
      temperature: 0.2,
    };
  }

  const body = rawBody as Record<string, unknown>;
  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim().slice(0, 120)
      : KRONOS_V3_DISPLAY_NAME;

  const rawMaxTokens = Number(body.maxTokens ?? body.max_tokens);
  const maxTokens = Number.isFinite(rawMaxTokens)
    ? Math.min(512, Math.max(16, Math.round(rawMaxTokens)))
    : 192;

  const rawTemp = Number(body.temperature);
  const temperature = Number.isFinite(rawTemp)
    ? Math.min(1.2, Math.max(0, Number(rawTemp.toFixed(2))))
    : 0.2;

  const systemPrompt =
    typeof body.systemPrompt === 'string' && body.systemPrompt.trim()
      ? body.systemPrompt.trim().slice(0, 1500)
      : undefined;

  let image: string | undefined;
  if (typeof body.image === 'string' && body.image.trim()) {
    const candidate = body.image.trim();
    if (!isValidUnifiedImageInput(candidate)) {
      return {
        ok: false,
        error: 'Invalid "image" value. Provide an http(s) image URL or base64 data:image/* URI.',
        message: '',
        model,
        systemPrompt,
        maxTokens,
        temperature,
      };
    }
    image = candidate;
  }

  let message = '';
  if (typeof body.message === 'string') {
    message = body.message.trim();
  } else if (typeof body.prompt === 'string') {
    message = body.prompt.trim();
  } else if (Array.isArray(body.messages)) {
    const lastUser = [...body.messages]
      .reverse()
      .find(
        (m): m is { role?: unknown; content?: unknown } =>
          Boolean(m && typeof m === 'object' && (m as { role?: unknown }).role === 'user')
      );
    if (lastUser && typeof lastUser.content === 'string') {
      message = lastUser.content.trim();
    }
  }

  if (!message && image) {
    message = 'Describe this image concisely.';
  }

  if (!message) {
    return {
      ok: false,
      error: 'Provide a non-empty "message" string or a valid "image" input.',
      message: '',
      image,
      model,
      systemPrompt,
      maxTokens,
      temperature,
    };
  }

  if (message.length > MAX_MESSAGE_CHARS) {
    return {
      ok: false,
      error: `Message exceeds maximum length of ${MAX_MESSAGE_CHARS} characters.`,
      message: '',
      image,
      model,
      systemPrompt,
      maxTokens,
      temperature,
    };
  }

  return {
    ok: true,
    message,
    image,
    model,
    systemPrompt,
    maxTokens,
    temperature,
  };
}

export function parseUnifiedActions(rawText: string): {
  cleanText: string;
  actions: ParsedUnifiedAction[];
} {
  const actions: ParsedUnifiedAction[] = [];
  const actionRegex =
    /ACTION:\s*(SEARCH_DRIVE|CALL_API)\(\s*(?:"([^"]*)"|'([^']*)'|([^)\n]*?))\s*\)/gi;

  const cleanText = rawText
    .replace(actionRegex, (fullMatch, rawType: string, dq?: string, sq?: string, uq?: string) => {
      const type = rawType.toUpperCase() as UnifiedActionType;
      const argument = (dq ?? sq ?? uq ?? '').trim();
      if (argument) {
        actions.push({ type, argument, rawTag: fullMatch });
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, actions };
}

export function formatUnifiedCombinedReply(
  cleanModelText: string,
  executedActions: ExecutedUnifiedAction[]
): string {
  const parts: string[] = [];
  if (cleanModelText.trim()) {
    parts.push(cleanModelText.trim());
  }

  for (const action of executedActions) {
    const label =
      action.type === 'SEARCH_DRIVE'
        ? `Google Drive Search ("${action.argument}")`
        : `${action.provider} API ("${action.argument}")`;
    const body = action.output.trim() || (action.ok ? 'Completed.' : 'No output returned.');
    parts.push(`[${label}]\n${body}`);
  }

  return parts.join('\n\n').trim() || 'Ready.';
}
