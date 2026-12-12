import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatbotPrompt,
  ChatbotRateLimiter,
  extractChatbotApiKey,
  parseChatbotRequest,
  resolveChatbotCorsOrigin,
  verifyApiKeyMatch,
} from './chatbotApi';

test('parseChatbotRequest accepts simple message and defaults to local mode', () => {
  const parsed = parseChatbotRequest({ message: 'Hello chatbot!' });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.mode, 'local');
  assert.equal(parsed.userPrompt, 'Hello chatbot!');
  assert.equal(parsed.maxTokens, 256);
});

test('parseChatbotRequest supports OpenAI-style messages array and systemPrompt clamping', () => {
  const parsed = parseChatbotRequest({
    messages: [
      { role: 'system', content: 'You are ShopBot.' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello! How can I help?' },
      { role: 'user', content: 'What is my order status?' },
    ],
    maxTokens: 9999,
    temperature: -1,
  });

  assert.equal(parsed.ok, true);
  assert.equal(parsed.systemPrompt, 'You are ShopBot.');
  assert.equal(parsed.userPrompt, 'What is my order status?');
  assert.equal(parsed.history.length, 3);
  assert.equal(parsed.maxTokens, 512);
  assert.equal(parsed.temperature, 0);

  const formatted = buildChatbotPrompt(parsed);
  assert.match(formatted, /Website System Instructions:\nYou are ShopBot\./);
  assert.match(formatted, /Conversation Context:\nUser: Hi\nAssistant: Hello!/);
  assert.match(formatted, /User: What is my order status\?/);
});

test('parseChatbotRequest rejects empty or invalid payloads', () => {
  assert.equal(parseChatbotRequest(null).ok, false);
  assert.equal(parseChatbotRequest({ message: '   ' }).ok, false);
  assert.equal(parseChatbotRequest({ messages: [{ role: 'assistant', content: 'Hi' }] }).ok, false);
});

test('verifyApiKeyMatch uses constant-time comparison and extractChatbotApiKey reads Bearer or X-API-Key', () => {
  assert.equal(verifyApiKeyMatch('', undefined), true);
  assert.equal(verifyApiKeyMatch('wrong', 'secret-123'), false);
  assert.equal(verifyApiKeyMatch('secret-123', 'secret-123'), true);

  assert.equal(extractChatbotApiKey({ 'x-api-key': 'k1' }), 'k1');
  assert.equal(extractChatbotApiKey({ authorization: 'Bearer k2' }), 'k2');
});

test('resolveChatbotCorsOrigin blocks wildcard when API key is set or allowlist is active', () => {
  assert.equal(
    resolveChatbotCorsOrigin('https://myshop.com', 'https://myshop.com,https://app.myshop.com', true),
    'https://myshop.com'
  );
  assert.equal(
    resolveChatbotCorsOrigin('https://evil.com', 'https://myshop.com', true),
    null
  );
  assert.equal(resolveChatbotCorsOrigin(undefined, undefined, true), null);
  assert.equal(resolveChatbotCorsOrigin(undefined, undefined, false), '*');
});

test('ChatbotRateLimiter enforces per-client window caps', () => {
  const limiter = new ChatbotRateLimiter(2, 1000);
  assert.equal(limiter.check('1.2.3.4', 100).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 200).allowed, true);
  const blocked = limiter.check('1.2.3.4', 300);
  assert.equal(blocked.allowed, false);
  assert.equal(limiter.check('1.2.3.4', 1500).allowed, true);
});
