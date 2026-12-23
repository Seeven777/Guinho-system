// Assinatura de push escopada ao token de UMA OS (query injetável p/ testes).
import { isValidPublicToken } from './pure.ts';
import { hashToken } from './public-token.ts';
import { pushTagForOrder, validatePushSubscription } from './push-core.ts';
import { GENERIC_PUBLIC_ERROR, type QueryFn } from './public-order.ts';

export type PublicPushResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; body: { error: string } };

const generic = (): PublicPushResult => ({
  ok: false, status: 404, body: { error: GENERIC_PUBLIC_ERROR },
});

export async function handlePublicPush(input: {
  query: QueryFn;
  data: Record<string, unknown>;
  vapidPublicKey: string | null;
  userAgent?: string | null;
}): Promise<PublicPushResult> {
  const { query, data } = input;
  const token = typeof data.token === 'string' ? data.token : '';
  if (!isValidPublicToken(token)) return generic();
  const rows = await query(
    `select id, status from service_orders
      where public_token_hash = $1 and token_revoked_at is null and is_example = false
      limit 1`,
    [hashToken(token)],
  );
  const order = rows[0];
  if (!order) return generic();
  if (data.order_id !== undefined && String(data.order_id) !== String(order.id)) {
    return generic();
  }
  const tag = pushTagForOrder(String(order.id));

  if (data.action === 'key') {
    return {
      ok: true, status: 200,
      body: { vapid_public_key: input.vapidPublicKey, push_tag: tag },
    };
  }

  if (data.action === 'subscribe') {
    if (order.status === 'entregue_paga') {
      return { ok: false, status: 409, body: { error: 'Esta moto já foi entregue.' } };
    }
    if (!input.vapidPublicKey) {
      return { ok: false, status: 503, body: { error: 'Notificações ainda não configuradas.' } };
    }
    const sub = validatePushSubscription(data.subscription);
    if (!sub) return { ok: false, status: 400, body: { error: 'Assinatura inválida.' } };
    await query(
      `insert into push_subscriptions(order_id, endpoint, p256dh, auth, user_agent)
       values ($1,$2,$3,$4,$5)
       on conflict (order_id, endpoint) do update
         set p256dh = excluded.p256dh, auth = excluded.auth,
             user_agent = excluded.user_agent, last_seen_at = now()`,
      [order.id, sub.endpoint, sub.keys.p256dh, sub.keys.auth,
       (input.userAgent || '').slice(0, 300) || null],
    );
    return { ok: true, status: 200, body: { ok: true, push_tag: tag } };
  }

  if (data.action === 'unsubscribe') {
    const endpoint = typeof data.endpoint === 'string' ? data.endpoint : '';
    if (!endpoint || endpoint.length > 2048) {
      return { ok: false, status: 400, body: { error: 'Assinatura inválida.' } };
    }
    await query(
      'delete from push_subscriptions where order_id = $1 and endpoint = $2',
      [order.id, endpoint],
    );
    return { ok: true, status: 200, body: { ok: true, push_tag: tag } };
  }

  return { ok: false, status: 400, body: { error: 'Ação inválida.' } };
}
