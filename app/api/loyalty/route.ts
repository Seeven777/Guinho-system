import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { getSettings } from '@/lib/server-data';
import { badRequest, intInRange, isUuid, noStore, readJson } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST { action: 'redeem'|'adjust', account_id, delta? }
 * Resgate consome `loyalty_goal` carimbos e fica registrado.
 */
export async function POST(request: Request) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');
  const accountId = String(data.account_id || '');
  if (!isUuid(accountId)) return badRequest('Conta de fidelidade inválida.');

  try {
    const settings = await getSettings();
    if (data.action === 'redeem') {
      const rows = await db().query(
        `with updated as (
           update loyalty_accounts
              set stamps = stamps - $2, total_redeemed = total_redeemed + 1, updated_at = now()
            where id = $1 and stamps >= $2
            returning id, stamps
         ), event as (
           insert into loyalty_events(account_id, type, stamps_delta, note, created_by)
           select id, 'redeem', -$2, $3, $4 from updated
           returning id
         )
         select id, stamps from updated where exists (select 1 from event)`,
        [accountId, settings.loyalty_goal, settings.loyalty_reward, access.profile.id],
      );
      if (!rows.length) {
        return NextResponse.json(
          { error: `Ainda não completou ${settings.loyalty_goal} carimbos.` },
          { status: 409 },
        );
      }
      await audit(access.profile.id, 'loyalty.redeemed', { account_id: accountId, reward: settings.loyalty_reward });
      return NextResponse.json({ ok: true, stamps: rows[0].stamps }, { headers: noStore });
    }

    if (data.action === 'adjust') {
      if (access.profile.role !== 'admin') {
        return NextResponse.json({ error: 'Só o admin ajusta carimbos manualmente.' }, { status: 403 });
      }
      const delta = intInRange(data.delta, -50, 50);
      if (delta === null || delta === 0) return badRequest('Ajuste inválido.');
      const rows = await db().query(
        `with locked as (
           select id, stamps as before_stamps
             from loyalty_accounts
            where id = $1
            for update
         ), updated as (
           update loyalty_accounts a
              set stamps = greatest(0, a.stamps + $2), updated_at = now()
             from locked l
            where a.id = l.id
            returning a.id, a.stamps, l.before_stamps
         ), event as (
           insert into loyalty_events(account_id, type, stamps_delta, note, created_by)
           select id, 'adjust', stamps - before_stamps, 'Ajuste manual', $3
             from updated
            where stamps <> before_stamps
           returning id
         )
         select id, stamps, stamps - before_stamps as applied_delta from updated`,
        [accountId, delta, access.profile.id],
      );
      if (!rows.length) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
      await audit(access.profile.id, 'loyalty.adjusted', {
        account_id: accountId,
        delta: Number(rows[0].applied_delta),
      });
      return NextResponse.json({ ok: true, stamps: rows[0].stamps }, { headers: noStore });
    }

    return badRequest('Ação inválida.');
  } catch (e) {
    console.error('[loyalty] erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível atualizar a fidelidade.' }, { status: 500 });
  }
}
