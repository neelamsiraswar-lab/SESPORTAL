import { NextRequest, NextResponse } from 'next/server';
import {
  hashPasswordWithSalt,
  requireAdminRequest,
} from '@/lib/adminAuthServer';
import {
  deleteStoredUser,
  getStoredUserById,
  updateStoredUser,
} from '@/lib/firestoreRest';
import { isValidRajasthanDistrict } from '@/lib/rajasthanDistricts';

const VALID_ID_PATTERN = /^[a-zA-Z0-9_\-]{1,128}$/;
const BRANCH_CODE_PATTERN = /^[a-zA-Z0-9\-/]{0,32}$/;

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const admin = requireAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { userId } = await context.params;
  if (!VALID_ID_PATTERN.test(userId)) {
    return NextResponse.json({ error: 'Invalid user ID.' }, { status: 400 });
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

  const existing = await getStoredUserById(userId);
  if (!existing) {
    return NextResponse.json({ error: 'User not found.' }, { status: 404 });
  }

  const { active, displayName, district, branchCode, newPassword } = body as Record<
    string,
    unknown
  >;

  const updates: Parameters<typeof updateStoredUser>[1] = {};

  if (active !== undefined) {
    if (typeof active !== 'boolean') {
      return NextResponse.json({ error: 'Active flag must be boolean.' }, { status: 400 });
    }
    updates.active = active;
  }

  if (displayName !== undefined) {
    if (typeof displayName !== 'string' || displayName.trim().length < 2 || displayName.trim().length > 120) {
      return NextResponse.json({ error: 'Full name must be 2–120 characters.' }, { status: 400 });
    }
    updates.displayName = displayName.trim();
  }

  if (district !== undefined) {
    if (typeof district !== 'string' || (district.trim() && !isValidRajasthanDistrict(district.trim()))) {
      return NextResponse.json({ error: 'Select a valid district of Rajasthan.' }, { status: 400 });
    }
    updates.district = district.trim();
  }

  if (branchCode !== undefined) {
    if (typeof branchCode !== 'string' || !BRANCH_CODE_PATTERN.test(branchCode.trim())) {
      return NextResponse.json({ error: 'Invalid branch code format.' }, { status: 400 });
    }
    updates.branchCode = branchCode.trim();
  }

  if (newPassword !== undefined) {
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
      return NextResponse.json(
        { error: 'New password must be between 6 and 128 characters.' },
        { status: 400 }
      );
    }
    const { salt, passwordHash } = hashPasswordWithSalt(newPassword);
    updates.passwordSalt = salt;
    updates.passwordHash = passwordHash;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No valid fields provided for update.' }, { status: 400 });
  }

  try {
    await updateStoredUser(userId, updates);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to update user.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const admin = requireAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { userId } = await context.params;
  if (!VALID_ID_PATTERN.test(userId)) {
    return NextResponse.json({ error: 'Invalid user ID.' }, { status: 400 });
  }

  try {
    await deleteStoredUser(userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to delete user.' },
      { status: 500 }
    );
  }
}
