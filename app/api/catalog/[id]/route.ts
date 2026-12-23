import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db } from '@/lib/db';
import { badRequest, intInRange, isUuid, noStore, readJson, str } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, ctx: Ctx) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Serviço inválido.');
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  const sets: string[] = ['updated_at = now()'];
  const params: unknown[] = [id];
  const push = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };
  if ('name' in data) {
    const name = str(data.name, 120);
    if (!name) return badRequest('Informe o nome do serviço.');
    push('name', name);
  }
  if ('kind' in data) {
    if (data.kind !== 'peca' && data.kind !== 'servico') return badRequest('Tipo inválido.');
    push('kind', data.kind);
  }
  if ('default_price_cents' in data) {
    if (data.default_price_cents === null) {
      push('default_price_cents', null);
    } else {
      const price = intInRange(data.default_price_cents, 0, 100_000_000);
      if (price === null) return badRequest('Preço inválido.');
      push('default_price_cents', price);
    }
  }
  if ('is_active' in data) {
    if (typeof data.is_active !== 'boolean') return badRequest('Ativo inválido.');
    push('is_active', data.is_active);
  }

  try {
    const rows = await db().query(
      `update service_catalog set ${sets.join(', ')} where id = $1 returning id`,
      params,
    );
    if (!rows.length) return NextResponse.json({ error: 'Serviço não encontrado.' }, { status: 404 });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[catalog] patch erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar o serviço.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('Serviço inválido.');
  try {
    const rows = await db().query('delete from service_catalog where id = $1 returning id', [id]);
    if (!rows.length) return NextResponse.json({ error: 'Serviço não encontrado.' }, { status: 404 });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[catalog] delete erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível excluir o serviço.' }, { status: 500 });
  }
}
