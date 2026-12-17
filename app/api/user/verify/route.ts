import { NextRequest, NextResponse } from 'next/server';
import { extractBearerToken, verifyUserToken } from '@/lib/adminAuthServer';
import { getStoredUserById } from '@/lib/firestoreRest';

export async function GET(req: NextRequest) {
  const token = extractBearerToken(req);
  if (!token) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const payload = verifyUserToken(token);
  if (!payload || !payload.userId) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  try {
    const user = await getStoredUserById(payload.userId);
    if (!user || !user.active) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }
    return NextResponse.json({
      authenticated: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        district: user.district,
        branchCode: user.branchCode,
      },
    });
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 500 });
  }
}
