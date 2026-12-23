import { NextResponse } from 'next/server';
import { requireAdmin, requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { badRequest, intInRange, isUuid, noStore, readJson, str } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH: ajuste rápido { delta: +1|-1 } ou edição de campos. */
export async function PATCH(request: Request, ctx: Ctx) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Item de estoque inválido.');
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  try {
    if ('delta' in data) {
      const delta = intInRange(data.delta, -999_999, 999_999);
      if (delta === null || delta === 0) return badRequest('Ajuste inválido.');
      const rows = await db().query(
        'update stock_items set quantity = greatest(0, quantity + $2), updated_at = now() where id = $1 returning id, quantity',
        [id, delta],
      );
      if (!rows.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
      await audit(access.profile.id, 'stock.adjusted', { stock_id: id, delta });
      return NextResponse.json({ ok: true, quantity: rows[0].quantity }, { headers: noStore });
    }

    const sets: string[] = ['updated_at = now()'];
    const params: unknown[] = [id];
    const push = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if ('name' in data) {
      const name = str(data.name, 120);
      if (!name) return badRequest('Informe o nome do item.');
      push('name', name);
    }
    if ('quantity' in data) {
      const quantity = intInRange(data.quantity, 0, 999_999);
      if (quantity === null) return badRequest('Quantidade inválida.');
      push('quantity', quantity);
    }
    if ('min_quantity' in data) {
      const min = intInRange(data.min_quantity, 0, 999_999);
      if (min === null) return badRequest('Mínimo inválido.');
      push('min_quantity', min);
    }
    if ('unit' in data) push('unit', str(data.unit, 12) || 'un');

    const rows = await db().query(
      `update stock_items set ${sets.join(', ')} where id = $1 returning id`,
      params,
    );
    if (!rows.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[stock] patch erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar o estoque.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Item de estoque inválido.');
  try {
    const rows = await db().query('delete from stock_items where id = $1 returning id', [id]);
    if (!rows.length) return NextResponse.json({ error: 'Item não encontrado.' }, { status: 404 });
    await audit(access.profile.id, 'stock.deleted', { stock_id: id });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[stock] delete erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível excluir o item.' }, { status: 500 });
  }
}
