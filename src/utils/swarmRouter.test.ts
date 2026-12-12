import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_SWARM_MODELS,
  OPENROUTER_NEMOTRON_MODELS,
  GROQ_OSS_MODEL,
  normalizeExecutionMode,
  classifyPromptIntent,
  getSequentialToolOrder,
  isRateLimitOrRetryableStatus,
  stripQwenThinkTags,
  countConnectedApis,
} from './swarmRouter';

test('model constant chains match requested swarm models', () => {
  assert.deepEqual([...GEMINI_SWARM_MODELS], [
    'gemini-4-hydrogen',
    'gemini-4-argon',
    'gemini-4-carbon',
    'antigravity-preview-latest',
  ]);
  assert.equal(OPENROUTER_NEMOTRON_MODELS[0], 'nvidia/nemotron-3-ultra-550b-a55b:free');
  assert.equal(GROQ_OSS_MODEL, 'openai/gpt-oss-120b');
});

test('normalizeExecutionMode supports local, swarm, and defaults to fallback', () => {
  assert.equal(normalizeExecutionMode('local'), 'local');
  assert.equal(normalizeExecutionMode('swarm'), 'swarm');
  assert.equal(normalizeExecutionMode('fallback'), 'fallback');
  assert.equal(normalizeExecutionMode('invalid'), 'fallback');
});

test('classifyPromptIntent routes architecture, coding, deep logic, and general chat correctly', () => {
  const arch = classifyPromptIntent('Design a scalable distributed microservice architecture');
  assert.equal(arch.needsExternalSwarm, true);
  assert.equal(arch.recommendedTool, 'call_nemotron_ultra');
  assert.equal(arch.category, 'architecture');

  const code = classifyPromptIntent('Write a TypeScript function to parse JSON safely');
  assert.equal(code.needsExternalSwarm, true);
  assert.equal(code.recommendedTool, 'call_gpt_oss_120b');
  assert.equal(code.category, 'coding');

  const logic = classifyPromptIntent('Prove the probability theorem step-by-step');
  assert.equal(logic.needsExternalSwarm, true);
  assert.equal(logic.recommendedTool, 'call_gemini_swarm');
  assert.equal(logic.category, 'deep_logic');

  const chat = classifyPromptIntent('Hello, how are you?');
  assert.equal(chat.needsExternalSwarm, false);
  assert.equal(chat.category, 'general');
});

test('getSequentialToolOrder prioritizes configured APIs starting with primary', () => {
  const order = getSequentialToolOrder('call_gpt_oss_120b', {
    gemini: true,
    openrouter: false,
    groq: true,
  });
  assert.deepEqual(order, ['call_gpt_oss_120b', 'call_gemini_swarm']);

  const allUnconfigured = getSequentialToolOrder('call_nemotron_ultra', {
    gemini: false,
    openrouter: false,
    groq: false,
  });
  assert.deepEqual(allUnconfigured, [
    'call_nemotron_ultra',
    'call_gemini_swarm',
    'call_gpt_oss_120b',
  ]);
});

test('isRateLimitOrRetryableStatus detects 429/503/404 and quota messages', () => {
  assert.equal(isRateLimitOrRetryableStatus(429), true);
  assert.equal(isRateLimitOrRetryableStatus(503), true);
  assert.equal(isRateLimitOrRetryableStatus(200, 'RESOURCE_EXHAUSTED quota'), true);
  assert.equal(isRateLimitOrRetryableStatus(401, 'Invalid key'), false);
});

test('stripQwenThinkTags removes internal reasoning blocks', () => {
  assert.equal(stripQwenThinkTags('<think>internal steps</think>Final answer'), 'Final answer');
});

test('countConnectedApis tallies enabled providers', () => {
  assert.equal(countConnectedApis({ gemini: true, openrouter: false, groq: true }), 2);
});
