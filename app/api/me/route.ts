import { NextResponse } from 'next/server';
import { currentProfile } from '@/lib/access';
import { sessionUser } from '@/lib/auth/server';
import { noStore } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await sessionUser();
    const profile = user ? await currentProfile(user) : null;
    if (profile) return NextResponse.json({ profile }, { headers: noStore });
    // Logado no Neon Auth mas sem perfil ativo: não acessa nada.
    return NextResponse.json(
      { profile: null, signedIn: Boolean(user), email: user?.email ?? null },
      { status: 401, headers: noStore },
    );
  } catch (e) {
    console.error('[me] erro', e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: 'Não foi possível verificar o acesso. Confira env e migration.' },
      { status: 500, headers: noStore },
    );
  }
}
