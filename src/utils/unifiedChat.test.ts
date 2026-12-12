import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KRONOS_V3_DISPLAY_NAME,
  formatUnifiedCombinedReply,
  isValidUnifiedImageInput,
  parseUnifiedActions,
  parseUnifiedChatPayload,
} from './unifiedChat';

test('parseUnifiedChatPayload validates message, optional image, and defaults model to Kronos - V3', () => {
  const parsed = parseUnifiedChatPayload({
    message: 'Say hello as Kronos - V3 in 5 words',
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.model, KRONOS_V3_DISPLAY_NAME);
  assert.equal(parsed.message, 'Say hello as Kronos - V3 in 5 words');
  assert.equal(parsed.image, undefined);

  const imageOnly = parseUnifiedChatPayload({
    image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
  });
  assert.equal(imageOnly.ok, true);
  assert.equal(imageOnly.message, 'Describe this image concisely.');
});

test('parseUnifiedChatPayload rejects empty messages and invalid image URIs', () => {
  assert.equal(parseUnifiedChatPayload(null).ok, false);
  assert.equal(parseUnifiedChatPayload({ message: '   ' }).ok, false);
  assert.equal(
    parseUnifiedChatPayload({ message: 'Look', image: 'javascript:alert(1)' }).ok,
    false
  );
  assert.equal(isValidUnifiedImageInput('https://example.com/photo.jpg'), true);
});

test('parseUnifiedActions extracts SEARCH_DRIVE and CALL_API tags cleanly', () => {
  const sample = [
    'Checking your archive now.',
    'ACTION: SEARCH_DRIVE("server.ts backup")',
    "ACTION: CALL_API('Optimize Node.js worker pool')",
  ].join('\n');

  const { cleanText, actions } = parseUnifiedActions(sample);
  assert.equal(cleanText, 'Checking your archive now.');
  assert.deepEqual(
    actions.map((a) => ({ type: a.type, argument: a.argument })),
    [
      { type: 'SEARCH_DRIVE', argument: 'server.ts backup' },
      { type: 'CALL_API', argument: 'Optimize Node.js worker pool' },
    ]
  );
});

test('formatUnifiedCombinedReply combines cleaned model text with auto-executed tool results', () => {
  const combined = formatUnifiedCombinedReply('Here is what I found:', [
    {
      type: 'SEARCH_DRIVE',
      argument: 'package.json',
      ok: true,
      provider: 'Google Drive',
      output: '- package.json (file_123)',
      latencyMs: 42,
    },
  ]);

  assert.match(combined, /^Here is what I found:/);
  assert.match(combined, /\[Google Drive Search \("package\.json"\)\]/);
  assert.match(combined, /- package\.json \(file_123\)/);
});
