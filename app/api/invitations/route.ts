import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { hashSecret } from '@/lib/server-data';
import { badRequest, isUuid, noStore, readJson, str, validEmail } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Convites de acesso — só admin. Token guardado só como hash; link mostrado 1 vez. */
export async function GET() {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  try {
    const [profiles, invitations] = await Promise.all([
      db().query(
        'select auth_user_id, full_name, email, role, is_active, created_at from app_profiles order by created_at',
      ),
      db().query(
        `select id, email, full_name, role, created_at, expires_at, accepted_at, revoked_at
           from access_invitations order by created_at desc limit 50`,
      ),
    ]);
    return NextResponse.json({ profiles, invitations }, { headers: noStore });
  } catch (e) {
    console.error('[invitations] list erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível consultar os acessos.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');
  const email = str(data.email, 254).toLowerCase();
  const fullName = str(data.full_name, 120).replace(/\s+/g, ' ');
  if ('role' in data && data.role !== 'admin' && data.role !== 'operator') return badRequest('Perfil inválido.');
  const role = data.role === 'admin' ? 'admin' : 'operator';
  if (!validEmail(email)) return badRequest('E-mail inválido.');
  if (fullName.length < 2) return badRequest('Informe o nome de quem vai receber o convite.');

  try {
    const existing = await db().query(
      'select 1 from app_profiles where lower(email) = $1 limit 1',
      [email],
    );
    if (existing.length) {
      return NextResponse.json({ error: 'Este e-mail já tem um perfil. Reative ou ajuste o perfil existente.' }, { status: 409 });
    }
    await db().query(
      `update access_invitations set revoked_at = now()
        where lower(email) = $1 and accepted_at is null and revoked_at is null
          and expires_at <= now()`,
      [email],
    );
    const pending = await db().query(
      `select 1 from access_invitations
        where lower(email) = $1 and accepted_at is null and revoked_at is null and expires_at > now()
        limit 1`,
      [email],
    );
    if (pending.length) {
      return NextResponse.json(
        { error: 'Já existe convite válido para esse e-mail. Revogue antes de gerar outro.' },
        { status: 409 },
      );
    }
    const token = randomBytes(32).toString('base64url');
    const rows = await db().query(
      `insert into access_invitations(email, full_name, role, token_hash, expires_at, created_by)
       values ($1,$2,$3,$4, now() + interval '7 days', $5) returning id`,
      [email, fullName, role, hashSecret(token), access.profile.id],
    );
    await audit(access.profile.id, 'access.invitation_created', { invitation_id: rows[0].id, email, role });
    const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || new URL(request.url).origin;
    return NextResponse.json(
      { id: rows[0].id, invite_url: `${origin}/convite?token=${token}` },
      { status: 201, headers: noStore },
    );
  } catch (e) {
    console.error('[invitations] create erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível criar o convite.' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  try {
    if (data.action === 'revoke_invite') {
      const id = String(data.id || '');
      if (!isUuid(id)) return badRequest('Convite inválido.');
      const rows = await db().query(
        'update access_invitations set revoked_at = now() where id = $1 and accepted_at is null and revoked_at is null returning id',
        [id],
      );
      if (!rows.length) return NextResponse.json({ error: 'Convite não encontrado ou já usado.' }, { status: 409 });
      await audit(access.profile.id, 'access.invitation_revoked', { invitation_id: id });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    if (data.action === 'set_profile_active') {
      const userId = String(data.auth_user_id || '');
      if (!userId || userId === access.profile.id) {
        return badRequest('Você não pode desativar o próprio acesso.');
      }
      if (typeof data.is_active !== 'boolean') return badRequest('Estado do perfil inválido.');
      const rows = await db().query(
        `update app_profiles
            set is_active = $2, updated_at = now()
          where auth_user_id = $1
            and not (
              $2 = false and role = 'admin' and is_active = true
              and (select count(*) from app_profiles where role = 'admin' and is_active = true) <= 1
            )
          returning auth_user_id`,
        [userId, data.is_active],
      );
      if (!rows.length) {
        return NextResponse.json(
          { error: 'Perfil não encontrado ou é o último admin ativo.' },
          { status: 409 },
        );
      }
      await audit(access.profile.id, 'access.profile_active_changed', { auth_user_id: userId, is_active: data.is_active });
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    return badRequest('Ação inválida.');
  } catch (e) {
    console.error('[invitations] patch erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível atualizar o acesso.' }, { status: 500 });
  }
}
