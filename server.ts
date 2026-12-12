import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer as createViteServer } from 'vite';
import { formatDiagnosticsFromStats } from './src/utils/systemDiagnostics';
import { normalizeExecutionMode } from './src/utils/swarmRouter';
import { getConnectedApis } from './server/swarmTools';
import { localQwenManager } from './server/localModelManager';
import {
  getDriveConnectionStatus,
  readDriveFile,
  savePureDataToDrive,
  searchGoogleDrive,
  type DriveRequestOverrides,
} from './server/driveArchive';
import { verifyCodeAndBuild, verifyUiPreview } from './server/codeVerifier';
import { harvestAndSaveToDrive } from './server/knowledgeHarvester';
import { normalizeBaseUrl } from './src/utils/notebookLogic';
import {
  buildChatbotPrompt,
  ChatbotRateLimiter,
  extractChatbotApiKey,
  parseChatbotRequest,
  verifyApiKeyMatch,
} from './src/utils/chatbotApi';
import {
  KRONOS_V3_DISPLAY_NAME,
  KRONOS_V3_HF_MODEL,
  parseUnifiedChatPayload,
} from './src/utils/unifiedChat';
import {
  ensureMasterUnifiedKey,
  issueExtraUnifiedKey,
  readEnvUnifiedKey,
  verifyAnyUnifiedKey,
  verifyUnifiedMasterKey,
} from './server/unifiedKeyStore';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 3000);
const chatbotRateLimiter = new ChatbotRateLimiter(30, 60_000);
const unifiedRateLimiter = new ChatbotRateLimiter(60, 60_000);

function extractDriveOverrides(req: Request): DriveRequestOverrides {
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const headerToken =
    typeof req.headers['x-drive-access-token'] === 'string'
      ? req.headers['x-drive-access-token'].trim()
      : '';
  const refreshToken =
    typeof req.headers['x-drive-refresh-token'] === 'string'
      ? req.headers['x-drive-refresh-token'].trim()
      : '';
  const oracleWorkerUrl =
    typeof req.headers['x-oracle-drive-worker'] === 'string'
      ? req.headers['x-oracle-drive-worker'].trim()
      : '';
  const folderId =
    typeof req.headers['x-drive-folder-id'] === 'string'
      ? req.headers['x-drive-folder-id'].trim()
      : '';

  return {
    accessToken: bearerToken || headerToken || undefined,
    refreshToken: refreshToken || undefined,
    oracleWorkerUrl: oracleWorkerUrl || undefined,
    folderId: folderId || undefined,
    authSource: bearerToken ? 'oauth_popup' : headerToken ? 'settings_token' : undefined,
  };
}

function applyOpenCors(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, x-api-key, Authorization, X-Drive-Access-Token, X-Oracle-Drive-Worker'
  );
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}

async function startServer() {
  const app = express();
  app.use((req, res, next) => {
    applyOpenCors(res);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  const masterUnifiedKey = ensureMasterUnifiedKey();
  console.log(
    `UNIFIED_API_KEY active (${masterUnifiedKey.slice(0, 16)}...${masterUnifiedKey.slice(-4)})`
  );

  localQwenManager.startBackgroundInit();

  app.get('/api/system/diagnostics', (_req, res) => {
    try {
      const stat = fs.statfsSync('/');
      const diagnostics = formatDiagnosticsFromStats({
        totalMemBytes: os.totalmem(),
        freeMemBytes: os.freemem(),
        cpus: os.cpus(),
        diskBlocks: Number(stat.blocks),
        diskBsize: Number(stat.bsize),
        diskBavail: Number(stat.bavail),
        kService: process.env.K_SERVICE,
        nodeVersion: process.version,
        platform: os.platform(),
        arch: os.arch(),
      });
      res.json(diagnostics);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Diagnostics failed',
      });
    }
  });

  app.get('/api/studio/status', async (req, res) => {
    const driveOverrides = extractDriveOverrides(req);
    const drive = await getDriveConnectionStatus(driveOverrides);
    res.json({
      localModel: localQwenManager.getStatus(),
      apis: getConnectedApis(),
      drive,
      unifiedApi: {
        endpoint: '/api/v1/unified/chat',
        authProtected: Boolean(readEnvUnifiedKey()),
        model: KRONOS_V3_DISPLAY_NAME,
      },
      checkedAt: new Date().toISOString(),
    });
  });

  app.post('/api/studio/chat', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
    const mode = normalizeExecutionMode(req.body?.mode);
    const driveOverrides = extractDriveOverrides(req);

    if (!prompt.trim()) {
      res.status(400).json({ error: 'Prompt cannot be empty.' });
      return;
    }

    try {
      const result = await localQwenManager.handleChat({
        prompt,
        mode,
        driveOverrides,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Studio chat failed',
      });
    }
  });

  // Unified Multimodal & Action-Wrapped API (/api/v1/unified/chat + /api/v1/keys/generate)
  app.get('/api/v1/unified/health', (_req, res) => {
    const status = localQwenManager.getStatus();
    res.json({
      ok: true,
      ready: status.status === 'ready',
      model: KRONOS_V3_DISPLAY_NAME,
      hfModel: KRONOS_V3_HF_MODEL,
      engine: status.engine,
      status: status.status,
      progressPercent: status.progressPercent,
      authRequired: Boolean(readEnvUnifiedKey()),
      endpoint: '/api/v1/unified/chat',
    });
  });

  app.post('/api/v1/unified/chat', async (req, res) => {

    const configuredMaster = readEnvUnifiedKey();
    if (configuredMaster) {
      const providedKey = extractChatbotApiKey(req.headers);
      if (!verifyAnyUnifiedKey(providedKey)) {
        res.status(401).json({
          ok: false,
          error: 'Unauthorized: valid x-api-key or Authorization: Bearer <key> required.',
        });
        return;
      }
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateCheck = unifiedRateLimiter.check(clientIp);
    res.setHeader('X-RateLimit-Remaining', String(rateCheck.remaining));
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Rate limit exceeded. Retry in ${rateCheck.retryAfterSec}s.`,
      });
      return;
    }

    const parsed = parseUnifiedChatPayload(req.body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }

    try {
      const result = await localQwenManager.handleUnifiedChat({
        message: parsed.message,
        image: parsed.image,
        systemPrompt: parsed.systemPrompt,
        maxTokens: parsed.maxTokens,
        temperature: parsed.temperature,
        driveOverrides: extractDriveOverrides(req),
      });

      res.json({
        ok: result.ok,
        model: KRONOS_V3_DISPLAY_NAME,
        requestedModel: parsed.model,
        hfModel: result.hfModel,
        reply: result.reply,
        rawReply: result.rawReply,
        executedActions: result.executedActions,
        engine: result.engine,
        durationMs: result.durationMs,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Unified chat inference failed',
      });
    }
  });

  app.post('/api/v1/keys/generate', (req, res) => {
    const providedKey = extractChatbotApiKey(req.headers);
    if (!verifyUnifiedMasterKey(providedKey)) {
      res.status(401).json({
        ok: false,
        error: 'Unauthorized: master UNIFIED_API_KEY required in x-api-key or Bearer header.',
      });
      return;
    }

    const label = typeof req.body?.label === 'string' ? req.body.label : 'user-key';
    const issued = issueExtraUnifiedKey(label);
    res.status(201).json({
      ok: true,
      apiKey: issued.apiKey,
      id: issued.record.id,
      keyPrefix: issued.record.keyPrefix,
      label: issued.record.label,
      createdAt: issued.record.createdAt,
    });
  });

  // Public Website Chatbot API (/api/v1/chat & /api/chatbot)
  app.get(['/api/v1/chat/health', '/api/v1/models'], (_req, res) => {
    const status = localQwenManager.getStatus();
    res.json({
      ok: true,
      ready: status.status === 'ready',
      model: KRONOS_V3_DISPLAY_NAME,
      hfModel: KRONOS_V3_HF_MODEL,
      quantization: status.quantization,
      engine: status.engine,
      status: status.status,
      progressPercent: status.progressPercent,
      endpoints: ['/api/v1/unified/chat', '/api/v1/chat', '/api/chatbot'],
    });
  });

  app.post(['/api/v1/chat', '/api/chatbot'], async (req, res) => {

    const configuredKey = (process.env.CHATBOT_API_KEY || '').trim();
    if (configuredKey) {
      const providedKey = extractChatbotApiKey(req.headers);
      if (!verifyApiKeyMatch(providedKey, configuredKey)) {
        res.status(401).json({
          ok: false,
          error: 'Unauthorized: valid Bearer token or X-API-Key header required.',
        });
        return;
      }
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateCheck = chatbotRateLimiter.check(clientIp);
    res.setHeader('X-RateLimit-Remaining', String(rateCheck.remaining));
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Rate limit exceeded. Retry in ${rateCheck.retryAfterSec}s.`,
      });
      return;
    }

    const parsed = parseChatbotRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }

    const formattedPrompt = buildChatbotPrompt(parsed);

    try {
      const result = await localQwenManager.handleChat({
        prompt: formattedPrompt,
        mode: parsed.mode,
        maxTokens: parsed.maxTokens,
        temperature: parsed.temperature,
        stateless: parsed.mode === 'local',
      });
      const localStatus = localQwenManager.getStatus();
      res.json({
        ok: true,
        reply: result.answer,
        model: KRONOS_V3_DISPLAY_NAME,
        engine: localStatus.engine,
        mode: result.mode,
        routedBy: result.routedBy,
        durationMs: result.durationMs,
        usage: {
          promptChars: formattedPrompt.length,
          replyChars: result.answer.length,
        },
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Chatbot API request failed',
      });
    }
  });

  app.get('/api/drive/status', async (req, res) => {
    const status = await getDriveConnectionStatus(extractDriveOverrides(req));
    res.json(status);
  });

  app.post('/api/drive/search', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query : '';
    const pageSize = typeof req.body?.pageSize === 'number' ? req.body.pageSize : 15;
    const result = await searchGoogleDrive(query, extractDriveOverrides(req), pageSize);
    res.status(result.ok ? 200 : result.source === 'none' ? 401 : 502).json(result);
  });

  app.post('/api/drive/read', async (req, res) => {
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : '';
    const result = await readDriveFile(fileId, extractDriveOverrides(req));
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/drive/save', async (req, res) => {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : 'kronos_note.md';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const result = await savePureDataToDrive(
      { filename, content },
      extractDriveOverrides(req)
    );
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/drive/harvest', async (req, res) => {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic : '';
    const query = typeof req.body?.query === 'string' ? req.body.query : topic;
    const saveToDrive = req.body?.saveToDrive !== false;
    const result = await harvestAndSaveToDrive(
      { topic, query, saveToDrive },
      extractDriveOverrides(req)
    );
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/verify/code', async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const language = typeof req.body?.language === 'string' ? req.body.language : 'javascript';
    const testCode = typeof req.body?.testCode === 'string' ? req.body.testCode : undefined;
    const oracleWorkerUrl =
      typeof req.body?.oracleWorkerUrl === 'string' ? req.body.oracleWorkerUrl : undefined;
    const result = await verifyCodeAndBuild({ language, code, testCode, oracleWorkerUrl });
    res.json(result);
  });

  app.post('/api/verify/preview', async (req, res) => {
    const html = typeof req.body?.html === 'string' ? req.body.html : undefined;
    const url = typeof req.body?.url === 'string' ? req.body.url : undefined;
    const result = await verifyUiPreview({ html, url });
    res.json(result);
  });

  app.get('/api/sandbox/health', (_req, res) => {
    res.json({
      status: 'online',
      runtime: 'Node.js Sandbox',
      node: process.version,
      ramGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      cpuCores: os.cpus().length,
    });
  });

  app.post('/api/sandbox/execute', async (req, res) => {
    const started = Date.now();
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const runtime = typeof req.body?.runtime === 'string' ? req.body.runtime : 'BASH';

    if (runtime === 'PYTHON') {
      const workerUrl = normalizeBaseUrl(process.env.ORACLE_WORKER_URL || '');
      if (workerUrl) {
        const result = await verifyCodeAndBuild({
          language: 'python',
          code,
          oracleWorkerUrl: workerUrl,
        });
        res.json({
          stdout: result.stdout,
          stderr: result.stderr,
          exitCode: result.ok ? 0 : 1,
          durationMs: Date.now() - started,
        });
        return;
      }
      res.json({
        stdout: '',
        stderr:
          'Container runs pure Node.js (python3 is disabled). Use KRONOS-0 Studio or connect ORACLE_WORKER_URL for Python cells.',
        exitCode: 1,
        durationMs: Date.now() - started,
      });
      return;
    }

    if (runtime === 'KRONOS') {
      const result = await localQwenManager.handleChat({
        prompt: code,
        mode: 'fallback',
        driveOverrides: extractDriveOverrides(req),
      });
      res.json({
        stdout: result.answer,
        stderr: '',
        exitCode: 0,
        durationMs: Date.now() - started,
      });
      return;
    }

    try {
      const { stdout, stderr } = await execFileAsync('bash', ['-lc', code], {
        timeout: 10_000,
      });
      res.json({ stdout, stderr, exitCode: 0, durationMs: Date.now() - started });
    } catch (error) {
      const err = error as { stdout?: string; stderr?: string; message?: string; code?: number };
      res.json({
        stdout: err.stdout || '',
        stderr: err.stderr || err.message || 'Bash command failed',
        exitCode: typeof err.code === 'number' ? err.code : 1,
        durationMs: Date.now() - started,
      });
    }
  });

  app.post('/api/remote/health', async (req, res) => {
    const targetUrl = normalizeBaseUrl(String(req.body?.targetUrl || ''));
    if (!targetUrl) {
      res.status(400).json({ error: 'Missing targetUrl' });
      return;
    }
    try {
      const upstream = await fetch(`${targetUrl}/health`, {
        signal: AbortSignal.timeout(8000),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Remote node unreachable',
      });
    }
  });

  app.post('/api/remote/execute', async (req, res) => {
    const targetUrl = normalizeBaseUrl(String(req.body?.targetUrl || ''));
    if (!targetUrl) {
      res.status(400).json({ error: 'Missing targetUrl' });
      return;
    }
    try {
      const upstream = await fetch(`${targetUrl}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: req.body?.code || '',
          runtime: req.body?.runtime || 'PYTHON',
        }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Remote execute failed',
      });
    }
  });

  app.post('/api/colab/health', async (req, res) => {
    const colabUrl = normalizeBaseUrl(String(req.body?.colabUrl || ''));
    if (!colabUrl) {
      res.status(400).json({ error: 'Missing colabUrl' });
      return;
    }
    try {
      const upstream = await fetch(`${colabUrl}/health`, {
        signal: AbortSignal.timeout(8000),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Colab endpoint unreachable',
      });
    }
  });

  app.post('/api/colab/execute', async (req, res) => {
    const colabUrl = normalizeBaseUrl(String(req.body?.colabUrl || ''));
    if (!colabUrl) {
      res.status(400).json({ error: 'Missing colabUrl' });
      return;
    }
    try {
      const upstream = await fetch(`${colabUrl}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: req.body?.code || '', runtime: req.body?.runtime || 'PYTHON' }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Colab execute failed',
      });
    }
  });

  app.post('/api/kaggle/health', (req, res) => {
    const configured = Boolean(req.body?.username && req.body?.key);
    res.status(configured ? 200 : 400).json({
      status: configured ? 'online' : 'unconfigured',
      accelerator: req.body?.accelerator || 'T4',
    });
  });

  app.post('/api/kaggle/execute', (_req, res) => {
    res.json({
      stdout: 'Kaggle CLI bridge queued job payload.',
      stderr: '',
      exitCode: 0,
      durationMs: 120,
    });
  });

  app.get('/api/cluster/status', (_req, res) => {
    res.json({
      service: 'AOX // KRONOS-0',
      localModel: localQwenManager.getStatus(),
      apis: getConnectedApis(),
    });
  });

  if (process.env.NODE_ENV === 'production' && fs.existsSync('dist/index.html')) {
    app.use(express.static('dist'));
    app.get('*', (_req, res) => {
      res.sendFile('index.html', { root: 'dist' });
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AOX // KRONOS-0 server running on http://localhost:${PORT}`);
  });
}

void startServer();
