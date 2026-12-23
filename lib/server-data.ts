import { createHash } from 'node:crypto';
import { db } from '@/lib/db';
import { loyaltyKey, todayInSaoPaulo } from '@/lib/pure';
import type { Order, PanelState, Profile, Settings } from '@/lib/types';

export const hashSecret = (value: string) => createHash('sha256').update(value).digest('hex');

function iso(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function dateOnly(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export async function getSettings(): Promise<Settings> {
  const rows = await db().query('select * from workshop_settings where id = 1');
  const s = rows[0] as Record<string, unknown> | undefined;
  if (!s) throw new Error('workshop_settings vazia — aplique neon/001_init.sql');
  return {
    workshop_name: String(s.workshop_name),
    whatsapp: (s.whatsapp as string) || null,
    pix_key: (s.pix_key as string) || null,
    pix_receiver_name: (s.pix_receiver_name as string) || null,
    address: String(s.address),
    maps_url: String(s.maps_url),
    hours_text: String(s.hours_text),
    loyalty_goal: Number(s.loyalty_goal),
    loyalty_reward: String(s.loyalty_reward),
    loyalty_stamp_on: s.loyalty_stamp_on === 'ready' ? 'ready' : 'paid',
    alerts_enabled: Boolean(s.alerts_enabled),
    default_stock_minimum: Number(s.default_stock_minimum),
  };
}

export async function getPanelState(profile: Profile): Promise<PanelState> {
  const today = todayInSaoPaulo();
  const [settings, orderRows, itemRows, paymentRows, stock, catalog, loyalty, cashRows] = await Promise.all([
    getSettings(),
    db().query(
      `select o.id, o.customer_id, o.customer_name, o.whatsapp, o.plate, o.model,
              o.vehicle_unspecified, o.complaint, o.notes, o.status, o.due_date,
              o.is_example, o.created_at, o.updated_at, o.status_changed_at, o.delivered_at,
              (o.public_token_hash is not null and o.token_revoked_at is null) as has_public_link,
              (o.token_revoked_at is not null) as link_revoked
         from service_orders o
        order by o.created_at desc limit 500`,
    ),
    db().query(
      `select id, order_id, kind, description, origin, quantity, unit_price_cents,
              approval, decided_at, decided_by
         from order_items order by sort_order, created_at`,
    ),
    db().query(
      'select id, order_id, method, amount_cents, note, paid_at from payments order by paid_at desc limit 1000',
    ),
    db().query('select id, name, quantity, min_quantity, unit, is_example from stock_items order by lower(name)'),
    db().query(
      'select id, name, kind, default_price_cents, is_active from service_catalog order by lower(name)',
    ),
    db().query(
      'select id, customer_id, customer_key, customer_name, stamps, total_redeemed, updated_at from loyalty_accounts order by stamps desc, lower(customer_name)',
    ),
    db().query(
      `select coalesce(sum(amount_cents),0)::int as total, count(*)::int as n from payments
        where (paid_at at time zone 'America/Sao_Paulo')::date = $1::date`,
      [today],
    ),
  ]);

  const itemsByOrder = new Map<string, Order['items']>();
  for (const raw of itemRows as Record<string, unknown>[]) {
    const item = {
      id: String(raw.id),
      order_id: String(raw.order_id),
      kind: raw.kind as 'servico' | 'peca',
      description: String(raw.description),
      origin: raw.origin as Order['items'][number]['origin'],
      quantity: Number(raw.quantity),
      unit_price_cents: Number(raw.unit_price_cents),
      approval: raw.approval as Order['items'][number]['approval'],
      decided_at: iso(raw.decided_at),
      decided_by: (raw.decided_by as 'cliente' | 'oficina' | null) || null,
    };
    const list = itemsByOrder.get(item.order_id) || [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const paymentsByOrder = new Map<string, Order['payments']>();
  for (const raw of paymentRows as Record<string, unknown>[]) {
    const payment = {
      id: String(raw.id),
      order_id: String(raw.order_id),
      method: raw.method as Order['payments'][number]['method'],
      amount_cents: Number(raw.amount_cents),
      note: (raw.note as string) || null,
      paid_at: iso(raw.paid_at) || new Date().toISOString(),
    };
    const list = paymentsByOrder.get(payment.order_id) || [];
    list.push(payment);
    paymentsByOrder.set(payment.order_id, list);
  }

  const orders: Order[] = (orderRows as Record<string, unknown>[]).map((raw) => {
    const id = String(raw.id);
    const payments = paymentsByOrder.get(id) || [];
    return {
      id,
      customer_id: (raw.customer_id as string) || null,
      has_public_link: Boolean(raw.has_public_link),
      link_revoked: Boolean(raw.link_revoked),
      customer_name: String(raw.customer_name),
      whatsapp: (raw.whatsapp as string) || null,
      plate: (raw.plate as string) || null,
      model: (raw.model as string) || null,
      vehicle_unspecified: Boolean(raw.vehicle_unspecified),
      complaint: (raw.complaint as string) || null,
      notes: (raw.notes as string) || null,
      status: raw.status as Order['status'],
      due_date: dateOnly(raw.due_date),
      is_example: Boolean(raw.is_example),
      created_at: iso(raw.created_at) || '',
      updated_at: iso(raw.updated_at) || '',
      status_changed_at: iso(raw.status_changed_at) || '',
      delivered_at: iso(raw.delivered_at),
      items: itemsByOrder.get(id) || [],
      payments,
      paid_cents: payments.reduce((sum, p) => sum + p.amount_cents, 0),
    };
  });

  const cash = (cashRows as Record<string, unknown>[])[0] || { total: 0, n: 0 };
  return {
    profile,
    settings,
    orders,
    stock: (stock as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      quantity: Number(r.quantity),
      min_quantity: Number(r.min_quantity),
      unit: String(r.unit),
      is_example: Boolean(r.is_example),
    })),
    catalog: (catalog as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      kind: r.kind as 'servico' | 'peca',
      default_price_cents: r.default_price_cents === null ? null : Number(r.default_price_cents),
      is_active: Boolean(r.is_active),
    })),
    loyalty: (loyalty as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      customer_id: (r.customer_id as string) || null,
      customer_key: String(r.customer_key),
      customer_name: String(r.customer_name),
      stamps: Number(r.stamps),
      total_redeemed: Number(r.total_redeemed),
      updated_at: iso(r.updated_at) || '',
    })),
    cashTodayCents: Number(cash.total),
    cashTodayCount: Number(cash.n),
  };
}

/**
 * Carimbo de fidelidade: 1 por OS, quando ela chega no marco configurado
 * ('paid' = Entregue/Paga, 'ready' = Pronta). Ao voltar o status, desfaz.
 * A conta é a do cliente persistente (customer_id) — o mesmo cartão acumula
 * entre OS. OS antiga sem customer_id usa a chave legada por compatibilidade.
 */
export async function syncLoyaltyStamp(orderId: string, actorId: string | null): Promise<void> {
  const settings = await getSettings();
  const rows = await db().query(
    'select customer_id, customer_name, whatsapp, status, is_example from service_orders where id = $1',
    [orderId],
  );
  const order = rows[0] as
    | {
        customer_id: string | null;
        customer_name: string;
        whatsapp: string | null;
        status: string;
        is_example: boolean;
      }
    | undefined;
  if (!order || order.is_example) return;

  const milestone = settings.loyalty_stamp_on === 'ready' ? 'pronta' : 'entregue_paga';
  const reached =
    order.status === milestone ||
    (settings.loyalty_stamp_on === 'ready' && order.status === 'entregue_paga');

  const existing = await db().query(
    "select id, account_id from loyalty_events where order_id = $1 and type = 'stamp' limit 1",
    [orderId],
  );

  if (reached && !existing.length) {
    let accountId: string;
    if (order.customer_id) {
      const accounts = await db().query(
        `insert into loyalty_accounts(customer_id, customer_key, customer_name, stamps)
         values ($1, $2, $3, 1)
         on conflict (customer_id) where customer_id is not null do update
           set stamps = loyalty_accounts.stamps + 1,
               customer_name = excluded.customer_name,
               updated_at = now()
         returning id`,
        [order.customer_id, `customer:${order.customer_id}`, order.customer_name],
      );
      accountId = String(accounts[0].id);
    } else {
      const key = loyaltyKey(order.whatsapp, order.customer_name);
      const accounts = await db().query(
        `insert into loyalty_accounts(customer_key, customer_name, stamps)
         values ($1,$2,1)
         on conflict (customer_key) do update
           set stamps = loyalty_accounts.stamps + 1,
               customer_name = excluded.customer_name,
               updated_at = now()
         returning id`,
        [key, order.customer_name],
      );
      accountId = String(accounts[0].id);
    }
    await db().query(
      `insert into loyalty_events(account_id, order_id, type, stamps_delta, created_by)
       values ($1,$2,'stamp',1,$3)
       on conflict do nothing`,
      [accountId, orderId, actorId],
    );
  } else if (!reached && existing.length) {
    const event = existing[0] as { id: string; account_id: string };
    await db().query('delete from loyalty_events where id = $1', [event.id]);
    await db().query(
      'update loyalty_accounts set stamps = greatest(0, stamps - 1), updated_at = now() where id = $1',
      [event.account_id],
    );
  }
}
