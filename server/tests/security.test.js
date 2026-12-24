// APEX ZONE — Comprehensive Account Security, Auth, 2FA, Anti-Exploit & Backup Tests
// Run with: node --test server/tests/security.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GameStore } from '../store.js';
import {
  NonceGuard,
  generateTotpCode,
  isOriginAllowed,
  parseAllowedOrigins,
  validatePasswordStrength,
} from '../security.js';
import {
  validateInventoryAction,
  validateVehicleMovement,
} from '../antiCheat.js';

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex_sec_'));
  const dbPath = path.join(dir, 'db.json');
  const store = new GameStore(dbPath);
  return {
    dir,
    dbPath,
    store,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('registration, scrypt hashing, weak password rejection & zero secret leakage', () => {
  const env = makeTempStore();
  try {
    assert.equal(validatePasswordStrength('short').ok, false);
    assert.equal(validatePasswordStrength('12345678').ok, false);
    assert.equal(validatePasswordStrength('password123').ok, false);
    assert.equal(validatePasswordStrength('ApexZone99').ok, true);

    const reg = env.store.registerAccount({
      email: 'Soldier@Example.COM',
      password: 'StrongPassword99!',
      name: '<SCRIPT>ACE',
      region: 'NA',
      ip: '127.0.0.1',
    });
    assert.equal(reg.ok, true);
    assert.ok(reg.account.passwordHash.startsWith('scrypt$'));
    assert.ok(!reg.account.passwordHash.includes('StrongPassword99!'));
    assert.ok(!reg.account.name.includes('<')); // XSS sanitization
    assert.ok(reg.session.token.length >= 32);

    // Raw session token must NEVER appear in persisted db.json
    const dbRaw = fs.readFileSync(env.dbPath, 'utf8');
    assert.ok(!dbRaw.includes(reg.session.token));
    assert.ok(!dbRaw.includes('StrongPassword99!'));

    // POSIX file permissions should be restricted to owner (0600)
    const mode = fs.statSync(env.dbPath).mode & 0o777;
    assert.equal(mode, 0o600);

    // Duplicate email rejected
    const dup = env.store.registerAccount({
      email: 'soldier@example.com',
      password: 'AnotherPassword1!',
      name: 'CLONE',
    });
    assert.equal(dup.ok, false);

    // publicProfile must never expose sensitive auth fields
    const pub = env.store.publicProfile(reg.account);
    assert.equal(pub.passwordHash, undefined);
    assert.equal(pub.totpSecret, undefined);
    assert.equal(pub.totpBackupHashes, undefined);
    assert.equal(pub.hasPassword, true);
  } finally {
    env.cleanup();
  }
});

test('login brute-force lockout & constant-time unknown email rejection', () => {
  const env = makeTempStore();
  try {
    env.store.registerAccount({ email: 'alpha@example.com', password: 'ValidPass42', name: 'ALPHA' });

    // Unknown email fails with generic message
    const unk = env.store.loginAccount({ email: 'nobody@example.com', password: 'ValidPass42', ip: '10.0.0.1' });
    assert.equal(unk.ok, false);
    assert.equal(unk.error, 'Invalid email or password.');

    // 5 wrong passwords trigger temporary brute-force lock (429)
    for (let i = 0; i < 5; i++) {
      env.store.loginAccount({ email: 'alpha@example.com', password: 'WrongPassword1', ip: '10.0.0.2' });
    }
    const locked = env.store.loginAccount({ email: 'alpha@example.com', password: 'ValidPass42', ip: '10.0.0.2' });
    assert.equal(locked.ok, false);
    assert.equal(locked.status, 429);
    assert.ok(locked.retryAfterSec > 0);
  } finally {
    env.cleanup();
  }
});

test('password recovery anti-enumeration, single-use token, expiration & session revocation', () => {
  const env = makeTempStore();
  try {
    const reg = env.store.registerAccount({ email: 'recover@example.com', password: 'OldPassword1', name: 'REC' });
    const oldToken = reg.session.token;

    // Anti-enumeration: identical message for unknown vs known email
    const rUnknown = env.store.requestPasswordReset('ghost@example.com', '10.0.0.3');
    const rKnown = env.store.requestPasswordReset('recover@example.com', '10.0.0.3');
    assert.equal(rUnknown.message, rKnown.message);
    assert.equal(rUnknown._devToken, null);
    assert.ok(rKnown._devToken);

    // Expired token rejected
    const expired = env.store.confirmPasswordReset({ token: rKnown._devToken, newPassword: 'NewPassword2' }, Date.now() + 20 * 60_000);
    assert.equal(expired.ok, false);

    // Valid token resets password and revokes prior session
    const ok = env.store.confirmPasswordReset({ token: rKnown._devToken, newPassword: 'NewPassword2' });
    assert.equal(ok.ok, true);
    assert.equal(env.store.verifySession(oldToken), null);

    // Reusing the same token is blocked
    const reuse = env.store.confirmPasswordReset({ token: rKnown._devToken, newPassword: 'NewPassword3' });
    assert.equal(reuse.ok, false);

    // Old password fails, new password succeeds
    assert.equal(env.store.loginAccount({ email: 'recover@example.com', password: 'OldPassword1' }).ok, false);
    assert.equal(env.store.loginAccount({ email: 'recover@example.com', password: 'NewPassword2' }).ok, true);
  } finally {
    env.cleanup();
  }
});

test('email verification, session expiration, revoke others & logout-all', () => {
  const env = makeTempStore();
  try {
    const reg = env.store.registerAccount({ email: 'sess@example.com', password: 'Password1234', name: 'SESS' });
    assert.equal(reg.account.emailVerified, false);
    assert.equal(env.store.confirmEmailVerification(reg.verifyToken).ok, true);
    assert.equal(reg.account.emailVerified, true);
    assert.equal(env.store.confirmEmailVerification(reg.verifyToken).ok, false); // single-use

    const s2 = env.store.createSession(reg.account, { label: 'Laptop', ttlMs: 60_000 });
    const s3 = env.store.createSession(reg.account, { label: 'Short', ttlMs: 100 });
    assert.equal(env.store.listUserSessions(reg.account.accountId, s2.sessionId).length, 3);

    // Session expiration
    const expCheck = env.store.verifySession(s3.token, Date.now() + 500);
    assert.equal(expCheck.expired, true);

    // Revoke other sessions keeps current session alive
    const rev = env.store.revokeAllSessions(reg.account.accountId, s2.sessionId);
    assert.equal(rev.revokedCount, 1);
    assert.ok(env.store.verifySession(s2.token)?.account);
    assert.equal(env.store.verifySession(reg.session.token), null);

    // Logout all kills remaining session too
    env.store.revokeAllSessions(reg.account.accountId, '');
    assert.equal(env.store.verifySession(s2.token), null);
  } finally {
    env.cleanup();
  }
});

test('RFC 6238 TOTP 2FA setup, enable, login enforcement, backup code reuse block & disable', () => {
  const env = makeTempStore();
  try {
    const reg = env.store.registerAccount({ email: 'tfa@example.com', password: 'SecurePass77', name: 'TFA' });
    const setup = env.store.setupTotp(reg.account);
    assert.equal(setup.ok, true);
    assert.ok(setup.otpauthUri.startsWith('otpauth://totp/'));

    // Wrong code rejected
    assert.equal(env.store.enableTotp(reg.account, '000000').ok, false);
    const now = Date.now();
    const validCode = generateTotpCode(setup.secret, now);
    const enabled = env.store.enableTotp(reg.account, validCode, now);
    assert.equal(enabled.ok, true);
    assert.equal(enabled.backupCodes.length, 8);

    // Login without 2FA prompts requires2FA
    const need2fa = env.store.loginAccount({ email: 'tfa@example.com', password: 'SecurePass77' }, now);
    assert.equal(need2fa.ok, false);
    assert.equal(need2fa.requires2FA, true);

    // Login with TOTP works
    assert.equal(env.store.loginAccount({ email: 'tfa@example.com', password: 'SecurePass77', totpCode: validCode }, now).ok, true);

    // Backup code works ONCE and cannot be reused
    const bCode = enabled.backupCodes[0];
    assert.equal(env.store.loginAccount({ email: 'tfa@example.com', password: 'SecurePass77', backupCode: bCode }, now).ok, true);
    assert.equal(env.store.loginAccount({ email: 'tfa@example.com', password: 'SecurePass77', backupCode: bCode }, now).ok, false);

    // Disable requires correct password
    assert.equal(env.store.disableTotp(reg.account, { password: 'WrongPassword1' }).ok, false);
    assert.equal(env.store.disableTotp(reg.account, { password: 'SecurePass77' }).ok, true);
    assert.equal(reg.account.totpEnabled, false);
  } finally {
    env.cleanup();
  }
});

test('inventory manipulation, vehicle speedhack, nonce replay guard & CORS allowlist', () => {
  const player = {
    alive: true,
    x: 10,
    y: 1,
    z: 10,
    ownedWeapons: new Set(['m416']),
    ownedAttachments: new Set(),
  };

  // Unowned weapon/attachment & invalid heal rejected
  assert.equal(validateInventoryAction({ player, action: 'equip_weapon', weaponId: 'kar98k' }).ok, false);
  assert.equal(validateInventoryAction({ player, action: 'equip_attachment', attachment: 'suppressor' }).ok, false);
  assert.equal(validateInventoryAction({ player, action: 'heal', amount: 500 }).ok, false);
  assert.equal(validateInventoryAction({ player, action: 'equip_weapon', weaponId: 'm416' }).ok, true);

  // Vehicle movement validator allows legal jeep speed and blocks speedhack/teleport
  assert.equal(validateVehicleMovement({ player, nx: 12, ny: 1, nz: 10, vehicleType: 'jeep', dt: 0.1 }).ok, true);
  assert.equal(validateVehicleMovement({ player, nx: 25, ny: 1, nz: 10, vehicleType: 'jeep', dt: 0.1 }).violation, 'VEHICLE_SPEED_HACK');
  assert.equal(validateVehicleMovement({ player, nx: 120, ny: 1, nz: 10, vehicleType: 'jeep', dt: 0.1 }).violation, 'TELEPORT');

  // Nonce replay guard blocks duplicate action nonce
  const ng = new NonceGuard();
  assert.equal(ng.use('pickup:p1', 'abc-123', 1000), true);
  assert.equal(ng.use('pickup:p1', 'abc-123', 1500), false);
  assert.equal(ng.use('pickup:p1', 'abc-124', 1500), true);

  // Strict CORS allowlist rejects untrusted origins
  const allowed = parseAllowedOrigins('https://apexzone.example.com');
  assert.equal(isOriginAllowed('https://apexzone.example.com', allowed), true);
  assert.equal(isOriginAllowed('https://evil.example.com', allowed), false);
});

test('appeals workflow, verified database backup, tamper detection & restoration', () => {
  const env = makeTempStore();
  try {
    const reg = env.store.registerAccount({ email: 'backup@example.com', password: 'BackupPassword9', name: 'BKP' });
    reg.account.status = 'suspended';
    reg.account.banReason = 'Automated cooling suspension';
    env.store.saveNow();

    // Appeal submission & admin approval restores clean active state + logs event
    const apl = env.store.submitAppeal(reg.account, { reason: 'false_positive', message: 'Experiencing wifi lag spike during match.' });
    assert.equal(apl.ok, true);
    const rev = env.store.reviewAppeal(apl.appeal.id, { decision: 'approved', resolution: 'Confirmed transient packet loss', adminName: 'ADMIN1' });
    assert.equal(rev.ok, true);
    assert.equal(reg.account.status, 'active');
    assert.ok(env.store.data.securityLogs.some((l) => l.code === 'APPEAL_REVIEWED'));

    // Create verified backup (SHA-256 + 0600 permissions)
    const bak = env.store.createBackup();
    assert.equal(bak.ok, true);
    assert.equal(bak.backup.accountsCount, 1);

    // Mutate DB and restore from backup cleanly
    reg.account.name = 'CORRUPTED';
    env.store.saveNow();
    const restored = env.store.restoreBackup(bak.backup.id);
    assert.equal(restored.ok, true);
    assert.equal(env.store.getAccountByPlayerId(reg.account.playerId).name, 'BKP');

    // Tampered backup must FAIL SHA-256 integrity verification!
    const dataPath = path.join(env.store.backupDir, `${bak.backup.id}.json`);
    fs.appendFileSync(dataPath, '\n ');
    const bad = env.store.restoreBackup(bak.backup.id);
    assert.equal(bad.ok, false);
    assert.match(bad.error, /SHA-256/i);
  } finally {
    env.cleanup();
  }
});
