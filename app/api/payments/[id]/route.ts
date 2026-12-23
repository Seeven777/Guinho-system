import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { badRequest, isUuid, noStore } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Desfazer pagamento: apaga o registro (fica na auditoria). */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Pagamento inválido.');
  try {
    const rows = await db().query(
      'delete from payments where id = $1 returning id, order_id, amount_cents',
      [id],
    );
    if (!rows.length) return NextResponse.json({ error: 'Pagamento não encontrado.' }, { status: 404 });
    await audit(access.profile.id, 'payment.undone', {
      payment_id: id,
      order_id: rows[0].order_id,
      amount_cents: rows[0].amount_cents,
    });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[payments] delete erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível desfazer o pagamento.' }, { status: 500 });
  }
}
