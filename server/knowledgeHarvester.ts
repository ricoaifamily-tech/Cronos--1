import {
  buildPureKnowledgeFilename,
  stripHtmlBoilerplate,
} from '../src/utils/kronosVerifier';
import { createGeminiClient } from './swarmTools';
import {
  savePureDataToDrive,
  type DriveRequestOverrides,
} from './driveArchive';
import type { DriveFileSummary } from '../src/utils/driveArchive';

export interface HarvestResult {
  ok: boolean;
  topic: string;
  filename: string;
  markdown: string;
  sources: Array<{ title: string; uri: string }>;
  savedToDrive: boolean;
  deduplicated?: boolean;
  driveFile?: DriveFileSummary;
  error?: string;
}

export async function harvestAndSaveToDrive(
  input: {
    topic: string;
    query?: string;
    saveToDrive?: boolean;
  },
  driveOverrides: DriveRequestOverrides = {}
): Promise<HarvestResult> {
  const topic = (input.topic || input.query || 'technical_spec').trim();
  const searchQuery = (input.query || topic).trim();
  const filename = buildPureKnowledgeFilename(topic);
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    return {
      ok: false,
      topic,
      filename,
      markdown: '',
      sources: [],
      savedToDrive: false,
      error: 'GEMINI_API_KEY is required for web-grounded Pure Knowledge harvesting.',
    };
  }

  const ai = createGeminiClient(apiKey);
  const candidateModels = ['gemini-2.5-flash', 'gemini-4-hydrogen'];
  let rawMarkdown = '';
  let sources: Array<{ title: string; uri: string }> = [];
  let lastError = 'Search-grounded harvest failed.';

  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          `Research official documentation, API specifications, and verified runnable code patterns for: "${searchQuery}".`,
          'Produce PURE structured Markdown only: no conversational fluff, no ads, no navigation text.',
          'Include: (1) Concise Technical Overview, (2) Exact API / Configuration Specs, (3) Verified Runnable Code Examples, (4) Edge Cases & Pitfalls.',
        ].join('\n'),
        config: {
          tools: [{ googleSearch: {} }],
          temperature: 0.15,
        },
      });

      const candidateText = stripHtmlBoilerplate(response.text || '');
      if (candidateText) {
        rawMarkdown = candidateText;
        const chunks =
          response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        sources = chunks
          .map((c) => c.web)
          .filter((w): w is { title?: string; uri?: string } => Boolean(w?.uri))
          .map((w) => ({
            title: w.title || 'Reference',
            uri: w.uri || '',
          }));
        break;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  if (!rawMarkdown) {
    return {
      ok: false,
      topic,
      filename,
      markdown: '',
      sources: [],
      savedToDrive: false,
      error: lastError,
    };
  }

  const formattedMarkdown = [
    `# KRONOS Pure Knowledge: ${topic}`,
    `> Harvested: ${new Date().toISOString()}`,
    '',
    rawMarkdown,
    ...(sources.length > 0
      ? [
          '',
          '## Verified Sources',
          ...sources.map((s) => `- [${s.title}](${s.uri})`),
        ]
      : []),
  ].join('\n');

  let savedToDrive = false;
  let deduplicated = false;
  let driveFile: DriveFileSummary | undefined;
  let driveWarning: string | undefined;

  if (input.saveToDrive !== false) {
    const upload = await savePureDataToDrive(
      {
        filename,
        content: formattedMarkdown,
        mimeType: 'text/markdown',
        folderName: 'KRONOS_Pure_Knowledge',
      },
      driveOverrides
    );
    savedToDrive = upload.ok;
    deduplicated = Boolean(upload.deduplicated);
    driveFile = upload.file;
    if (!upload.ok) {
      driveWarning = upload.error;
    }
  }

  return {
    ok: true,
    topic,
    filename,
    markdown: formattedMarkdown,
    sources,
    savedToDrive,
    deduplicated,
    driveFile,
    error: driveWarning,
  };
}
