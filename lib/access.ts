import { NextResponse } from 'next/server';
import { sessionUser } from '@/lib/auth/server';
import { db, audit } from '@/lib/db';
import type { Profile } from '@/lib/types';

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Perfil ativo do usuário logado. Bootstrap: e-mail em ADMIN_EMAILS que já
 * criou a própria senha e verificou o e-mail (OTP) vira admin no 1º acesso.
 * Signup sem perfil e fora de ADMIN_EMAILS não acessa nada.
 */
export async function currentProfile(
  knownUser?: { id: string; email: string; name: string; emailVerified?: boolean } | null,
): Promise<Profile | null> {
  const user = knownUser !== undefined ? knownUser : await sessionUser();
  if (!user) return null;
  const rows = await db().query(
    `select auth_user_id, full_name, email, role, is_active
       from app_profiles
      where auth_user_id = $1 or lower(email) = $2
      order by (auth_user_id = $1) desc
      limit 1`,
    [user.id, user.email],
  );
  const profile = rows[0] as
    | { auth_user_id: string; full_name: string; email: string; role: Profile['role']; is_active: boolean }
    | undefined;
  if (profile) {
    // Perfil desativado ou e-mail ligado a outro usuário nunca é reativado
    // automaticamente pelo bootstrap.
    if (profile.auth_user_id !== user.id || !profile.is_active) return null;
    return { id: user.id, name: profile.full_name, email: profile.email, role: profile.role };
  }

  if (user.emailVerified === true && adminEmails().includes(user.email)) {
    const name = user.name.trim().length >= 2 ? user.name.trim() : 'Administrador';
    await db().query(
      `insert into app_profiles(auth_user_id, full_name, email, role, is_active)
       values ($1,$2,$3,'admin',true)
       on conflict (auth_user_id) do nothing`,
      [user.id, name, user.email],
    );
    await audit(user.id, 'access.bootstrap_admin', { email: user.email });
    return { id: user.id, name, email: user.email, role: 'admin' };
  }
  return null;
}

export async function requireProfile(): Promise<{ profile: Profile } | { error: NextResponse }> {
  try {
    const profile = await currentProfile();
    if (!profile) {
      return { error: NextResponse.json({ error: 'Entre com um usuário autorizado.' }, { status: 401 }) };
    }
    return { profile };
  } catch (e) {
    console.error('[access] erro', e instanceof Error ? e.message : e);
    return {
      error: NextResponse.json(
        { error: 'Não foi possível verificar o acesso. Confira as variáveis de ambiente e a migration.' },
        { status: 500 },
      ),
    };
  }
}

export async function requireAdmin(): Promise<{ profile: Profile } | { error: NextResponse }> {
  const result = await requireProfile();
  if ('error' in result) return result;
  if (result.profile.role !== 'admin') {
    return { error: NextResponse.json({ error: 'Apenas o admin pode fazer isso.' }, { status: 403 }) };
  }
  return result;
}
