import vm from 'node:vm';
import { transform as esbuildTransform } from 'esbuild';
import {
  normalizeVerifiableLanguage,
  validateHtmlPreviewStructure,
  type PreviewCheckResult,
} from '../src/utils/kronosVerifier';
import { normalizeBaseUrl } from '../src/utils/notebookLogic';

export interface CodeVerifyResult {
  ok: boolean;
  language: string;
  stage: 'syntax' | 'sandbox' | 'oracle_worker';
  stdout: string;
  stderr: string;
  errors: string[];
  durationMs: number;
}

export interface PreviewVerifyResult extends PreviewCheckResult {
  urlChecked?: string;
  httpStatus?: number;
  durationMs: number;
}

export async function verifyCodeAndBuild(input: {
  language?: string;
  code: string;
  testCode?: string;
  oracleWorkerUrl?: string;
}): Promise<CodeVerifyResult> {
  const started = Date.now();
  const lang = normalizeVerifiableLanguage(input.language || 'javascript');
  const code = (input.code || '').trim();

  if (!code) {
    return {
      ok: false,
      language: lang,
      stage: 'syntax',
      stdout: '',
      stderr: 'Empty code provided.',
      errors: ['Empty code provided.'],
      durationMs: Date.now() - started,
    };
  }

  if (lang === 'json') {
    try {
      JSON.parse(code);
      return {
        ok: true,
        language: 'json',
        stage: 'syntax',
        stdout: 'Valid JSON payload.',
        stderr: '',
        errors: [],
        durationMs: Date.now() - started,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        language: 'json',
        stage: 'syntax',
        stdout: '',
        stderr: msg,
        errors: [msg],
        durationMs: Date.now() - started,
      };
    }
  }

  if (lang === 'html') {
    const htmlCheck = validateHtmlPreviewStructure(code);
    return {
      ok: htmlCheck.ok,
      language: 'html',
      stage: 'syntax',
      stdout: htmlCheck.ok
        ? `HTML structure verified (${htmlCheck.metrics.tagBalanceScore} balanced tags).`
        : '',
      stderr: htmlCheck.issues.join('\n'),
      errors: htmlCheck.issues,
      durationMs: Date.now() - started,
    };
  }

  const workerUrl = normalizeBaseUrl(
    input.oracleWorkerUrl || process.env.ORACLE_WORKER_URL || ''
  );
  if ((lang === 'python' || lang === 'other') && workerUrl) {
    try {
      const res = await fetch(`${workerUrl}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, runtime: lang === 'python' ? 'PYTHON' : 'BASH' }),
        signal: AbortSignal.timeout(15000),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        stdout?: string;
        stderr?: string;
        exitCode?: number;
      };
      const ok = res.ok && (payload.exitCode ?? 0) === 0;
      return {
        ok,
        language: lang,
        stage: 'oracle_worker',
        stdout: payload.stdout || '',
        stderr: payload.stderr || '',
        errors: ok ? [] : [payload.stderr || `Worker exit code ${payload.exitCode}`],
        durationMs: Date.now() - started,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        language: lang,
        stage: 'oracle_worker',
        stdout: '',
        stderr: msg,
        errors: [msg],
        durationMs: Date.now() - started,
      };
    }
  }

  if (lang === 'python' || lang === 'other') {
    return {
      ok: false,
      language: lang,
      stage: 'syntax',
      stdout: '',
      stderr:
        'Container runs pure Node.js (no python3). Connect ORACLE_WORKER_URL for remote Python sandbox verification.',
      errors: ['No Python runtime in pure Node.js container.'],
      durationMs: Date.now() - started,
    };
  }

  const loader = lang === 'tsx' ? 'tsx' : lang === 'jsx' ? 'jsx' : lang === 'typescript' ? 'ts' : 'js';
  const combinedSource = input.testCode?.trim() ? `${code}\n\n${input.testCode}` : code;

  let transformed = '';
  try {
    const out = await esbuildTransform(combinedSource, {
      loader,
      format: 'cjs',
      target: 'node22',
    });
    transformed = out.code;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      language: lang,
      stage: 'syntax',
      stdout: '',
      stderr: msg,
      errors: [msg],
      durationMs: Date.now() - started,
    };
  }

  if (loader === 'tsx' || loader === 'jsx') {
    return {
      ok: true,
      language: lang,
      stage: 'syntax',
      stdout: `esbuild compiled ${lang.toUpperCase()} cleanly (${transformed.length} bytes).`,
      stderr: '',
      errors: [],
      durationMs: Date.now() - started,
    };
  }

  const logs: string[] = [];
  const errs: string[] = [];
  const sandboxExports: Record<string, unknown> = {};
  const sandboxModule = { exports: sandboxExports };

  const context = vm.createContext({
    module: sandboxModule,
    exports: sandboxExports,
    console: {
      log: (...args: unknown[]) => logs.push(args.map((a) => String(a)).join(' ')),
      warn: (...args: unknown[]) => logs.push(args.map((a) => String(a)).join(' ')),
      error: (...args: unknown[]) => errs.push(args.map((a) => String(a)).join(' ')),
    },
    setTimeout,
    clearTimeout,
    URL,
    JSON,
    Math,
    Date,
    Array,
    Object,
    Promise,
  });

  try {
    const script = new vm.Script(transformed, { filename: 'kronos_verify.cjs' });
    script.runInContext(context, { timeout: 2500 });
    return {
      ok: errs.length === 0,
      language: lang,
      stage: 'sandbox',
      stdout: logs.join('\n') || 'Syntax and isolated Node.js vm sandbox check passed.',
      stderr: errs.join('\n'),
      errors: errs,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.stack || error.message : String(error);
    return {
      ok: false,
      language: lang,
      stage: 'sandbox',
      stdout: logs.join('\n'),
      stderr: msg,
      errors: [msg],
      durationMs: Date.now() - started,
    };
  }
}

export async function verifyUiPreview(input: {
  html?: string;
  url?: string;
}): Promise<PreviewVerifyResult> {
  const started = Date.now();
  let html = (input.html || '').trim();
  let httpStatus: number | undefined;
  let urlChecked: string | undefined;

  if (!html && input.url?.trim()) {
    const target = input.url.trim();
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(target)) {
      urlChecked = target;
      try {
        const res = await fetch(target, { signal: AbortSignal.timeout(8000) });
        httpStatus = res.status;
        html = await res.text();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          issues: [`Failed to fetch preview URL ${target}: ${msg}`],
          warnings: [],
          metrics: {
            hasRootHtml: false,
            hasViewportMeta: false,
            tagBalanceScore: '0/0',
            inlineScriptCount: 0,
            characterCount: 0,
          },
          urlChecked,
          httpStatus,
          durationMs: Date.now() - started,
        };
      }
    }
  }

  const check = validateHtmlPreviewStructure(html);
  return {
    ...check,
    urlChecked,
    httpStatus,
    durationMs: Date.now() - started,
  };
}
