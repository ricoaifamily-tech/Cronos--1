import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const KRONOS_KEY_PREFIX = 'ox-kronos-v3-';
export const KRONOS_KEY_TOTAL_LENGTH = 32;

const KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ENV_FILE_PATH = path.resolve('.env');
const EXTRA_KEYS_STORE_PATH = path.resolve('.kronos-keys.json');

export interface IssuedApiKeyRecord {
  id: string;
  label: string;
  keyPrefix: string;
  keyHash: string;
  createdAt: string;
}

export function generateKronosApiKey(): string {
  const randomLen = KRONOS_KEY_TOTAL_LENGTH - KRONOS_KEY_PREFIX.length;
  const bytes = crypto.randomBytes(randomLen);
  let suffix = '';
  for (let i = 0; i < randomLen; i += 1) {
    suffix += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
  }
  return `${KRONOS_KEY_PREFIX}${suffix}`;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function timingSafeHexEquals(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(aHex, 'utf8'), Buffer.from(bHex, 'utf8'));
}

export function readEnvUnifiedKey(): string {
  const live = (process.env.UNIFIED_API_KEY || '').trim();
  if (live) return live;

  if (fs.existsSync(ENV_FILE_PATH)) {
    const content = fs.readFileSync(ENV_FILE_PATH, 'utf8');
    const match = content.match(/^UNIFIED_API_KEY=(.+)$/m);
    if (match && match[1]) {
      const cleaned = match[1].trim().replace(/^["']|["']$/g, '');
      if (cleaned) {
        process.env.UNIFIED_API_KEY = cleaned;
        return cleaned;
      }
    }
  }
  return '';
}

export function ensureMasterUnifiedKey(): string {
  const existing = readEnvUnifiedKey();
  if (existing) {
    return existing;
  }

  const generated = generateKronosApiKey();
  process.env.UNIFIED_API_KEY = generated;

  let nextEnv = '';
  if (fs.existsSync(ENV_FILE_PATH)) {
    const raw = fs.readFileSync(ENV_FILE_PATH, 'utf8');
    if (/^UNIFIED_API_KEY=/m.test(raw)) {
      nextEnv = raw.replace(/^UNIFIED_API_KEY=.*$/m, `UNIFIED_API_KEY=${generated}`);
    } else {
      nextEnv = `${raw.replace(/\n*$/, '\n')}UNIFIED_API_KEY=${generated}\n`;
    }
  } else {
    nextEnv = `UNIFIED_API_KEY=${generated}\n`;
  }

  fs.writeFileSync(ENV_FILE_PATH, nextEnv, { mode: 0o600 });
  return generated;
}

export function loadIssuedKeyRecords(storePath = EXTRA_KEYS_STORE_PATH): IssuedApiKeyRecord[] {
  try {
    if (!fs.existsSync(storePath)) return [];
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as IssuedApiKeyRecord[]) : [];
  } catch {
    return [];
  }
}

export function issueExtraUnifiedKey(
  label = 'user-key',
  storePath = EXTRA_KEYS_STORE_PATH
): { apiKey: string; record: IssuedApiKeyRecord } {
  const apiKey = generateKronosApiKey();
  const cleanLabel =
    String(label || 'user-key')
      .trim()
      .slice(0, 64) || 'user-key';
  const record: IssuedApiKeyRecord = {
    id: crypto.randomUUID(),
    label: cleanLabel,
    keyPrefix: `${apiKey.slice(0, 17)}...${apiKey.slice(-4)}`,
    keyHash: hashApiKey(apiKey),
    createdAt: new Date().toISOString(),
  };

  const existing = loadIssuedKeyRecords(storePath);
  existing.push(record);
  fs.writeFileSync(storePath, JSON.stringify(existing, null, 2), { mode: 0o600 });
  return { apiKey, record };
}

export function verifyUnifiedMasterKey(providedKey: string | undefined): boolean {
  const master = readEnvUnifiedKey();
  const supplied = (providedKey || '').trim();
  if (!master || !supplied) return false;
  return timingSafeHexEquals(hashApiKey(supplied), hashApiKey(master));
}

export function verifyAnyUnifiedKey(
  providedKey: string | undefined,
  storePath = EXTRA_KEYS_STORE_PATH
): boolean {
  const supplied = (providedKey || '').trim();
  if (!supplied) return false;
  if (verifyUnifiedMasterKey(supplied)) return true;

  const suppliedHash = hashApiKey(supplied);
  const records = loadIssuedKeyRecords(storePath);
  return records.some((rec) => timingSafeHexEquals(suppliedHash, rec.keyHash));
}
