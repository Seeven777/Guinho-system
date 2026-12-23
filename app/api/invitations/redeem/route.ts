import { NextResponse } from 'next/server';
import { sessionUser } from '@/lib/auth/server';
import { db, audit } from '@/lib/db';
import { hashSecret } from '@/lib/server-data';
import { badRequest, noStore, readJson } from '@/lib/validate';
import { rateLimited } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validToken = (token: string) => /^[A-Za-z0-9_-]{40,100}$/.test(token);

/** GET ?token= — mostra para quem é o convite (sem ativar nada). */
export async function GET(request: Request) {
  if (rateLimited(request, 'invitation-verify', 20)) {
    return NextResponse.json({ error: 'Muitas tentativas. Aguarde um minuto.' }, { status: 429, headers: noStore });
  }
  const token = new URL(request.url).searchParams.get('token') || '';
  if (!validToken(token)) return badRequest('Convite inválido.');
  try {
    const rows = await db().query(
      `select email, full_name, role, expires_at from access_invitations
        where token_hash = $1 and revoked_at is null and accepted_at is null and expires_at > now()
        limit 1`,
      [hashSecret(token)],
    );
    if (!rows.length) {
      return NextResponse.json({ error: 'Convite expirado, já usado ou revogado.' }, { status: 410 });
    }
    return NextResponse.json({ invitation: rows[0] }, { headers: noStore });
  } catch (e) {
    console.error('[redeem] verify erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível validar o convite.' }, { status: 500 });
  }
}

/**
 * POST { token } — ativa o acesso. Exige sessão do Neon Auth com o MESMO
 * e-mail do convite (a pessoa já criou a própria senha e verificou o
 * e-mail por código OTP). Operação atômica: convite não é reutilizável.
 */
export async function POST(request: Request) {
  const data = await readJson(request);
  const token = String(data?.token || '');
  if (!validToken(token)) return badRequest('Convite inválido.');

  const user = await sessionUser();
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'Crie sua senha e confirme o código enviado ao seu e-mail antes de ativar.' },
      { status: 401 },
    );
  }

  try {
    const rows = await db().query(
      `with claimed as (
         update access_invitations
            set accepted_at = now(), accepted_by = $2
          where token_hash = $1 and lower(email) = $3
            and revoked_at is null and accepted_at is null and expires_at > now()
            and not exists (
              select 1 from app_profiles
               where auth_user_id = $2 or lower(email) = $3
            )
          returning id, full_name, role
       ), inserted as (
         insert into app_profiles(auth_user_id, full_name, email, role, is_active)
         select $2, full_name, $3, role, true from claimed
         on conflict (auth_user_id) do nothing
         returning auth_user_id
       )
       select id from claimed where exists (select 1 from inserted)`,
      [hashSecret(token), user.id, user.email],
    );
    if (!rows.length) {
      return NextResponse.json(
        { error: 'Não foi possível ativar. Confira se o convite é deste e-mail e se ainda está no prazo.' },
        { status: 403 },
      );
    }
    await audit(user.id, 'access.invitation_accepted', { invitation_id: rows[0].id });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[redeem] accept erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível ativar o acesso.' }, { status: 500 });
  }
}
