import { NextRequest, NextResponse } from 'next/server';
import {
  checkLoginRateLimit,
  clearFailedLoginAttempts,
  getClientIdentifier,
  recordFailedLoginAttempt,
  signSessionToken,
  verifyPasswordWithSalt,
} from '@/lib/adminAuthServer';
import { getStoredUserById, userDocIdFromUsername } from '@/lib/firestoreRest';

export async function POST(req: NextRequest) {
  const clientKey = `user:${getClientIdentifier(req)}`;
  const rate = checkLoginRateLimit(clientKey);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many failed login attempts. Try again in ${rate.retryAfterSec ?? 60} seconds.`,
      },
      { status: 429 }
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

  const cleanUsername = username.trim().toLowerCase();
  if (!cleanUsername || !password) {
    return NextResponse.json(
      { error: 'Username and password are required.' },
      { status: 400 }
    );
  }

  try {
    const userId = userDocIdFromUsername(cleanUsername);
    const user = await getStoredUserById(userId);
    if (!user || !verifyPasswordWithSalt(password, user.passwordSalt, user.passwordHash)) {
      recordFailedLoginAttempt(clientKey);
      return NextResponse.json(
        { error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    if (!user.active) {
      return NextResponse.json(
        { error: 'This user account has been deactivated by an administrator.' },
        { status: 403 }
      );
    }

    clearFailedLoginAttempts(clientKey);
    const token = signSessionToken({
      sub: user.username,
      role: 'user',
      userId: user.id,
      displayName: user.displayName,
    });

    return NextResponse.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        district: user.district,
        branchCode: user.branchCode,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to authenticate user.' },
      { status: 500 }
    );
  }
}
