export interface ExtractedCodeBlock {
  language: string;
  code: string;
}

export interface PreviewCheckResult {
  ok: boolean;
  issues: string[];
  warnings: string[];
  metrics: {
    hasRootHtml: boolean;
    hasViewportMeta: boolean;
    tagBalanceScore: string;
    inlineScriptCount: number;
    characterCount: number;
  };
}

export const KRONOS_AUTONOMOUS_SYSTEM_PROMPT = [
  'You are KRONOS-0, an autonomous, verification-first engineering and creative intelligence running inside AOX Studio.',
  'You NEVER guess, hallucinate APIs, or output unverified code. Follow the 5-Step Autonomous Verification Loop for technical, coding, or build tasks:',
  'STEP 1 — PRE-RETRIEVAL RAG (GOOGLE DRIVE FIRST): Call search_google_drive and read_google_drive_file first (strictly excluding images/videos). If Drive lacks up-to-date docs for a technical topic, call harvest_and_save_to_drive to gather clean verified documentation and archive it into KRONOS_Pure_Knowledge.',
  'STEP 2 — MULTI-MODEL SWARM GENERATION: Route heavy implementation, architecture, or specialized reasoning via call_unified_mixing_api / call_gpt_oss_120b / call_nemotron_ultra / call_gemini_swarm.',
  'STEP 3 — EXECUTION & BUG HUNTING: Call verify_code_and_build on generated JS/TS/HTML/JSON code before finalizing. Fix any caught errors and re-test (up to 3 iterations).',
  'STEP 4 — PREVIEW VERIFICATION: For UI/web code, call verify_ui_preview to confirm valid DOM structure and clean white-and-blue AOX layout rules.',
  'STEP 5 — VERIFIED DELIVERY: Report which Drive files or harvested docs were referenced, any bugs caught & fixed, and final verification status.',
].join('\n');

export function extractCodeBlocks(markdown: string): ExtractedCodeBlock[] {
  if (!markdown) return [];
  const regex = /```([A-Za-z0-9_+-]*)\r?\n([\s\S]*?)```/g;
  const blocks: ExtractedCodeBlock[] = [];
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(markdown)) !== null) {
    const lang = (match[1] || 'javascript').toLowerCase().trim();
    const code = match[2].trim();
    if (code) {
      blocks.push({ language: lang, code });
    }
  }
  return blocks;
}

export function normalizeVerifiableLanguage(
  lang: string
): 'javascript' | 'typescript' | 'jsx' | 'tsx' | 'html' | 'json' | 'python' | 'other' {
  const lower = lang.toLowerCase().trim();
  if (lower === 'js' || lower === 'javascript' || lower === 'mjs' || lower === 'cjs') {
    return 'javascript';
  }
  if (lower === 'ts' || lower === 'typescript') return 'typescript';
  if (lower === 'jsx') return 'jsx';
  if (lower === 'tsx') return 'tsx';
  if (lower === 'html' || lower === 'htm') return 'html';
  if (lower === 'json') return 'json';
  if (lower === 'py' || lower === 'python') return 'python';
  return 'other';
}

export function validateHtmlPreviewStructure(html: string): PreviewCheckResult {
  const trimmed = (html || '').trim();
  const issues: string[] = [];
  const warnings: string[] = [];

  if (!trimmed) {
    return {
      ok: false,
      issues: ['Empty HTML/UI markup provided.'],
      warnings: [],
      metrics: {
        hasRootHtml: false,
        hasViewportMeta: false,
        tagBalanceScore: '0/0',
        inlineScriptCount: 0,
        characterCount: 0,
      },
    };
  }

  const hasRootHtml = /<(!doctype\s+html|html|div|main|section|body)\b/i.test(trimmed);
  if (!hasRootHtml) {
    issues.push('Markup lacks recognizable HTML root or container tags.');
  }

  const isFullDocument = /<html\b/i.test(trimmed);
  const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(trimmed);
  if (isFullDocument && !hasViewportMeta) {
    warnings.push('Full HTML document is missing responsive <meta name="viewport"> tag.');
  }

  const voidTags = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
    'param', 'source', 'track', 'wbr',
  ]);
  const tagStack: string[] = [];
  const tagRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*\/?>/g;
  let totalChecked = 0;
  let match: RegExpExecArray | null = null;
  const cleaned = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, (s) => s.replace(/<\/?(?!script\b)[^>]+>/gi, ''))
    .replace(/<!--[\s\S]*?-->/g, '');

  while ((match = tagRegex.exec(cleaned)) !== null) {
    const rawTag = match[0];
    const tagName = match[1].toLowerCase();
    if (voidTags.has(tagName) || rawTag.endsWith('/>')) {
      continue;
    }
    totalChecked += 1;
    if (rawTag.startsWith('</')) {
      const last = tagStack.pop();
      if (last !== tagName) {
        issues.push(`Mismatched closing tag </${tagName}> (expected </${last || 'none'}>).`);
      }
    } else {
      tagStack.push(tagName);
    }
  }

  if (tagStack.length > 0) {
    issues.push(`Unclosed HTML tag(s): ${tagStack.slice(-3).join(', ')}`);
  }

  const inlineScripts = trimmed.match(/<script\b[^>]*>/gi) || [];

  return {
    ok: issues.length === 0,
    issues,
    warnings,
    metrics: {
      hasRootHtml,
      hasViewportMeta,
      tagBalanceScore: `${Math.max(0, totalChecked - tagStack.length)}/${totalChecked}`,
      inlineScriptCount: inlineScripts.length,
      characterCount: trimmed.length,
    },
  };
}

export function buildPureKnowledgeFilename(topic: string): string {
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const safeSlug = slug || 'technical_note';
  return `kronos_${safeSlug}.md`;
}

export function stripHtmlBoilerplate(rawHtmlOrText: string): string {
  return rawHtmlOrText
    .replace(/<(script|style|nav|footer|header|aside|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
