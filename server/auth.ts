import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import type { AuthStatus } from '../shared/types.ts';

const AUTH_FILE = path.resolve(process.cwd(), 'data', 'auth.json');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MEDIA_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

// In-memory signing secret (uses process.env.SESSION_SECRET if provided, else random 32-byte boot secret)
const SIGNING_KEY =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface StoredAuthRecord {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface SessionRecord {
  token: string;
  createdAt: number;
  expiresAt: number;
}

const activeSessions = new Map<string, SessionRecord>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function ensureAuthDir(): void {
  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
}

function getEnvPasscode(): string | null {
  const raw = process.env.STUDIO_ADMIN_PASSCODE?.trim();
  if (!raw || raw === 'MY_ADMIN_PASSCODE') return null;
  return raw;
}

function loadClaimedAuth(): StoredAuthRecord | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8')) as StoredAuthRecord;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function hashPassword(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, salt, 64);
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) {
    // Still run a dummy compare so length check isn't trivially timed
    crypto.timingSafeEqual(bufA, Buffer.alloc(bufA.length));
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAuthSource(): 'env' | 'claimed' | 'unclaimed' {
  if (getEnvPasscode()) return 'env';
  if (loadClaimedAuth()) return 'claimed';
  return 'unclaimed';
}

export function claimInitialOwnerPassword(password: string): { token: string; mediaToken: string; expiresAt: string } {
  if (getAuthSource() !== 'unclaimed') {
    throw new Error('Owner password is already configured. Please sign in.');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new Error('Owner password must be between 8 and 128 characters.');
  }

  ensureAuthDir();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(password, salt).toString('hex');
  const record: StoredAuthRecord = {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };

  // Atomic create-only write ('wx') so two concurrent setup requests can never race
  fs.writeFileSync(AUTH_FILE, JSON.stringify(record, null, 2), {
    encoding: 'utf-8',
    flag: 'wx',
    mode: 0o600,
  });

  return issueSession();
}

export function verifyOwnerLogin(
  password: string,
  clientIp: string
): { token: string; mediaToken: string; expiresAt: string } {
  // Rate-limit failed logins per IP
  const now = Date.now();
  const attempt = loginAttempts.get(clientIp);
  if (attempt && attempt.resetAt > now && attempt.count >= 10) {
    throw new Error('Too many failed sign-in attempts. Wait 15 minutes and try again.');
  }

  const envPass = getEnvPasscode();
  let valid = false;

  if (envPass) {
    valid = typeof password === 'string' && constantTimeStringEqual(password, envPass);
  } else {
    const claimed = loadClaimedAuth();
    if (!claimed) {
      throw new Error('Owner password has not been claimed yet. Complete first-run setup.');
    }
    if (typeof password === 'string' && password.length > 0) {
      const derived = hashPassword(password, claimed.salt);
      const expected = Buffer.from(claimed.hash, 'hex');
      if (derived.length === expected.length) {
        valid = crypto.timingSafeEqual(derived, expected);
      }
    }
  }

  if (!valid) {
    const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1;
    loginAttempts.set(clientIp, {
      count: nextCount,
      resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + 15 * 60 * 1000,
    });
    throw new Error('Incorrect owner password.');
  }

  loginAttempts.delete(clientIp);
  return issueSession();
}

function issueSession(): { token: string; mediaToken: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  activeSessions.set(token, { token, createdAt: now, expiresAt });

  // Clean up expired sessions opportunistically
  for (const [k, s] of activeSessions.entries()) {
    if (s.expiresAt < now) activeSessions.delete(k);
  }

  return {
    token,
    mediaToken: createMediaToken(token),
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export function revokeSession(token: string | null): void {
  if (token) {
    activeSessions.delete(token);
  }
}

export function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1] : null;
}

export function isSessionValid(token: string | null): boolean {
  if (!token) return false;
  const rec = activeSessions.get(token);
  if (!rec) return false;
  if (rec.expiresAt < Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

/**
 * Generates an HMAC-SHA256 media access token bound to a valid active session,
 * allowing <video>, <audio>, <img>, and download links to stream protected files safely.
 */
export function createMediaToken(sessionToken: string): string {
  const exp = Date.now() + MEDIA_TOKEN_TTL_MS;
  const sessionDigest = crypto
    .createHash('sha256')
    .update(sessionToken)
    .digest('hex')
    .slice(0, 16);
  const payload = `${exp}.${sessionDigest}`;
  const sig = crypto
    .createHmac('sha256', SIGNING_KEY)
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return `${payload}.${sig}`;
}

export function isMediaTokenValid(mt: unknown): boolean {
  if (typeof mt !== 'string') return false;
  const parts = mt.split('.');
  if (parts.length !== 3) return false;
  const [expStr, sessionDigest, sig] = parts;
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;

  const payload = `${expStr}.${sessionDigest}`;
  const expectedSig = crypto
    .createHmac('sha256', SIGNING_KEY)
    .update(payload)
    .digest('hex')
    .slice(0, 32);

  if (!constantTimeStringEqual(sig, expectedSig)) return false;

  // Verify the bound session is still active
  const now = Date.now();
  for (const s of activeSessions.values()) {
    if (s.expiresAt < now) continue;
    const digest = crypto.createHash('sha256').update(s.token).digest('hex').slice(0, 16);
    if (constantTimeStringEqual(digest, sessionDigest)) {
      return true;
    }
  }
  return false;
}

export function getAuthStatusForRequest(req: express.Request): AuthStatus {
  const source = getAuthSource();
  const bearer = extractBearerToken(req);
  const authenticated = isSessionValid(bearer);
  return {
    source,
    authenticated,
    requiresSetup: source === 'unclaimed',
    mediaToken: authenticated && bearer ? createMediaToken(bearer) : undefined,
  };
}

export function requireOwnerAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const bearer = extractBearerToken(req);
  if (isSessionValid(bearer)) {
    next();
    return;
  }
  res.status(401).json({
    error: 'Private Studio authentication required. Please sign in with your owner password.',
  });
}

export function requireOwnerOrMediaAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const bearer = extractBearerToken(req);
  if (isSessionValid(bearer)) {
    next();
    return;
  }
  if (isMediaTokenValid(req.query.mt)) {
    next();
    return;
  }
  res.status(401).json({
    error: 'Authentication required to access private studio media.',
  });
}
