import { NextRequest, NextResponse } from 'next/server';
import {
  changeAdminPassword,
  checkLoginRateLimit,
  clearFailedLoginAttempts,
  getClientIdentifier,
  recordFailedLoginAttempt,
  requireAdminRequest,
  signAdminToken,
} from '@/lib/adminAuthServer';

export async function POST(req: NextRequest) {
  const admin = requireAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const clientKey = `admin-pw:${getClientIdentifier(req)}`;
  const rate = checkLoginRateLimit(clientKey);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many password attempts. Try again in ${rate.retryAfterSec ?? 60} seconds.`,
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

  const { currentPassword, newPassword, confirmPassword } = body as Record<
    string,
    unknown
  >;

  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    typeof confirmPassword !== 'string'
  ) {
    return NextResponse.json(
      { error: 'Current password, new password, and confirmation are required.' },
      { status: 400 }
    );
  }

  if (!currentPassword) {
    return NextResponse.json(
      { error: 'Enter your current password.' },
      { status: 400 }
    );
  }

  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json(
      { error: 'New password must be between 8 and 128 characters.' },
      { status: 400 }
    );
  }

  if (newPassword !== confirmPassword) {
    return NextResponse.json(
      { error: 'New password and confirmation do not match.' },
      { status: 400 }
    );
  }

  const result = changeAdminPassword(currentPassword, newPassword);
  if (!result.ok) {
    if (result.status === 401) {
      recordFailedLoginAttempt(clientKey);
    }
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  clearFailedLoginAttempts(clientKey);
  const freshToken = signAdminToken(result.username);

  return NextResponse.json({
    ok: true,
    token: freshToken,
    username: result.username,
  });
}
