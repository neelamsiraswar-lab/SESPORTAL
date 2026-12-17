import { NextRequest, NextResponse } from 'next/server';
import {
  extractBearerToken,
  isAdminClaimed,
  isEnvAdminConfigured,
  verifyAdminToken,
} from '@/lib/adminAuthServer';

export async function GET(req: NextRequest) {
  const envConfigured = isEnvAdminConfigured();
  const claimed = isAdminClaimed();
  const token = extractBearerToken(req);
  const payload = token ? verifyAdminToken(token) : null;

  return NextResponse.json({
    envConfigured,
    isClaimed: claimed,
    authenticated: Boolean(payload),
    username: payload?.sub ?? null,
  });
}
