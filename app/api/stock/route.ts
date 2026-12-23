import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { badRequest, intInRange, noStore, readJson, str } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');
  const name = str(data.name, 120);
  if (!name) return badRequest('Informe o nome do item de estoque.');
  const quantity = intInRange(data.quantity ?? 0, 0, 999_999);
  const minQuantity = intInRange(data.min_quantity ?? 2, 0, 999_999);
  if (quantity === null || minQuantity === null) return badRequest('Quantidade inválida.');
  const unit = str(data.unit, 12) || 'un';
  try {
    const rows = await db().query(
      `insert into stock_items(name, quantity, min_quantity, unit) values ($1,$2,$3,$4)
       on conflict (lower(name)) do update
         set quantity = stock_items.quantity + excluded.quantity,
             min_quantity = excluded.min_quantity, unit = excluded.unit, updated_at = now()
       returning id`,
      [name, quantity, minQuantity, unit],
    );
    await audit(access.profile.id, 'stock.upserted', { stock_id: rows[0].id, name });
    return NextResponse.json({ id: rows[0].id }, { status: 201, headers: noStore });
  } catch (e) {
    console.error('[stock] create erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar o estoque.' }, { status: 500 });
  }
}
