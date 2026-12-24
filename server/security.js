// APEX ZONE — Account Security, Password Hashing, Sessions, TOTP 2FA, CORS, Nonce & Backup Module
// Uses Node.js built-in memory-hard scrypt (zero native deps), SHA-256 hashed tokens, CSPRNG,
// timing-safe comparisons, RFC 6238 TOTP, and checksummed atomic backups with 0600 permissions.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SECURITY_CONSTANTS = {
  SCRYPT_N: 16384,
  SCRYPT_R: 8,
  SCRYPT_P: 1,
  SCRYPT_KEYLEN: 64,
  SESSION_TTL_MS: 7 * 24 * 60 * 60 * 1000, // 7 days
  RECOVERY_TTL_MS: 15 * 60 * 1000,         // 15 minutes
  VERIFY_TTL_MS: 24 * 60 * 60 * 1000,      // 24 hours
  LOGIN_MAX_ATTEMPTS: 5,
  LOGIN_LOCK_MS: 15 * 60 * 1000,           // 15-minute brute-force lockout
  LOGIN_WINDOW_MS: 15 * 60 * 1000,
  MAX_SECURITY_LOGS: 3000,
  MAX_APPEALS: 500,
  MAX_BACKUPS: 10,
};

const COMMON_WEAK_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789',
  'qwerty123', 'letmein1', 'admin123', 'welcome1', 'apexzone',
  'iloveyou1', 'football1', 'monkey123',
]);

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Precomputed dummy hash for constant-time login response when email does not exist
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');
const DUMMY_HASH = `scrypt$${SECURITY_CONSTANTS.SCRYPT_N}$${SECURITY_CONSTANTS.SCRYPT_R}$${SECURITY_CONSTANTS.SCRYPT_P}$${DUMMY_SALT}$${crypto
  .scryptSync('dummy-timing-guard-0', Buffer.from(DUMMY_SALT, 'hex'), SECURITY_CONSTANTS.SCRYPT_KEYLEN, {
    N: SECURITY_CONSTANTS.SCRYPT_N,
    r: SECURITY_CONSTANTS.SCRYPT_R,
    p: SECURITY_CONSTANTS.SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  })
  .toString('hex')}`;

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sanitizeEmail(raw) {
  const s = String(raw || '').trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return '';
  return s;
}

export function sanitizeUsername(raw, fallback = 'PLAYER') {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 14);
  return cleaned || fallback;
}

export function sanitizeText(raw, maxLen = 200) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function validatePasswordStrength(password) {
  const pw = String(password || '');
  if (pw.length < 8) return { ok: false, error: 'Password must be at least 8 characters.' };
  if (pw.length > 128) return { ok: false, error: 'Password must be 128 characters or fewer.' };
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    return { ok: false, error: 'Password must include both letters and numbers.' };
  }
  if (COMMON_WEAK_PASSWORDS.has(pw.toLowerCase())) {
    return { ok: false, error: 'Password is too common. Choose a stronger password.' };
  }
  return { ok: true };
}

/**
 * Memory-hard scrypt password hashing (OWASP-recommended built-in Node.js KDF).
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const { SCRYPT_N: N, SCRYPT_R: r, SCRYPT_P: p, SCRYPT_KEYLEN: keylen } = SECURITY_CONSTANTS;
  const derived = crypto.scryptSync(String(password), salt, keylen, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPasswordHash(password, stored) {
  const target = typeof stored === 'string' && stored.startsWith('scrypt$') ? stored : DUMMY_HASH;
  const isReal = typeof stored === 'string' && stored.startsWith('scrypt$');
  const parts = target.split('$');
  if (parts.length !== 6) return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], 'hex');
  const expected = Buffer.from(parts[5], 'hex');
  if (!N || !r || !p || salt.length < 8 || expected.length < 16) return false;
  try {
    const derived = crypto.scryptSync(String(password || ''), salt, expected.length, {
      N,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
    if (derived.length !== expected.length) return false;
    const match = crypto.timingSafeEqual(derived, expected);
    return isReal && match;
  } catch {
    return false;
  }
}

export function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * RFC 6238 TOTP Two-Factor Authentication (zero external deps).
 */
export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function generateTotpCode(secretBase32, timeMs = Date.now(), stepSec = 30) {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timeMs / 1000 / stepSec);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32, code, timeMs = Date.now(), windowSteps = 1) {
  const clean = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !secretBase32) return false;
  for (let w = -windowSteps; w <= windowSteps; w++) {
    const candidate = generateTotpCode(secretBase32, timeMs + w * 30_000);
    if (timingSafeEqualStr(clean, candidate)) return true;
  }
  return false;
}

export function generateBackupCodes(count = 8) {
  const rawCodes = [];
  const hashes = [];
  for (let i = 0; i < count; i++) {
    const raw = `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    rawCodes.push(raw);
    hashes.push(hashToken(raw));
  }
  return { rawCodes, hashes };
}

export function buildOtpAuthUri({ secret, email, issuer = 'APEX ZONE' }) {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Brute-force login protection tracker (per email + per IP).
 */
export class LoginAttemptGuard {
  constructor() {
    this.entries = new Map();
  }

  _get(key, now) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.lockedUntil && now >= entry.lockedUntil) {
      this.entries.delete(key);
      return null;
    }
    if (!entry.lockedUntil && now - entry.firstFailAt > SECURITY_CONSTANTS.LOGIN_WINDOW_MS) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  check(key, now = Date.now()) {
    const e = this._get(key, now);
    if (e && e.lockedUntil && now < e.lockedUntil) {
      return { allowed: false, retryAfterSec: Math.ceil((e.lockedUntil - now) / 1000) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(key, now = Date.now()) {
    let e = this._get(key, now);
    if (!e) {
      e = { count: 0, firstFailAt: now, lockedUntil: 0 };
      this.entries.set(key, e);
    }
    e.count++;
    if (e.count >= SECURITY_CONSTANTS.LOGIN_MAX_ATTEMPTS) {
      e.lockedUntil = now + SECURITY_CONSTANTS.LOGIN_LOCK_MS;
      return { locked: true, attempts: e.count, lockedUntil: e.lockedUntil };
    }
    return { locked: false, attempts: e.count, lockedUntil: 0 };
  }

  clear(key) {
    this.entries.delete(key);
  }
}

/**
 * Duplicate-request / action replay guard using short-lived nonces.
 */
export class NonceGuard {
  constructor(ttlMs = 60_000, maxSize = 10_000) {
    this.ttlMs = ttlMs;
    this.maxSize = maxSize;
    this.seen = new Map();
  }

  use(scope, nonce, now = Date.now()) {
    const clean = String(nonce || '').trim();
    if (!clean) return true; // Nonce optional for legacy callers; enforced when provided
    if (clean.length > 80) return false;
    const key = `${scope}:${clean}`;
    const prev = this.seen.get(key);
    if (prev && now - prev < this.ttlMs) {
      return false; // Replayed request!
    }
    if (this.seen.size >= this.maxSize) {
      for (const [k, ts] of this.seen.entries()) {
        if (now - ts >= this.ttlMs) this.seen.delete(k);
        if (this.seen.size < this.maxSize * 0.8) break;
      }
    }
    this.seen.set(key, now);
    return true;
  }
}

/**
 * CORS allowlist parser (never blindly reflects arbitrary Origin headers or wildcard '*' in prod).
 */
export function parseAllowedOrigins(envVal = process.env.ALLOWED_ORIGINS || '') {
  const list = String(envVal)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length > 0) return list;
  // Safe localhost defaults for local browser dev
  return [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
  ];
}

export function isOriginAllowed(origin, allowedList) {
  if (!origin) return true; // Same-origin / CLI / non-browser client
  return allowedList.includes(origin);
}

/**
 * Strict atomic backup & checksum-verified restoration helpers.
 */
export function createVerifiedBackup(dbPath, backupDir) {
  if (!fs.existsSync(dbPath)) {
    return { ok: false, error: 'Database file does not exist yet.' };
  }
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  }
  const raw = fs.readFileSync(dbPath, 'utf8');
  // Confirm valid JSON before backing up
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || !parsed.accounts) {
    return { ok: false, error: 'Database payload failed structure validation.' };
  }
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const id = `backup_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(2).toString('hex')}`;
  const dataPath = path.join(backupDir, `${id}.json`);
  const metaPath = path.join(backupDir, `${id}.meta.json`);

  fs.writeFileSync(dataPath, raw, { encoding: 'utf8', mode: 0o600 });
  const meta = {
    id,
    createdAt: Date.now(),
    bytes: Buffer.byteLength(raw, 'utf8'),
    sha256,
    accountsCount: Object.keys(parsed.accounts || {}).length,
    incidentsCount: (parsed.incidents || []).length,
    securityLogsCount: (parsed.securityLogs || []).length,
  };
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), { encoding: 'utf8', mode: 0o600 });

  // Retain only newest MAX_BACKUPS backups
  const metas = listVerifiedBackups(backupDir);
  if (metas.length > SECURITY_CONSTANTS.MAX_BACKUPS) {
    for (const old of metas.slice(SECURITY_CONSTANTS.MAX_BACKUPS)) {
      try { fs.unlinkSync(path.join(backupDir, `${old.id}.json`)); } catch { /* ignore */ }
      try { fs.unlinkSync(path.join(backupDir, `${old.id}.meta.json`)); } catch { /* ignore */ }
    }
  }
  return { ok: true, backup: meta };
}

export function listVerifiedBackups(backupDir) {
  if (!fs.existsSync(backupDir)) return [];
  const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.meta.json'));
  const list = [];
  for (const f of files) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(backupDir, f), 'utf8'));
      if (meta && meta.id) list.push(meta);
    } catch { /* ignore corrupt meta */ }
  }
  return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function verifyAndReadBackup(backupDir, backupId) {
  const cleanId = String(backupId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleanId) return { ok: false, error: 'Invalid backup ID.' };
  const dataPath = path.join(backupDir, `${cleanId}.json`);
  const metaPath = path.join(backupDir, `${cleanId}.meta.json`);
  if (!fs.existsSync(dataPath) || !fs.existsSync(metaPath)) {
    return { ok: false, error: 'Backup not found.' };
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const raw = fs.readFileSync(dataPath, 'utf8');
  const actualSha = crypto.createHash('sha256').update(raw).digest('hex');
  if (!timingSafeEqualStr(actualSha, meta.sha256)) {
    return { ok: false, error: 'Backup integrity check failed (SHA-256 mismatch).' };
  }
  const parsed = JSON.parse(raw);
  if (!parsed || !parsed.accounts || !parsed.season) {
    return { ok: false, error: 'Backup schema validation failed.' };
  }
  return { ok: true, data: parsed, meta };
}
