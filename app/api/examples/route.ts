import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { todayInSaoPaulo } from '@/lib/pure';
import { noStore } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Exemplos marcados is_example=true — só em Ajustes, só admin.
 * POST carrega; DELETE apaga todos os exemplos (OS + estoque).
 */
export async function POST() {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  try {
    const existing = await db().query('select count(*)::int as n from service_orders where is_example');
    if (Number(existing[0].n) > 0) {
      return NextResponse.json({ error: 'Os exemplos já estão carregados.' }, { status: 409 });
    }

    const examples: {
      name: string; model: string; plate: string; complaint: string; status: string;
      dueOffsetDays: number | null;
      items: { kind: string; description: string; origin: string; qty: number; cents: number; approval: string }[];
    }[] = [
      {
        name: 'Cliente Exemplo 1', model: 'Honda CG 160', plate: 'ABC1D23',
        complaint: 'Revisão dos 10 mil km', status: 'diagnosticando', dueOffsetDays: 1,
        items: [
          { kind: 'servico', description: 'Revisão completa', origin: 'oficina', qty: 1, cents: 15000, approval: 'pendente' },
          { kind: 'peca', description: 'Óleo 10W30 (1L)', origin: 'oficina', qty: 1, cents: 4500, approval: 'pendente' },
        ],
      },
      {
        name: 'Cliente Exemplo 2', model: 'Yamaha Factor 150', plate: 'XYZ9K87',
        complaint: 'Barulho na corrente', status: 'aguardando_aprovacao', dueOffsetDays: 0,
        items: [
          { kind: 'peca', description: 'Kit relação', origin: 'cliente_online', qty: 1, cents: 0, approval: 'pendente' },
          { kind: 'servico', description: 'Troca de relação', origin: 'oficina', qty: 1, cents: 8000, approval: 'pendente' },
        ],
      },
      {
        name: 'Cliente Exemplo 3', model: 'Honda Biz 125', plate: 'DEF4G56',
        complaint: 'Freio fraco', status: 'pronta', dueOffsetDays: -1,
        items: [
          { kind: 'servico', description: 'Troca de pastilha de freio', origin: 'oficina', qty: 1, cents: 6000, approval: 'aprovado' },
          { kind: 'peca', description: 'Pastilha de freio', origin: 'oficina', qty: 1, cents: 5500, approval: 'aprovado' },
        ],
      },
    ];

    for (const ex of examples) {
      const rows = await db().query(
        `insert into service_orders(customer_name, plate, model, complaint, status, due_date,
                                    is_example, created_by)
         values ($1,$2,$3,$4,$5,
                 case when $6::int is null then null else ($8::date + $6::int) end,
                 true, $7)
         returning id`,
        [ex.name, ex.plate, ex.model, ex.complaint, ex.status, ex.dueOffsetDays, access.profile.id, todayInSaoPaulo()],
      );
      const orderId = rows[0].id;
      for (const [i, item] of ex.items.entries()) {
        await db().query(
          `insert into order_items(order_id, kind, description, origin, quantity, unit_price_cents,
                                   approval, decided_at, decided_by, sort_order)
           values ($1,$2,$3,$4,$5,$6,$7,
                   case when $7 = 'pendente' then null else now() end,
                   case when $7 = 'pendente' then null else 'oficina' end, $8)`,
          [orderId, item.kind, item.description, item.origin, item.qty, item.cents, item.approval, i],
        );
      }
    }

    await db().query(
      `insert into stock_items(name, quantity, min_quantity, unit, is_example) values
         ('Exemplo: pastilha de freio CG', 1, 2, 'un', true),
         ('Exemplo: óleo 10W30 1L', 6, 2, 'un', true)
       on conflict (lower(name)) do nothing`,
    );
    await audit(access.profile.id, 'examples.loaded', {});
    return NextResponse.json({ ok: true }, { status: 201, headers: noStore });
  } catch (e) {
    console.error('[examples] load erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível carregar os exemplos.' }, { status: 500 });
  }
}

export async function DELETE() {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  try {
    const orders = await db().query('delete from service_orders where is_example returning id');
    const stock = await db().query('delete from stock_items where is_example returning id');
    await audit(access.profile.id, 'examples.cleared', { orders: orders.length, stock: stock.length });
    return NextResponse.json({ ok: true, orders: orders.length, stock: stock.length }, { headers: noStore });
  } catch (e) {
    console.error('[examples] clear erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível apagar os exemplos.' }, { status: 500 });
  }
}
