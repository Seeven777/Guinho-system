import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { badRequest, intInRange, isUuid, noStore, readJson, str } from '@/lib/validate';
import { notifyBudgetPending } from '@/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KINDS = ['servico', 'peca'];
const ORIGINS = ['oficina', 'cliente_online', 'cliente_loja'];
const APPROVALS = ['pendente', 'aprovado', 'recusado'];

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('OS inválida.');
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  const description = str(data.description, 160);
  if (!description) return badRequest('Descreva o serviço ou a peça.');
  if ('kind' in data && !KINDS.includes(String(data.kind))) return badRequest('Tipo inválido.');
  if ('origin' in data && !ORIGINS.includes(String(data.origin))) return badRequest('Origem inválida.');
  if ('approval' in data && !APPROVALS.includes(String(data.approval))) return badRequest('Aprovação inválida.');
  const kind = String(data.kind || 'servico');
  const origin = String(data.origin || 'oficina');
  const approval = String(data.approval || 'pendente');
  if (approval === 'recusado') return badRequest('Item novo entra aguardando ou já aprovado.');
  const quantity = intInRange(data.quantity ?? 1, 1, 999);
  const unitPrice = intInRange(data.unit_price_cents ?? 0, 0, 100_000_000);
  if (quantity === null) return badRequest('Quantidade inválida.');
  if (unitPrice === null) return badRequest('Valor inválido.');

  try {
    const order = await db().query(
      'select id, status, is_example from service_orders where id = $1', [id],
    );
    if (!order.length) return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
    if (order[0].is_example) return badRequest('OS de exemplo é só para olhar. Apague os exemplos em Ajustes.');
    if (order[0].status === 'entregue_paga') {
      return NextResponse.json({ error: 'OS entregue: volte o status antes de mudar o orçamento.' }, { status: 409 });
    }
    const rows = await db().query(
      `insert into order_items(order_id, kind, description, origin, quantity, unit_price_cents,
                               approval, decided_at, decided_by, sort_order)
       values ($1,$2,$3,$4,$5,$6,$7,
               case when $7 = 'pendente' then null else now() end,
               case when $7 = 'pendente' then null else 'oficina' end,
               (select coalesce(max(sort_order),0)+1 from order_items where order_id = $1))
       returning id`,
      [id, kind, description, origin, quantity, unitPrice, approval],
    );
    await audit(access.profile.id, 'order.item_added', { order_id: id, item_id: rows[0].id });
    if (approval === 'pendente') await notifyBudgetPending(id, String(rows[0].id));
    return NextResponse.json({ id: rows[0].id }, { status: 201, headers: noStore });
  } catch (e) {
    console.error('[items] create erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível adicionar o item.' }, { status: 500 });
  }
}
