import { NextRequest, NextResponse } from 'next/server';
import {
  claimFirstRunAdmin,
  isAdminClaimed,
  isEnvAdminConfigured,
  signAdminToken,
} from '@/lib/adminAuthServer';

const USERNAME_PATTERN = /^[a-zA-Z0-9_.\-]{2,64}$/;

export async function POST(req: NextRequest) {
  if (isEnvAdminConfigured() || isAdminClaimed()) {
    return NextResponse.json(
      { error: 'Admin credentials are already configured.' },
      { status: 403 }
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
  if (!USERNAME_PATTERN.test(trimmedUser)) {
    return NextResponse.json(
      {
        error:
          'Username must be 2–64 characters using letters, numbers, dots, underscores, or hyphens.',
      },
      { status: 400 }
    );
  }

  if (password.length < 8 || password.length > 128) {
    return NextResponse.json(
      { error: 'Password must be between 8 and 128 characters.' },
      { status: 400 }
    );
  }

  try {
    claimFirstRunAdmin(trimmedUser, password);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to claim admin credentials.' },
      { status: 409 }
    );
  }

  const token = signAdminToken(trimmedUser);
  return NextResponse.json({ token, username: trimmedUser });
}
