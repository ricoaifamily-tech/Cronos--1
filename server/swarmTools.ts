import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_SWARM_MODELS,
  GROQ_OSS_MODEL,
  OPENROUTER_NEMOTRON_MODELS,
  isRateLimitOrRetryableStatus,
  type ConnectedApisStatus,
  type GeminiAttemptTrace,
  type ToolExecutionResult,
} from '../src/utils/swarmRouter';

const KRONOS_TOOL_INSTRUCTIONS =
  'You are part of the AOX Studio / KRONOS-0 Multi-Model Engineering Swarm. Provide precise, verified, runnable code and architectural answers without guesswork.';

export function getConnectedApis(): ConnectedApisStatus {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    groq: Boolean(process.env.GROQ_API_KEY?.trim()),
  };
}

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function callGeminiSwarm(prompt: string): Promise<ToolExecutionResult> {
  const started = Date.now();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const attempts: GeminiAttemptTrace[] = [];

  if (!apiKey) {
    return {
      tool: 'call_gemini_swarm',
      provider: 'Gemini',
      modelUsed: GEMINI_SWARM_MODELS[0],
      ok: false,
      text: '',
      error: 'GEMINI_API_KEY is not configured in environment variables.',
      latencyMs: Date.now() - started,
      attempts,
    };
  }

  const ai = createGeminiClient(apiKey);
  const candidateModels = [...GEMINI_SWARM_MODELS, 'gemini-2.5-flash'];
  let lastError = 'All Gemini swarm models failed.';

  for (const model of candidateModels) {
    const modelStart = Date.now();
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: KRONOS_TOOL_INSTRUCTIONS,
          temperature: 0.25,
        },
      });
      const text = (response.text || '').trim();
      if (!text) {
        attempts.push({
          model,
          status: 'error',
          latencyMs: Date.now() - modelStart,
          detail: 'Empty text returned.',
        });
        continue;
      }
      attempts.push({
        model,
        status: 'ok',
        latencyMs: Date.now() - modelStart,
      });
      return {
        tool: 'call_gemini_swarm',
        provider: 'Gemini',
        modelUsed: model,
        ok: true,
        text,
        latencyMs: Date.now() - started,
        attempts,
      };
    } catch (error) {
      const errObj = error as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const msg = errObj?.message || String(error);
      lastError = msg;
      attempts.push({
        model,
        status: isRateLimitOrRetryableStatus(status, msg) ? 'rate_limited' : 'error',
        latencyMs: Date.now() - modelStart,
        detail: msg.slice(0, 140),
      });
    }
  }

  return {
    tool: 'call_gemini_swarm',
    provider: 'Gemini',
    modelUsed: candidateModels[candidateModels.length - 1],
    ok: false,
    text: '',
    error: lastError,
    latencyMs: Date.now() - started,
    attempts,
  };
}

export async function callNemotronUltra(prompt: string): Promise<ToolExecutionResult> {
  const started = Date.now();
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();

  if (!apiKey) {
    return {
      tool: 'call_nemotron_ultra',
      provider: 'OpenRouter',
      modelUsed: OPENROUTER_NEMOTRON_MODELS[0],
      ok: false,
      text: '',
      error: 'OPENROUTER_API_KEY is not configured in environment variables.',
      latencyMs: Date.now() - started,
    };
  }

  let lastError = 'OpenRouter Nemotron call failed.';
  for (const model of OPENROUTER_NEMOTRON_MODELS) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'AOX Studio KRONOS-0',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: KRONOS_TOOL_INSTRUCTIONS },
            { role: 'user', content: prompt },
          ],
          temperature: 0.25,
        }),
        signal: AbortSignal.timeout(45000),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };

      if (!res.ok) {
        lastError = payload?.error?.message || `OpenRouter HTTP ${res.status}`;
        if (isRateLimitOrRetryableStatus(res.status, lastError)) {
          continue;
        }
        break;
      }

      const text = (payload?.choices?.[0]?.message?.content || '').trim();
      if (text) {
        return {
          tool: 'call_nemotron_ultra',
          provider: 'OpenRouter',
          modelUsed: model,
          ok: true,
          text,
          latencyMs: Date.now() - started,
        };
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  return {
    tool: 'call_nemotron_ultra',
    provider: 'OpenRouter',
    modelUsed: OPENROUTER_NEMOTRON_MODELS[0],
    ok: false,
    text: '',
    error: lastError,
    latencyMs: Date.now() - started,
  };
}

export async function callGptOss120b(prompt: string): Promise<ToolExecutionResult> {
  const started = Date.now();
  const apiKey = process.env.GROQ_API_KEY?.trim();

  if (!apiKey) {
    return {
      tool: 'call_gpt_oss_120b',
      provider: 'Groq',
      modelUsed: GROQ_OSS_MODEL,
      ok: false,
      text: '',
      error: 'GROQ_API_KEY is not configured in environment variables.',
      latencyMs: Date.now() - started,
    };
  }

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GROQ_OSS_MODEL,
        messages: [
          { role: 'system', content: KRONOS_TOOL_INSTRUCTIONS },
          { role: 'user', content: prompt },
        ],
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(45000),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        tool: 'call_gpt_oss_120b',
        provider: 'Groq',
        modelUsed: GROQ_OSS_MODEL,
        ok: false,
        text: '',
        error: payload?.error?.message || `Groq HTTP ${res.status}`,
        latencyMs: Date.now() - started,
      };
    }

    const text = (payload?.choices?.[0]?.message?.content || '').trim();
    return {
      tool: 'call_gpt_oss_120b',
      provider: 'Groq',
      modelUsed: GROQ_OSS_MODEL,
      ok: Boolean(text),
      text,
      error: text ? undefined : 'Groq returned empty completion.',
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      tool: 'call_gpt_oss_120b',
      provider: 'Groq',
      modelUsed: GROQ_OSS_MODEL,
      ok: false,
      text: '',
      error: error instanceof Error ? error.message : String(error),
      latencyMs: Date.now() - started,
    };
  }
}

export async function callUnifiedMixingApi(
  prompt: string,
  taskType = 'general'
): Promise<{
  ok: boolean;
  synthesizedText: string;
  results: ToolExecutionResult[];
}> {
  const apis = getConnectedApis();
  const tasks: Array<Promise<ToolExecutionResult>> = [];
  const enrichedPrompt = `[Task profile: ${taskType}]\n${prompt}`;

  if (apis.gemini) tasks.push(callGeminiSwarm(enrichedPrompt));
  if (apis.openrouter) tasks.push(callNemotronUltra(enrichedPrompt));
  if (apis.groq) tasks.push(callGptOss120b(enrichedPrompt));

  if (tasks.length === 0) {
    return {
      ok: false,
      synthesizedText:
        'No external AI API keys (GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY) are configured in environment secrets yet.',
      results: [],
    };
  }

  const results = await Promise.all(tasks);
  const succeeded = results.filter((r) => r.ok && r.text);

  if (succeeded.length === 0) {
    return {
      ok: false,
      synthesizedText: results.map((r) => `${r.provider}: ${r.error || 'failed'}`).join(' | '),
      results,
    };
  }

  const best = succeeded[0];
  return {
    ok: true,
    synthesizedText: best.text,
    results,
  };
}
