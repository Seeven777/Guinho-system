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
        `update loyalty_accounts
            set stamps = stamps - $2, total_redeemed = total_redeemed + 1, updated_at = now()
          where id = $1 and stamps >= $2
          returning id, stamps`,
        [accountId, settings.loyalty_goal],
      );
      if (!rows.length) {
        return NextResponse.json(
          { error: `Ainda não completou ${settings.loyalty_goal} carimbos.` },
          { status: 409 },
        );
      }
      await db().query(
        `insert into loyalty_events(account_id, type, stamps_delta, note, created_by)
         values ($1,'redeem',$2,$3,$4)`,
        [accountId, -settings.loyalty_goal, settings.loyalty_reward, access.profile.id],
      );
      await audit(access.profile.id, 'loyalty.redeemed', { account_id: accountId, reward: settings.loyalty_reward });
      return NextResponse.json({ ok: true, stamps: rows[0].stamps }, { headers: noStore });
    }

    if (data.action === 'adjust') {
      const delta = intInRange(data.delta, -50, 50);
      if (delta === null || delta === 0) return badRequest('Ajuste inválido.');
      const rows = await db().query(
        'update loyalty_accounts set stamps = greatest(0, stamps + $2), updated_at = now() where id = $1 returning id, stamps',
        [accountId, delta],
      );
      if (!rows.length) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
      await db().query(
        `insert into loyalty_events(account_id, type, stamps_delta, note, created_by)
         values ($1,'adjust',$2,'Ajuste manual',$3)`,
        [accountId, delta, access.profile.id],
      );
      await audit(access.profile.id, 'loyalty.adjusted', { account_id: accountId, delta });
      return NextResponse.json({ ok: true, stamps: rows[0].stamps }, { headers: noStore });
    }

    return badRequest('Ação inválida.');
  } catch (e) {
    console.error('[loyalty] erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível atualizar a fidelidade.' }, { status: 500 });
  }
}
