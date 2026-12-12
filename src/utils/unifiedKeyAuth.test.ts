import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KRONOS_KEY_PREFIX,
  KRONOS_KEY_TOTAL_LENGTH,
  generateKronosApiKey,
  issueExtraUnifiedKey,
  verifyAnyUnifiedKey,
  verifyUnifiedMasterKey,
} from '../../server/unifiedKeyStore';

test('generateKronosApiKey creates exact 32-char ox-kronos-v3- secret key', () => {
  const k1 = generateKronosApiKey();
  const k2 = generateKronosApiKey();
  assert.equal(k1.length, KRONOS_KEY_TOTAL_LENGTH);
  assert.equal(k1.startsWith(KRONOS_KEY_PREFIX), true);
  assert.match(k1, /^ox-kronos-v3-[a-z0-9]{19}$/);
  assert.notEqual(k1, k2);
});

test('master key verification and extra issued key store work without leaking plaintext', () => {
  const prev = process.env.UNIFIED_API_KEY;
  const master = generateKronosApiKey();
  process.env.UNIFIED_API_KEY = master;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kronos-keys-test-'));
  const storePath = path.join(tmpDir, 'keys.json');

  try {
    assert.equal(verifyUnifiedMasterKey(master), true);
    assert.equal(verifyUnifiedMasterKey('ox-kronos-v3-invalidkey000000000'), false);

    const issued = issueExtraUnifiedKey('mobile-client', storePath);
    assert.equal(issued.apiKey.length, 32);
    assert.equal(verifyAnyUnifiedKey(issued.apiKey, storePath), true);
    assert.equal(verifyUnifiedMasterKey(issued.apiKey), false);

    const storedRaw = fs.readFileSync(storePath, 'utf8');
    assert.equal(storedRaw.includes(issued.apiKey), false);
  } finally {
    if (prev === undefined) {
      delete process.env.UNIFIED_API_KEY;
    } else {
      process.env.UNIFIED_API_KEY = prev;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
