// Entrega com dedupe por assinatura+evento (query/sender injetáveis).
import { isExpiredPushStatus, type PushPayload } from './push-core.ts';
import type { QueryFn } from './public-order.ts';

export type PushSender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<void>;

export async function deliverOrderPush(input: {
  query: QueryFn;
  send: PushSender;
  orderId: string;
  eventKey: string;
  payload: PushPayload;
}): Promise<{ sent: number; skipped: number; expired: number }> {
  const subs = await input.query(
    `select id, endpoint, p256dh, auth from push_subscriptions
      where order_id = $1 order by created_at`,
    [input.orderId],
  );
  let sent = 0;
  let skipped = 0;
  let expired = 0;
  for (const sub of subs) {
    // Reserva o evento antes de enviar: retry/duplo clique não duplica.
    const reserved = await input.query(
      `insert into push_deliveries(subscription_id, order_id, event_key)
       values ($1,$2,$3)
       on conflict (subscription_id, event_key) do nothing
       returning id`,
      [sub.id, input.orderId, input.eventKey],
    );
    if (!reserved.length) {
      skipped += 1;
      continue;
    }
    try {
      await input.send(
        {
          endpoint: String(sub.endpoint),
          keys: { p256dh: String(sub.p256dh), auth: String(sub.auth) },
        },
        JSON.stringify(input.payload),
      );
      await input.query(
        "update push_deliveries set status = 'sent', sent_at = now() where id = $1",
        [reserved[0].id],
      );
      sent += 1;
    } catch (e) {
      const status = (e as { statusCode?: number; status?: number })?.statusCode
        ?? (e as { status?: number })?.status;
      await input.query(
        "update push_deliveries set status = 'failed' where id = $1",
        [reserved[0].id],
      ).catch(() => []);
      if (isExpiredPushStatus(status)) {
        await input.query('delete from push_subscriptions where id = $1', [sub.id]);
        expired += 1;
      }
    }
  }
  return { sent, skipped, expired };
}
