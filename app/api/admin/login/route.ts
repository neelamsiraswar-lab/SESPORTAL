import { NextRequest, NextResponse } from 'next/server';
import {
  checkLoginRateLimit,
  clearFailedLoginAttempts,
  getClientIdentifier,
  isAdminClaimed,
  isEnvAdminConfigured,
  recordFailedLoginAttempt,
  signAdminToken,
  verifyAdminCredentials,
} from '@/lib/adminAuthServer';

export async function POST(req: NextRequest) {
  const clientKey = getClientIdentifier(req);
  const rate = checkLoginRateLimit(clientKey);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many failed login attempts. Try again in ${rate.retryAfterSec ?? 60} seconds.`,
      },
      { status: 429 }
    );
  }

  if (!isEnvAdminConfigured() && !isAdminClaimed()) {
    return NextResponse.json(
      { error: 'Admin credentials have not been set up yet.' },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (typeof body !== 'object' || body === null) {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const { username, password } = body as Record<string, unknown>;
  if (typeof username !== 'string' || typeof password !== 'string') {
    return NextResponse.json(
      { error: 'Username and password must be strings.' },
      { status: 400 }
    );
  }

  const trimmedUser = username.trim();
  if (!trimmedUser || !password) {
    return NextResponse.json(
      { error: 'Username and password are required.' },
      { status: 400 }
    );
  }

  if (!verifyAdminCredentials(trimmedUser, password)) {
    recordFailedLoginAttempt(clientKey);
    return NextResponse.json(
      { error: 'Invalid administrator username or password.' },
      { status: 401 }
    );
  }

  clearFailedLoginAttempts(clientKey);
  const token = signAdminToken(trimmedUser);
  return NextResponse.json({ token, username: trimmedUser });
}
