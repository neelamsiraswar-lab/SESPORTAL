import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

interface ClaimedAdminStore {
  username: string;
  salt: string;
  passwordHashHex: string;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

interface GlobalAuthState {
  sessionSecret?: string;
  claimedAdmin?: ClaimedAdminStore;
  adminTokenVersion?: number;
  loginAttempts?: Map<string, RateLimitEntry>;
}

const globalForAuth = globalThis as typeof globalThis & {
  __billregAdminAuth?: GlobalAuthState;
};

function getGlobalAuthState(): GlobalAuthState {
  if (!globalForAuth.__billregAdminAuth) {
    globalForAuth.__billregAdminAuth = {};
  }
  return globalForAuth.__billregAdminAuth;
}

function getSessionSecret(): string {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  const state = getGlobalAuthState();
  if (!state.sessionSecret) {
    state.sessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return state.sessionSecret;
}

export function isEnvAdminConfigured(): boolean {
  const u = process.env.ADMIN_USERNAME?.trim() ?? '';
  const p = process.env.ADMIN_PASSWORD ?? '';
  return u.length > 0 && p.length > 0;
}

export function isAdminClaimed(): boolean {
  return Boolean(getGlobalAuthState().claimedAdmin);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) {
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function hashPasswordWithSalt(password: string): { salt: string; passwordHash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash };
}

export function verifyPasswordWithSalt(
  password: string,
  salt: string,
  expectedHashHex: string
): boolean {
  if (!salt || !expectedHashHex) return false;
  const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
  return timingSafeStringEqual(derivedHex, expectedHashHex);
}

export function claimFirstRunAdmin(username: string, password: string): void {
  const state = getGlobalAuthState();
  if (isEnvAdminConfigured() || state.claimedAdmin) {
    throw new Error('Admin credentials have already been configured.');
  }
  const { salt, passwordHash } = hashPasswordWithSalt(password);
  state.claimedAdmin = {
    username,
    salt,
    passwordHashHex: passwordHash,
  };
}

export function verifyAdminCredentials(username: string, password: string): boolean {
  if (isEnvAdminConfigured()) {
    const envUser = process.env.ADMIN_USERNAME!.trim();
    const envPass = process.env.ADMIN_PASSWORD!;
    const userOk = timingSafeStringEqual(username, envUser);
    const passOk = timingSafeStringEqual(password, envPass);
    return userOk && passOk;
  }

  const claimed = getGlobalAuthState().claimedAdmin;
  if (!claimed) {
    return false;
  }

  const userOk = timingSafeStringEqual(username, claimed.username);
  const passOk = verifyPasswordWithSalt(password, claimed.salt, claimed.passwordHashHex);
  return userOk && passOk;
}

function getAdminTokenVersion(): number {
  const state = getGlobalAuthState();
  if (typeof state.adminTokenVersion !== 'number') {
    state.adminTokenVersion = 0;
  }
  return state.adminTokenVersion;
}

export function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): { ok: true; username: string } | { ok: false; error: string; status: number } {
  if (isEnvAdminConfigured()) {
    return {
      ok: false,
      status: 409,
      error:
        'Admin password is managed by environment secrets (ADMIN_PASSWORD). Update it in Settings → Secrets to change it permanently.',
    };
  }

  const state = getGlobalAuthState();
  const claimed = state.claimedAdmin;
  if (!claimed) {
    return {
      ok: false,
      status: 400,
      error: 'Admin credentials have not been initialized yet.',
    };
  }

  const currentOk = verifyPasswordWithSalt(
    currentPassword,
    claimed.salt,
    claimed.passwordHashHex
  );
  if (!currentOk) {
    return {
      ok: false,
      status: 401,
      error: 'Current password is incorrect.',
    };
  }

  if (timingSafeStringEqual(currentPassword, newPassword)) {
    return {
      ok: false,
      status: 400,
      error: 'New password must be different from your current password.',
    };
  }

  const { salt, passwordHash } = hashPasswordWithSalt(newPassword);
  state.claimedAdmin = {
    username: claimed.username,
    salt,
    passwordHashHex: passwordHash,
  };
  state.adminTokenVersion = getAdminTokenVersion() + 1;

  return { ok: true, username: claimed.username };
}

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

export interface SessionTokenPayload {
  sub: string;
  role: 'admin' | 'user';
  ver?: number;
  userId?: string;
  displayName?: string;
  exp: number;
}

export function signSessionToken(
  payloadInput: Omit<SessionTokenPayload, 'exp'>
): string {
  const payload: SessionTokenPayload = {
    ...payloadInput,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function signAdminToken(username: string): string {
  return signSessionToken({ sub: username, role: 'admin', ver: getAdminTokenVersion() });
}

export function verifySessionToken(
  token: string,
  expectedRole?: 'admin' | 'user'
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  if (!timingSafeStringEqual(sig, expectedSig)) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionTokenPayload;
    if (
      (decoded.role !== 'admin' && decoded.role !== 'user') ||
      (expectedRole && decoded.role !== expectedRole) ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    if (decoded.role === 'admin' && decoded.ver !== getAdminTokenVersion()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function verifyAdminToken(token: string): SessionTokenPayload | null {
  return verifySessionToken(token, 'admin');
}

export function verifyUserToken(token: string): SessionTokenPayload | null {
  return verifySessionToken(token, 'user');
}

export function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

export function requireAdminRequest(req: NextRequest): SessionTokenPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyAdminToken(token);
}

export function checkLoginRateLimit(clientKey: string): { allowed: boolean; retryAfterSec?: number } {
  const state = getGlobalAuthState();
  if (!state.loginAttempts) {
    state.loginAttempts = new Map<string, RateLimitEntry>();
  }
  const now = Date.now();
  const entry = state.loginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true };
  }
  if (entry.count >= 10) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true };
}

export function recordFailedLoginAttempt(clientKey: string): void {
  const state = getGlobalAuthState();
  if (!state.loginAttempts) {
    state.loginAttempts = new Map<string, RateLimitEntry>();
  }
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = state.loginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    state.loginAttempts.set(clientKey, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLoginAttempts(clientKey: string): void {
  getGlobalAuthState().loginAttempts?.delete(clientKey);
}

export function getClientIdentifier(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return req.headers.get('x-real-ip') || 'local';
}
