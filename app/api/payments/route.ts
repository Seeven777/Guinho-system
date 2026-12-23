import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { badRequest, intInRange, isUuid, noStore, optionalStr, readJson } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const METHODS = ['pix', 'dinheiro', 'cartao', 'outro'];

/** Registra pagamento manual (Pix/dinheiro/cartão), sem gateway. */
export async function POST(request: Request) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');
  const orderId = String(data.order_id || '');
  if (!isUuid(orderId)) return badRequest('OS inválida.');
  if ('method' in data && !METHODS.includes(String(data.method))) return badRequest('Forma de pagamento inválida.');
  const method = String(data.method || 'pix');
  const amount = intInRange(data.amount_cents, 1, 100_000_000);
  if (amount === null) return badRequest('Informe um valor maior que zero.');

  try {
    const order = await db().query(
      `select o.id, o.is_example,
              coalesce((select sum(quantity * unit_price_cents) from order_items
                         where order_id = o.id and approval = 'aprovado'), 0)::int as approved_cents,
              coalesce((select sum(amount_cents) from payments where order_id = o.id), 0)::int as paid_cents
         from service_orders o where o.id = $1`,
      [orderId],
    );
    if (!order.length) return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
    if (order[0].is_example) return badRequest('OS de exemplo não recebe pagamento.');
    const balance = Math.max(0, Number(order[0].approved_cents) - Number(order[0].paid_cents));
    if (balance <= 0) {
      return NextResponse.json({ error: 'Esta OS não tem saldo a receber.' }, { status: 409 });
    }
    if (amount > balance) return badRequest('Valor maior que o saldo a receber.');
    const rows = await db().query(
      `insert into payments(order_id, method, amount_cents, note, created_by)
       values ($1,$2,$3,$4,$5) returning id`,
      [orderId, method, amount, optionalStr(data.note, 200), access.profile.id],
    );
    await audit(access.profile.id, 'payment.recorded', { order_id: orderId, payment_id: rows[0].id, amount_cents: amount, method });
    return NextResponse.json({ id: rows[0].id }, { status: 201, headers: noStore });
  } catch (e) {
    console.error('[payments] create erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível registrar o pagamento.' }, { status: 500 });
  }
}
