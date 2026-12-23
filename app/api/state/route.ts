import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { getPanelState } from '@/lib/server-data';
import { noStore } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  try {
    const state = await getPanelState(access.profile);
    return NextResponse.json(state, { headers: noStore });
  } catch (e) {
    console.error('[state] erro', e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: 'Não foi possível carregar os dados. A migration neon/001_init.sql foi aplicada?' },
      { status: 500, headers: noStore },
    );
  }
}
