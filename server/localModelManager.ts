import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  AutoModelForImageTextToText,
  AutoProcessor,
  RawImage,
  env,
} from '@huggingface/transformers';
import {
  classifyPromptIntent,
  getSequentialToolOrder,
  normalizeExecutionMode,
  stripQwenThinkTags,
  type ExecutionMode,
  type LocalModelStatus,
  type PromptIntentResult,
  type SwarmToolName,
  type ToolExecutionResult,
} from '../src/utils/swarmRouter';
import {
  extractCodeBlocks,
  KRONOS_AUTONOMOUS_SYSTEM_PROMPT,
} from '../src/utils/kronosVerifier';
import { isDriveArchiveIntent } from '../src/utils/driveArchive';
import {
  formatUnifiedCombinedReply,
  KRONOS_V3_DISPLAY_NAME,
  KRONOS_V3_HF_MODEL,
  parseUnifiedActions,
  UNIFIED_SYSTEM_WRAPPER,
  type ExecutedUnifiedAction,
  type ParsedUnifiedAction,
} from '../src/utils/unifiedChat';
import {
  callGeminiSwarm,
  callGptOss120b,
  callNemotronUltra,
  callUnifiedMixingApi,
  getConnectedApis,
} from './swarmTools';
import {
  readDriveFile,
  savePureDataToDrive,
  searchGoogleDrive,
  type DriveRequestOverrides,
} from './driveArchive';
import { verifyCodeAndBuild, verifyUiPreview } from './codeVerifier';
import { harvestAndSaveToDrive } from './knowledgeHarvester';

const DEFAULT_CACHE_DIR = process.env.AOX_MODEL_CACHE_DIR || '/tmp/aox-models';
const DEFAULT_MODEL_ID = process.env.KRONOS_MODEL_ID || KRONOS_V3_HF_MODEL;

interface LoadedKronosRuntime {
  processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
  model: Awaited<ReturnType<typeof AutoModelForImageTextToText.from_pretrained>>;
}

class LocalKronosV3Manager {
  private status: LocalModelStatus = {
    modelId: DEFAULT_MODEL_ID,
    fileName: KRONOS_V3_DISPLAY_NAME,
    quantization: 'Q4/INT8 ONNX',
    engine: 'transformers',
    status: 'initializing',
    progressPercent: 0,
    downloadedMb: 0,
    totalMb: 328,
    ramBudgetGb: 1.2,
    detail: 'Initializing Kronos - V3 (SmolVLM2-500M-Video-Instruct ONNX CPU)...',
  };

  private initStarted = false;
  private initPromise: Promise<void> | null = null;
  private runtime: LoadedKronosRuntime | null = null;
  private inferenceLock: Promise<unknown> = Promise.resolve();
  private activeDriveOverrides: DriveRequestOverrides = {};

  public startBackgroundInit(): void {
    if (this.initStarted) return;
    this.initStarted = true;
    this.initPromise = this.initializeEngine();
  }

  public getStatus(): LocalModelStatus {
    return { ...this.status };
  }

  private async initializeEngine(): Promise<void> {
    if (process.env.DISABLE_LOCAL_MODEL_DOWNLOAD === 'true') {
      this.status = {
        ...this.status,
        engine: 'router-fallback',
        status: 'fallback',
        detail: 'Pure Node.js router active (local ONNX download disabled).',
      };
      return;
    }

    const managerSelf = this;
    let initTerminal = false;
    try {
      fs.mkdirSync(DEFAULT_CACHE_DIR, { recursive: true });
      env.cacheDir = DEFAULT_CACHE_DIR;
      env.allowLocalModels = true;
      env.allowRemoteModels = true;

      if (!process.env.OMP_NUM_THREADS) {
        process.env.OMP_NUM_THREADS = '2';
      }

      const requiredOnnxFiles = [
        { rel: 'onnx/embed_tokens_int8.onnx', minBytes: 40_000_000 },
        { rel: 'onnx/vision_encoder_q4.onnx', minBytes: 55_000_000 },
        { rel: 'onnx/decoder_model_merged_q4.onnx', minBytes: 200_000_000 },
      ];

      this.status.engine = 'transformers';
      this.status.status = 'downloading';
      this.status.detail = `Checking ${DEFAULT_MODEL_ID} quantized ONNX shards...`;

      let totalExpectedBytes = 328 * 1024 * 1024;
      let completedBytes = 0;

      // Clean truncated cache files and stream missing ONNX shards atomically via .part -> rename
      const shardMetas: Array<{
        rel: string;
        destPath: string;
        url: string;
        expectedBytes: number;
      }> = [];

      for (const item of requiredOnnxFiles) {
        const destPath = path.join(DEFAULT_CACHE_DIR, DEFAULT_MODEL_ID, item.rel);
        const url = `https://huggingface.co/${DEFAULT_MODEL_ID}/resolve/main/${item.rel}`;
        let expectedBytes = item.minBytes;

        try {
          const headRes = await fetch(url, {
            method: 'HEAD',
            redirect: 'follow',
            signal: AbortSignal.timeout(15_000),
          });
          const lenHeader = headRes.headers.get('content-length');
          if (lenHeader && Number(lenHeader) > 0) {
            expectedBytes = Number(lenHeader);
          }
        } catch {
          // Use minBytes floor if HEAD fails
        }

        if (fs.existsSync(destPath)) {
          const size = fs.statSync(destPath).size;
          if (size < expectedBytes) {
            console.warn(
              `[Kronos - V3] Removing truncated cache file ${item.rel} (${size} < ${expectedBytes} bytes)`
            );
            fs.rmSync(destPath, { force: true });
          }
        }

        shardMetas.push({ rel: item.rel, destPath, url, expectedBytes });
      }

      totalExpectedBytes = Math.max(
        1,
        shardMetas.reduce((acc, s) => acc + s.expectedBytes, 0)
      );
      const totalMb = Math.round(totalExpectedBytes / (1024 * 1024));
      this.status.totalMb = totalMb;

      for (const shard of shardMetas) {
        if (fs.existsSync(shard.destPath)) {
          completedBytes += fs.statSync(shard.destPath).size;
          const loadedMb = Math.round(completedBytes / (1024 * 1024));
          this.status.downloadedMb = loadedMb;
          this.status.progressPercent = Math.min(95, Math.round((completedBytes / totalExpectedBytes) * 100));
          continue;
        }

        fs.mkdirSync(path.dirname(shard.destPath), { recursive: true });
        const partPath = `${shard.destPath}.part`;
        fs.rmSync(partPath, { force: true });

        console.log(`[Kronos - V3] Streaming ${shard.rel} to disk...`);
        const res = await fetch(shard.url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(180_000),
        });
        if (!res.ok || !res.body) {
          throw new Error(`HTTP ${res.status} fetching ${shard.rel}`);
        }

        const contentLen = Number(res.headers.get('content-length') || shard.expectedBytes);
        let fileLoaded = 0;
        const reader = res.body.getReader();
        const stream = new Readable({
          async read() {
            try {
              const { done, value } = await reader.read();
              if (done) {
                this.push(null);
                return;
              }
              fileLoaded += value.byteLength;
              const currentTotal = completedBytes + fileLoaded;
              const loadedMb = Math.round(currentTotal / (1024 * 1024));
              if (!initTerminal) {
                managerSelf.status.status = 'downloading';
                managerSelf.status.downloadedMb = loadedMb;
                managerSelf.status.totalMb = totalMb;
                managerSelf.status.progressPercent = Math.min(
                  95,
                  Math.round((currentTotal / totalExpectedBytes) * 100)
                );
                managerSelf.status.detail = `Downloading Kronos - V3 ONNX (${loadedMb}/${totalMb} MB)...`;
              }
              this.push(Buffer.from(value));
            } catch (err) {
              this.destroy(err instanceof Error ? err : new Error(String(err)));
            }
          },
        });

        await pipeline(stream, fs.createWriteStream(partPath));
        const finalSize = fs.statSync(partPath).size;
        if (contentLen > 0 && finalSize < contentLen) {
          fs.rmSync(partPath, { force: true });
          throw new Error(`Incomplete download for ${shard.rel}: ${finalSize}/${contentLen} bytes`);
        }
        fs.renameSync(partPath, shard.destPath);
        completedBytes += finalSize;
      }

      const fileProgress = new Map<string, { loaded: number; total: number }>();

      const onProgress = (info: {
        status?: string;
        file?: string;
        loaded?: number;
        total?: number;
      }) => {
        if (initTerminal || !info.file) return;
        if (typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0) {
          fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
          let sumLoaded = 0;
          let sumTotal = 0;
          for (const entry of fileProgress.values()) {
            sumLoaded += entry.loaded;
            sumTotal += entry.total;
          }
          const loadedMb = Math.max(this.status.downloadedMb, Math.round(sumLoaded / (1024 * 1024)));
          const totalMbNow = Math.max(this.status.totalMb, Math.round(sumTotal / (1024 * 1024)));
          this.status.downloadedMb = loadedMb;
          this.status.totalMb = totalMbNow;
        }
      };

      this.status.status = 'loading';
      this.status.progressPercent = 96;
      this.status.detail = `Loading processor from ${DEFAULT_MODEL_ID}...`;
      console.log(`[Kronos - V3] Loading processor from ${DEFAULT_MODEL_ID}...`);

      const processor = await AutoProcessor.from_pretrained(DEFAULT_MODEL_ID, {
        progress_callback: onProgress,
      });

      this.status.status = 'loading';
      this.status.progressPercent = 98;
      this.status.detail = 'Initializing quantized CPU ONNX sessions (<1.2 GB RAM)...';
      console.log('[Kronos - V3] Creating quantized CPU ONNX sessions...');

      const model = await AutoModelForImageTextToText.from_pretrained(DEFAULT_MODEL_ID, {
        device: 'cpu',
        dtype: {
          embed_tokens: 'int8',
          vision_encoder: 'q4',
          decoder_model_merged: 'q4',
        },
        session_options: {
          intraOpNumThreads: 2,
          interOpNumThreads: 1,
          enableCpuMemArena: false,
          enableMemPattern: false,
        },
        progress_callback: onProgress,
      } as Parameters<typeof AutoModelForImageTextToText.from_pretrained>[1]);

      initTerminal = true;
      this.runtime = { processor, model };
      this.status.engine = 'transformers';
      this.status.status = 'ready';
      this.status.progressPercent = 100;
      this.status.downloadedMb = Math.max(this.status.downloadedMb, totalMb);
      this.status.detail = 'Kronos - V3 (SmolVLM2-500M · Q4/INT8 ONNX CPU) ready.';
      console.log('[Kronos - V3] Ready on CPU.');
      return;
    } catch (error) {
      initTerminal = true;
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[Kronos - V3] Init error:', msg);
      this.status = {
        ...this.status,
        engine: 'router-fallback',
        status: 'fallback',
        detail: `ONNX initialization fallback (${msg.slice(0, 90)})`,
      };
    }
  }

  private async enqueueInference<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.inferenceLock.then(fn, fn);
    this.inferenceLock = run.catch(() => undefined);
    return run;
  }

  public async generateKronosReply(input: {
    message: string;
    image?: string;
    systemPrompt?: string;
    maxTokens?: number;
    temperature?: number;
  }): Promise<{ ok: boolean; text: string; engine: string }> {
    if (!this.initStarted) {
      this.startBackgroundInit();
    }
    if (this.initPromise && !this.runtime) {
      await this.initPromise.catch(() => undefined);
    }

    if (!this.runtime) {
      return {
        ok: false,
        text: `Kronos - V3 local ONNX runtime is not ready (${this.status.status}: ${this.status.detail}).`,
        engine: this.status.engine,
      };
    }

    const maxTokens = Math.min(512, Math.max(16, input.maxTokens ?? 96));
    const temperature = Math.min(1.2, Math.max(0, input.temperature ?? 0.2));

    return this.enqueueInference(async () => {
      if (!this.runtime) {
        return { ok: false, text: 'Kronos - V3 runtime unavailable.', engine: this.status.engine };
      }

      const { processor, model } = this.runtime;
      const userContent: Array<{ type: string; text?: string }> = [];
      if (input.image) {
        userContent.push({ type: 'image' });
      }
      userContent.push({ type: 'text', text: input.message });

      const messages = [
        ...(input.systemPrompt
          ? [{ role: 'system', content: [{ type: 'text', text: input.systemPrompt }] }]
          : []),
        { role: 'user', content: userContent },
      ];

      const formattedPrompt = processor.apply_chat_template(messages as never, {
        add_generation_prompt: true,
      }) as string;

      let modelInputs: Record<string, unknown>;
      if (input.image) {
        const rawImage = await RawImage.read(input.image);
        modelInputs = await (
          processor as unknown as (
            text: string,
            images: unknown[]
          ) => Promise<Record<string, unknown>>
        )(formattedPrompt, [rawImage]);
      } else {
        if (!processor.tokenizer) {
          throw new Error('Kronos - V3 processor tokenizer unavailable.');
        }
        modelInputs = processor.tokenizer(formattedPrompt) as unknown as Record<string, unknown>;
      }

      const inputIdsTensor = modelInputs.input_ids as { dims?: number[] } | undefined;
      const promptTokenLen = inputIdsTensor?.dims?.[1] ?? 0;

      const outputs = (await model.generate({
        ...(modelInputs as Record<string, never>),
        max_new_tokens: maxTokens,
        repetition_penalty: 1.15,
        no_repeat_ngram_size: 3,
        do_sample: temperature > 0.05,
        ...(temperature > 0.05 ? { temperature } : {}),
      } as Parameters<typeof model.generate>[0])) as {
        slice?: (a: null, b: [number, null]) => unknown;
      };

      const sliced =
        promptTokenLen > 0 && typeof outputs?.slice === 'function'
          ? outputs.slice(null, [promptTokenLen, null])
          : outputs;

      const decoded = processor.batch_decode(sliced as never, {
        skip_special_tokens: true,
      });

      const text = stripQwenThinkTags(String(decoded?.[0] || '')).trim();
      return {
        ok: Boolean(text),
        text: text || 'Kronos - V3 ready.',
        engine: 'transformers-onnx-cpu',
      };
    });
  }

  private async executeUnifiedAction(
    action: ParsedUnifiedAction,
    driveOverrides: DriveRequestOverrides
  ): Promise<ExecutedUnifiedAction> {
    const started = Date.now();

    if (action.type === 'SEARCH_DRIVE') {
      const res = await searchGoogleDrive(action.argument, driveOverrides);
      const output = res.ok
        ? res.files.length > 0
          ? res.files.map((f) => `- ${f.name} (${f.id}) [${f.mimeType}]`).join('\n')
          : 'No matching coding/archive files found in Google Drive.'
        : res.error || 'Google Drive search failed.';
      return {
        type: action.type,
        argument: action.argument,
        ok: res.ok,
        provider: 'Google Drive',
        output,
        latencyMs: Date.now() - started,
      };
    }

    const mixed = await callUnifiedMixingApi(action.argument, 'unified_action');
    const providers =
      mixed.results
        .filter((r) => r.ok)
        .map((r) => `${r.provider} (${r.modelUsed})`)
        .join(' + ') || 'External API Fallback';

    return {
      type: action.type,
      argument: action.argument,
      ok: mixed.ok,
      provider: providers,
      output: mixed.synthesizedText,
      latencyMs: Date.now() - started,
    };
  }

  public async handleUnifiedChat(input: {
    message: string;
    image?: string;
    systemPrompt?: string;
    maxTokens?: number;
    temperature?: number;
    driveOverrides?: DriveRequestOverrides;
  }): Promise<{
    ok: boolean;
    model: string;
    hfModel: string;
    reply: string;
    rawReply: string;
    executedActions: ExecutedUnifiedAction[];
    engine: string;
    durationMs: number;
  }> {
    const started = Date.now();
    const combinedSystem = input.systemPrompt
      ? `${UNIFIED_SYSTEM_WRAPPER}\n\nAdditional Instructions:\n${input.systemPrompt}`
      : UNIFIED_SYSTEM_WRAPPER;

    const generated = await this.generateKronosReply({
      message: input.message,
      image: input.image,
      systemPrompt: combinedSystem,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
    });

    const rawReply = generated.text;
    const { cleanText, actions } = parseUnifiedActions(rawReply);

    const executedActions: ExecutedUnifiedAction[] = [];
    for (const action of actions.slice(0, 3)) {
      const execResult = await this.executeUnifiedAction(
        action,
        input.driveOverrides || {}
      );
      executedActions.push(execResult);
    }

    const reply =
      executedActions.length > 0
        ? formatUnifiedCombinedReply(cleanText, executedActions)
        : rawReply;

    return {
      ok: generated.ok || executedActions.some((a) => a.ok),
      model: KRONOS_V3_DISPLAY_NAME,
      hfModel: DEFAULT_MODEL_ID,
      reply,
      rawReply,
      executedActions,
      engine: generated.engine,
      durationMs: Date.now() - started,
    };
  }

  private async runToolByName(
    tool: SwarmToolName,
    prompt: string,
    extra?: { fileId?: string; html?: string; language?: string; code?: string }
  ): Promise<ToolExecutionResult> {
    const started = Date.now();

    if (tool === 'search_google_drive') {
      const res = await searchGoogleDrive(prompt, this.activeDriveOverrides);
      const summary = res.ok
        ? res.files.length > 0
          ? res.files.map((f) => `- ${f.name} (${f.id}) [${f.mimeType}]`).join('\n')
          : 'No matching non-media files found in Google Drive.'
        : res.error || 'Drive search failed.';
      return {
        tool,
        provider: 'Google Drive',
        modelUsed: 'drive/v3/files',
        ok: res.ok,
        text: summary,
        error: res.ok ? undefined : res.error,
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'read_google_drive_file') {
      const res = await readDriveFile(extra?.fileId || prompt, this.activeDriveOverrides);
      return {
        tool,
        provider: 'Google Drive',
        modelUsed: res.file?.name || 'drive/v3/export',
        ok: res.ok,
        text: res.content,
        error: res.error,
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'harvest_and_save_to_drive') {
      const res = await harvestAndSaveToDrive(
        { topic: prompt, query: prompt, saveToDrive: true },
        this.activeDriveOverrides
      );
      return {
        tool,
        provider: 'Pure Harvester',
        modelUsed: 'gemini-search-grounding',
        ok: res.ok,
        text: res.markdown,
        error: res.error,
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'save_pure_data_to_drive') {
      const res = await savePureDataToDrive(
        {
          filename: extra?.fileId || 'kronos_note.md',
          content: extra?.code || prompt,
        },
        this.activeDriveOverrides
      );
      return {
        tool,
        provider: 'Google Drive',
        modelUsed: 'drive/v3/upload',
        ok: res.ok,
        text: res.ok ? `Saved ${res.file?.name || 'file'} to KRONOS_Pure_Knowledge.` : '',
        error: res.error,
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'verify_code_and_build') {
      const res = await verifyCodeAndBuild({
        language: extra?.language || 'javascript',
        code: extra?.code || prompt,
      });
      return {
        tool,
        provider: 'KRONOS Verifier',
        modelUsed: `node:vm/${res.stage}`,
        ok: res.ok,
        text: res.ok ? res.stdout : res.stderr,
        error: res.ok ? undefined : res.errors.join('\n'),
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'verify_ui_preview') {
      const res = await verifyUiPreview({ html: extra?.html || prompt });
      return {
        tool,
        provider: 'KRONOS Verifier',
        modelUsed: 'dom-structure-validator',
        ok: res.ok,
        text: res.ok
          ? `HTML preview verified (${res.metrics.tagBalanceScore} balanced tags).`
          : res.issues.join('\n'),
        error: res.ok ? undefined : res.issues.join('; '),
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'call_unified_mixing_api') {
      const mixed = await callUnifiedMixingApi(prompt);
      return {
        tool,
        provider: 'Unified Swarm',
        modelUsed:
          mixed.results
            .filter((r) => r.ok)
            .map((r) => r.modelUsed)
            .join(' + ') || 'swarm',
        ok: mixed.ok,
        text: mixed.synthesizedText,
        error: mixed.ok ? undefined : mixed.synthesizedText,
        latencyMs: Date.now() - started,
      };
    }

    if (tool === 'call_nemotron_ultra') return callNemotronUltra(prompt);
    if (tool === 'call_gpt_oss_120b') return callGptOss120b(prompt);
    return callGeminiSwarm(prompt);
  }

  public async handleChat(input: {
    prompt: string;
    mode?: ExecutionMode;
    driveOverrides?: DriveRequestOverrides;
    maxTokens?: number;
    temperature?: number;
    stateless?: boolean;
  }): Promise<{
    answer: string;
    mode: ExecutionMode;
    routedBy: string;
    intent: PromptIntentResult;
    toolResults: ToolExecutionResult[];
    durationMs: number;
  }> {
    const started = Date.now();
    const prompt = (input.prompt || '').trim();
    const mode = normalizeExecutionMode(input.mode);
    const intent = classifyPromptIntent(prompt);
    const toolResults: ToolExecutionResult[] = [];
    this.activeDriveOverrides = input.driveOverrides || {};

    if (mode === 'local') {
      const localRes = await this.generateKronosReply({
        message: prompt,
        systemPrompt:
          'You are Kronos - V3 running locally on CPU via SmolVLM2-500M ONNX inside AOX Studio. Be concise and accurate.',
        maxTokens: input.maxTokens,
        temperature: input.temperature,
      });

      return {
        answer: localRes.text,
        mode,
        routedBy: `${KRONOS_V3_DISPLAY_NAME} (${this.status.quantization} · CPU)`,
        intent,
        toolResults,
        durationMs: Date.now() - started,
      };
    }

    // Step 1: Pre-Retrieval Drive RAG when Drive intent or technical task
    let contextPrefix = '';
    const driveRequested = isDriveArchiveIntent(prompt) || intent.needsExternalSwarm;
    if (driveRequested) {
      const driveSearch = await this.runToolByName('search_google_drive', prompt);
      toolResults.push(driveSearch);
      if (driveSearch.ok && driveSearch.text && !driveSearch.text.startsWith('No matching')) {
        contextPrefix += `\n[Drive Archive Context]\n${driveSearch.text}\n`;
      } else if (intent.category === 'deep_logic' || intent.category === 'architecture') {
        const harvested = await this.runToolByName('harvest_and_save_to_drive', prompt);
        toolResults.push(harvested);
        if (harvested.ok && harvested.text) {
          contextPrefix += `\n[Harvested Documentation]\n${harvested.text.slice(0, 2500)}\n`;
        }
      }
    }

    // Step 2: External Swarm or Local Kronos-V3 Generation
    const apis = getConnectedApis();
    let draftAnswer = '';
    let routedBy = `${KRONOS_V3_DISPLAY_NAME} (Autonomous Router)`;

    if (mode === 'swarm' || (intent.needsExternalSwarm && (apis.gemini || apis.openrouter || apis.groq))) {
      const augmentedPrompt = `${KRONOS_AUTONOMOUS_SYSTEM_PROMPT}\n${contextPrefix}\nUser Request:\n${prompt}`;
      if (mode === 'swarm') {
        const mixed = await callUnifiedMixingApi(augmentedPrompt, intent.category);
        toolResults.push(...mixed.results);
        draftAnswer = mixed.synthesizedText;
        routedBy = 'Unified Swarm';
      } else {
        const order = getSequentialToolOrder(intent.recommendedTool, apis);
        for (const toolName of order) {
          const res = await this.runToolByName(toolName, augmentedPrompt);
          toolResults.push(res);
          if (res.ok && res.text) {
            draftAnswer = res.text;
            routedBy = `${res.provider} (${res.modelUsed})`;
            break;
          }
        }
      }
    }

    if (!draftAnswer) {
      const unified = await this.handleUnifiedChat({
        message: contextPrefix ? `${contextPrefix}\n${prompt}` : prompt,
        maxTokens: input.maxTokens,
        temperature: input.temperature,
        driveOverrides: input.driveOverrides,
      });
      draftAnswer = unified.reply;
      routedBy = `${KRONOS_V3_DISPLAY_NAME} (${unified.engine})`;
      for (const act of unified.executedActions) {
        toolResults.push({
          tool: act.type === 'SEARCH_DRIVE' ? 'search_google_drive' : 'call_unified_mixing_api',
          provider: act.type === 'SEARCH_DRIVE' ? 'Google Drive' : 'Unified Swarm',
          modelUsed: act.provider,
          ok: act.ok,
          text: act.output,
          latencyMs: act.latencyMs,
        });
      }
    }

    // Step 3 & 4: Self-Verification on extracted code/HTML blocks
    if (draftAnswer) {
      const blocks = extractCodeBlocks(draftAnswer);
      for (const block of blocks.slice(0, 2)) {
        if (block.language === 'html' || block.language === 'htm') {
          const preview = await this.runToolByName('verify_ui_preview', block.code, {
            html: block.code,
          });
          toolResults.push(preview);
        } else if (
          ['js', 'javascript', 'ts', 'typescript', 'jsx', 'tsx', 'json'].includes(
            block.language
          )
        ) {
          const check = await this.runToolByName('verify_code_and_build', block.code, {
            language: block.language,
            code: block.code,
          });
          toolResults.push(check);
        }
      }
    }

    return {
      answer: draftAnswer,
      mode,
      routedBy,
      intent,
      toolResults,
      durationMs: Date.now() - started,
    };
  }
}

export const localQwenManager = new LocalKronosV3Manager();
