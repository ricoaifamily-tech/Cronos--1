import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KRONOS_AUTONOMOUS_SYSTEM_PROMPT,
  extractCodeBlocks,
  normalizeVerifiableLanguage,
  validateHtmlPreviewStructure,
  buildPureKnowledgeFilename,
  stripHtmlBoilerplate,
} from './kronosVerifier';

test('KRONOS_AUTONOMOUS_SYSTEM_PROMPT includes all 5 verification steps', () => {
  assert.match(KRONOS_AUTONOMOUS_SYSTEM_PROMPT, /STEP 1/);
  assert.match(KRONOS_AUTONOMOUS_SYSTEM_PROMPT, /STEP 2/);
  assert.match(KRONOS_AUTONOMOUS_SYSTEM_PROMPT, /STEP 3/);
  assert.match(KRONOS_AUTONOMOUS_SYSTEM_PROMPT, /STEP 4/);
  assert.match(KRONOS_AUTONOMOUS_SYSTEM_PROMPT, /STEP 5/);
});

test('extractCodeBlocks extracts fenced blocks with languages', () => {
  const md = '```javascript\nconst x = 1;\n```\n```html\n<div>Hi</div>\n```';
  const blocks = extractCodeBlocks(md);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].language, 'javascript');
  assert.equal(blocks[1].language, 'html');
});

test('normalizeVerifiableLanguage normalizes common aliases', () => {
  assert.equal(normalizeVerifiableLanguage('js'), 'javascript');
  assert.equal(normalizeVerifiableLanguage('ts'), 'typescript');
  assert.equal(normalizeVerifiableLanguage('TSX'), 'tsx');
  assert.equal(normalizeVerifiableLanguage('htm'), 'html');
});

test('validateHtmlPreviewStructure passes valid balanced HTML and catches unclosed tags', () => {
  const valid = validateHtmlPreviewStructure(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><main><h1>AOX</h1></main></body></html>'
  );
  assert.equal(valid.ok, true);

  const broken = validateHtmlPreviewStructure('<div><section><h1>Broken</div>');
  assert.equal(broken.ok, false);
});

test('buildPureKnowledgeFilename creates deterministic markdown slug filenames', () => {
  assert.equal(
    buildPureKnowledgeFilename('Node.js VM & Esbuild Sandbox!'),
    'kronos_node_js_vm_esbuild_sandbox.md'
  );
});

test('stripHtmlBoilerplate removes scripts, styles, nav, and HTML tags', () => {
  const clean = stripHtmlBoilerplate(
    '<nav>Menu</nav><script>alert(1)</script><main><p>Clean&nbsp;Text</p></main>'
  );
  assert.equal(clean.includes('Menu'), false);
  assert.match(clean, /Clean Text/);
});
