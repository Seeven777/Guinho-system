// Envio real de Web Push (VAPID só em env). Falha de push nunca bloqueia
// salvar status/orçamento: toda função daqui captura o próprio erro.
import { sendNotification, setVapidDetails } from 'web-push';
import { db } from '@/lib/db';
import type { OrderStatus } from '@/lib/pure';
import {
  buildPushPayload, pushEventForStatus, type PushEventKind,
} from '@/lib/push-core';
import { deliverOrderPush } from '@/lib/push-delivery';

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function vapidConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY
    && process.env.VAPID_PRIVATE_KEY
    && process.env.VAPID_SUBJECT,
  );
}

async function notify(orderId: string, event: PushEventKind, eventKey: string) {
  if (!vapidConfigured()) return;
  const rows = await db().query(
    `select o.id, o.model, o.vehicle_unspecified, o.plate, o.status, o.is_example,
            s.workshop_name
       from service_orders o
       cross join workshop_settings s
      where o.id = $1 and s.id = 1
      limit 1`,
    [orderId],
  );
  const order = rows[0] as Record<string, unknown> | undefined;
  if (!order || order.is_example) return;
  const payload = buildPushPayload({
    workshopName: String(order.workshop_name || 'Guinho Moto Peças'),
    orderId,
    model: (order.model as string) || null,
    vehicleUnspecified: Boolean(order.vehicle_unspecified),
    plate: (order.plate as string) || null,
    event,
  });
  setVapidDetails(
    process.env.VAPID_SUBJECT as string,
    process.env.VAPID_PUBLIC_KEY as string,
    process.env.VAPID_PRIVATE_KEY as string,
  );
  await deliverOrderPush({
    query: (sql, params) => db().query(sql, params as never[]),
    send: async (subscription, body) => {
      await sendNotification(subscription, body, {
        TTL: 60 * 60 * 12,
        urgency: event === 'ready' ? 'high' : 'normal',
        topic: payload.tag.slice(-32),
      });
    },
    orderId,
    eventKey,
    payload,
  });
}

/** Mudança de status importante avisa; entregue encerra as assinaturas. */
export async function notifyOrderStatus(orderId: string): Promise<void> {
  try {
    const rows = await db().query(
      `select status, status_changed_at,
              (select count(*)::int from order_items
                where order_id = service_orders.id and approval = 'pendente') as pending_items,
              exists (
                select 1 from order_items
                 where order_id = service_orders.id
                   and origin in ('cliente_online','cliente_loja')
                   and approval = 'aprovado'
              ) as client_part
         from service_orders where id = $1`,
      [orderId],
    );
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row) return;
    if (row.status === 'entregue_paga') {
      await db().query('delete from push_subscriptions where order_id = $1', [orderId]);
      return;
    }
    const event = pushEventForStatus(row.status as OrderStatus, {
      pendingItems: Number(row.pending_items || 0),
      clientPart: Boolean(row.client_part),
    });
    if (!event) return;
    const changedAt = row.status_changed_at instanceof Date
      ? row.status_changed_at.toISOString()
      : String(row.status_changed_at);
    await notify(orderId, event, `status:${row.status}:${changedAt}`);
  } catch (e) {
    console.error('[push] status', e instanceof Error ? e.message : e);
  }
}

/** Item novo/voltando para aguardando: orçamento para o cliente aprovar. */
export async function notifyBudgetPending(orderId: string, itemId: string): Promise<void> {
  try {
    const rows = await db().query(
      `select i.updated_at, o.status from order_items i
         join service_orders o on o.id = i.order_id
        where i.id = $1 and i.order_id = $2 and i.approval = 'pendente'`,
      [itemId, orderId],
    );
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row || row.status === 'entregue_paga' || row.status === 'pronta') return;
    const updatedAt = row.updated_at instanceof Date
      ? row.updated_at.toISOString()
      : String(row.updated_at);
    await notify(orderId, 'budget_pending', `budget:${itemId}:${updatedAt}`);
  } catch (e) {
    console.error('[push] budget', e instanceof Error ? e.message : e);
  }
}

export async function clearOrderPush(orderId: string): Promise<void> {
  try {
    await db().query('delete from push_subscriptions where order_id = $1', [orderId]);
  } catch (e) {
    console.error('[push] clear', e instanceof Error ? e.message : e);
  }
}
