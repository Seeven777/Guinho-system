import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { db } from '@/lib/db';
import { badRequest, intInRange, noStore, readJson, str } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');
  const name = str(data.name, 120);
  if (!name) return badRequest('Informe o nome do serviço.');
  if ('kind' in data && data.kind !== 'peca' && data.kind !== 'servico') return badRequest('Tipo inválido.');
  const kind = data.kind === 'peca' ? 'peca' : 'servico';
  let price: number | null = null;
  if (data.default_price_cents !== null && data.default_price_cents !== undefined) {
    price = intInRange(data.default_price_cents, 0, 100_000_000);
    if (price === null) return badRequest('Preço inválido.');
  }
  try {
    const rows = await db().query(
      `insert into service_catalog(name, kind, default_price_cents) values ($1,$2,$3)
       on conflict (lower(name)) do update
         set kind = excluded.kind, default_price_cents = excluded.default_price_cents,
             is_active = true, updated_at = now()
       returning id`,
      [name, kind, price],
    );
    return NextResponse.json({ id: rows[0].id }, { status: 201, headers: noStore });
  } catch (e) {
    console.error('[catalog] create erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar o serviço.' }, { status: 500 });
  }
}
