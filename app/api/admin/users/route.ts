import { NextRequest, NextResponse } from 'next/server';
import {
  hashPasswordWithSalt,
  requireAdminRequest,
} from '@/lib/adminAuthServer';
import {
  createStoredUser,
  listStoredUsers,
  userDocIdFromUsername,
} from '@/lib/firestoreRest';
import { isValidRajasthanDistrict } from '@/lib/rajasthanDistricts';

const USERNAME_PATTERN = /^[a-zA-Z0-9_.\-]{2,64}$/;
const BRANCH_CODE_PATTERN = /^[a-zA-Z0-9\-/]{0,32}$/;

export async function GET(req: NextRequest) {
  const admin = requireAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const users = await listStoredUsers(100);
    const sanitized = users
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        district: u.district,
        branchCode: u.branchCode,
        active: u.active,
        createdAt: u.createdAt ?? null,
        updatedAt: u.updatedAt ?? null,
      }))
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

    return NextResponse.json({ users: sanitized });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to fetch users.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const admin = requireAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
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

  const {
    username,
    displayName,
    password,
    district = '',
    branchCode = '',
  } = body as Record<string, unknown>;

  if (
    typeof username !== 'string' ||
    typeof displayName !== 'string' ||
    typeof password !== 'string' ||
    typeof district !== 'string' ||
    typeof branchCode !== 'string'
  ) {
    return NextResponse.json({ error: 'Invalid field types.' }, { status: 400 });
  }

  const cleanUsername = username.trim().toLowerCase();
  const cleanDisplay = displayName.trim();
  const cleanDistrict = district.trim();
  const cleanBranchCode = branchCode.trim();

  if (!USERNAME_PATTERN.test(cleanUsername)) {
    return NextResponse.json(
      {
        error:
          'Username must be 2–64 characters using letters, numbers, dots, underscores, or hyphens.',
      },
      { status: 400 }
    );
  }

  if (cleanDisplay.length < 2 || cleanDisplay.length > 120) {
    return NextResponse.json(
      { error: 'Full name must be 2–120 characters.' },
      { status: 400 }
    );
  }

  if (password.length < 6 || password.length > 128) {
    return NextResponse.json(
      { error: 'Password must be between 6 and 128 characters.' },
      { status: 400 }
    );
  }

  if (cleanDistrict && !isValidRajasthanDistrict(cleanDistrict)) {
    return NextResponse.json(
      { error: 'Select a valid district of Rajasthan.' },
      { status: 400 }
    );
  }

  if (cleanBranchCode && !BRANCH_CODE_PATTERN.test(cleanBranchCode)) {
    return NextResponse.json(
      { error: 'Branch code may only contain letters, numbers, hyphens, or slashes.' },
      { status: 400 }
    );
  }

  const userId = userDocIdFromUsername(cleanUsername);
  const { salt, passwordHash } = hashPasswordWithSalt(password);

  try {
    const created = await createStoredUser({
      id: userId,
      username: cleanUsername,
      displayName: cleanDisplay,
      district: cleanDistrict,
      branchCode: cleanBranchCode,
      passwordSalt: salt,
      passwordHash,
      active: true,
    });

    return NextResponse.json(
      {
        user: {
          id: created.id,
          username: created.username,
          displayName: created.displayName,
          district: created.district,
          branchCode: created.branchCode,
          active: created.active,
          createdAt: created.createdAt ?? null,
          updatedAt: created.updatedAt ?? null,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'USERNAME_EXISTS') {
      return NextResponse.json(
        { error: `Username "${cleanUsername}" already exists.` },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to create user.' },
      { status: 500 }
    );
  }
}
