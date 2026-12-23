import { NextResponse } from 'next/server';
import { requireAdmin, requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { badRequest, intInRange, isUuid, noStore, readJson, str } from '@/lib/validate';
import { notifyBudgetPending } from '@/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const KINDS = ['servico', 'peca'];
const ORIGINS = ['oficina', 'cliente_online', 'cliente_loja'];
const APPROVALS = ['pendente', 'aprovado', 'recusado'];

export async function PATCH(request: Request, ctx: Ctx) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Item inválido.');
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  const sets: string[] = ['updated_at = now()'];
  const params: unknown[] = [id];
  const push = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if ('description' in data) {
    const description = str(data.description, 160);
    if (!description) return badRequest('Descreva o serviço ou a peça.');
    push('description', description);
  }
  if ('kind' in data) {
    if (!KINDS.includes(String(data.kind))) return badRequest('Tipo inválido.');
    push('kind', String(data.kind));
  }
  if ('origin' in data) {
    if (!ORIGINS.includes(String(data.origin))) return badRequest('Origem inválida.');
    push('origin', String(data.origin));
  }
  if ('quantity' in data) {
    const quantity = intInRange(data.quantity, 1, 999);
    if (quantity === null) return badRequest('Quantidade inválida.');
    push('quantity', quantity);
  }
  if ('unit_price_cents' in data) {
    const price = intInRange(data.unit_price_cents, 0, 100_000_000);
    if (price === null) return badRequest('Valor inválido.');
    push('unit_price_cents', price);
  }
  if ('approval' in data) {
    if (!APPROVALS.includes(String(data.approval))) return badRequest('Aprovação inválida.');
    push('approval', String(data.approval));
    if (data.approval === 'pendente') {
      sets.push('decided_at = null', 'decided_by = null');
    } else {
      sets.push('decided_at = now()', "decided_by = 'oficina'");
    }
  }

  try {
    const current = await db().query(
      `select i.id, i.approval, o.status, o.is_example
         from order_items i join service_orders o on o.id = i.order_id
        where i.id = $1`,
      [id],
    );
    if (!current.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
    if (current[0].is_example) return badRequest('OS de exemplo é só para olhar.');
    if (current[0].status === 'entregue_paga') {
      return NextResponse.json({ error: 'OS entregue: volte o status antes de mudar o orçamento.' }, { status: 409 });
    }
    const onlyReturningToPending =
      data.approval === 'pendente' &&
      Object.keys(data).every((key) => key === 'approval');
    if (current[0].approval !== 'pendente' && !onlyReturningToPending) {
      return NextResponse.json(
        { error: 'Item já decidido: volte para “aguardando” antes de alterar ou decidir de novo.' },
        { status: 409 },
      );
    }
    const rows = await db().query(
      `update order_items set ${sets.join(', ')} where id = $1 returning id, order_id`,
      params,
    );
    if (!rows.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
    await audit(access.profile.id, 'order.item_updated', { item_id: id, order_id: rows[0].order_id });
    if (data.approval === 'pendente') {
      await notifyBudgetPending(String(rows[0].order_id), id);
    }
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[items] patch erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar o item.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Item inválido.');
  try {
    const current = await db().query(
      `select i.id, i.approval, o.status, o.is_example
         from order_items i join service_orders o on o.id = i.order_id
        where i.id = $1`,
      [id],
    );
    if (!current.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
    if (current[0].is_example) return badRequest('OS de exemplo é só para olhar.');
    if (current[0].status === 'entregue_paga') {
      return NextResponse.json({ error: 'OS entregue: volte o status antes de mudar o orçamento.' }, { status: 409 });
    }
    if (current[0].approval !== 'pendente') {
      return NextResponse.json(
        { error: 'Item já decidido: volte para “aguardando” antes de excluir.' },
        { status: 409 },
      );
    }
    const rows = await db().query('delete from order_items where id = $1 returning id', [id]);
    if (!rows.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
    await audit(access.profile.id, 'order.item_deleted', { item_id: id });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[items] delete erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível excluir o item.' }, { status: 500 });
  }
}
