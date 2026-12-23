import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPushPayload, isExpiredPushStatus, pushEventForStatus,
  validatePushSubscription,
} from '../lib/push-core.ts';
import { handlePublicPush } from '../lib/push-public.ts';
import { deliverOrderPush } from '../lib/push-delivery.ts';
import { generatePublicToken, hashToken } from '../lib/public-token.ts';

const ORDER_A = '11111111-1111-4111-8111-111111111111';
const ORDER_B = '22222222-2222-4222-8222-222222222222';
const SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  keys: {
    p256dh: 'B'.repeat(80),
    auth: 'a'.repeat(22),
  },
};

function makeDb() {
  const tokenA = generatePublicToken();
  const tokenRevoked = generatePublicToken();
  const orders = [
    { id: ORDER_A, status: 'em_servico', hash: hashToken(tokenA), revoked: false },
    { id: ORDER_B, status: 'em_servico', hash: hashToken(generatePublicToken()), revoked: false },
    { id: ORDER_B, status: 'em_servico', hash: hashToken(tokenRevoked), revoked: true },
  ];
  const subs = [];
  const deliveries = [];
  const query = async (sql, params = []) => {
    const text = sql.replace(/\s+/g, ' ');
    if (text.includes('from service_orders') && text.includes('public_token_hash')) {
      const order = orders.find((o) => o.hash === params[0] && !o.revoked);
      return order ? [{ id: order.id, status: order.status }] : [];
    }
    if (text.startsWith('insert into push_subscriptions')) {
      const [order_id, endpoint, p256dh, auth] = params;
      const existing = subs.find((s) => s.order_id === order_id && s.endpoint === endpoint);
      if (existing) Object.assign(existing, { p256dh, auth });
      else subs.push({ id: `sub-${subs.length + 1}`, order_id, endpoint, p256dh, auth });
      return [];
    }
    if (text.startsWith('delete from push_subscriptions where order_id =')) {
      const [order_id, endpoint] = params;
      const index = subs.findIndex((s) => s.order_id === order_id && s.endpoint === endpoint);
      if (index >= 0) subs.splice(index, 1);
      return [];
    }
    if (text.startsWith('delete from push_subscriptions where id')) {
      const index = subs.findIndex((s) => s.id === params[0]);
      if (index >= 0) subs.splice(index, 1);
      return [];
    }
    if (text.includes('from push_subscriptions')) {
      return subs.filter((s) => s.order_id === params[0]);
    }
    if (text.startsWith('insert into push_deliveries')) {
      const [subscription_id, order_id, event_key] = params;
      if (deliveries.some((d) => d.subscription_id === subscription_id && d.event_key === event_key)) {
        return [];
      }
      const row = { id: `del-${deliveries.length + 1}`, subscription_id, order_id, event_key, status: 'reserved' };
      deliveries.push(row);
      return [{ id: row.id }];
    }
    if (text.startsWith('update push_deliveries')) {
      const row = deliveries.find((d) => d.id === params[0]);
      if (row) row.status = text.includes("'sent'") ? 'sent' : 'failed';
      return [];
    }
    throw new Error(`query não simulada: ${text}`);
  };
  return { query, tokenA, tokenRevoked, subs, deliveries, orders };
}

test('assinatura válida só de serviço de push conhecido', () => {
  assert.ok(validatePushSubscription(SUB));
  assert.ok(validatePushSubscription({
    ...SUB, endpoint: 'https://web.push.apple.com/abc',
  }));
  assert.equal(validatePushSubscription({
    ...SUB, endpoint: 'https://exemplo.com/push',
  }), null);
  assert.equal(validatePushSubscription({
    ...SUB, endpoint: 'http://fcm.googleapis.com/fcm/send/abc',
  }), null);
  assert.equal(validatePushSubscription({ endpoint: SUB.endpoint, keys: {} }), null);
});

test('push assina só a OS do token; inválido/revogado/outra OS não assina', async () => {
  const db = makeDb();
  const ok = await handlePublicPush({
    query: db.query, vapidPublicKey: 'publica',
    data: { token: db.tokenA, action: 'subscribe', subscription: SUB },
  });
  assert.equal(ok.ok, true);
  assert.equal(db.subs.length, 1);
  assert.equal(db.subs[0].order_id, ORDER_A);

  for (const data of [
    { token: 'codigo-generico', action: 'subscribe', subscription: SUB },
    { token: db.tokenRevoked, action: 'subscribe', subscription: SUB },
    { token: db.tokenA, order_id: ORDER_B, action: 'subscribe', subscription: SUB },
  ]) {
    const blocked = await handlePublicPush({
      query: db.query, vapidPublicKey: 'publica', data,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 404);
  }
  assert.equal(db.subs.length, 1);

  // Reassinar o mesmo aparelho não duplica; desativar remove só desta OS.
  await handlePublicPush({
    query: db.query, vapidPublicKey: 'publica',
    data: { token: db.tokenA, action: 'subscribe', subscription: SUB },
  });
  assert.equal(db.subs.length, 1);
  await handlePublicPush({
    query: db.query, vapidPublicKey: 'publica',
    data: { token: db.tokenA, action: 'unsubscribe', endpoint: SUB.endpoint },
  });
  assert.equal(db.subs.length, 0);
});

test('evento de push só em mudança importante', () => {
  assert.equal(pushEventForStatus('pronta'), 'ready');
  assert.equal(pushEventForStatus('aguardando_aprovacao'), 'waiting_approval');
  assert.equal(pushEventForStatus('em_servico', { pendingItems: 1 }), 'waiting_approval');
  assert.equal(pushEventForStatus('aguardando_peca', { clientPart: true }), 'waiting_client_part');
  assert.equal(pushEventForStatus('aguardando_peca', { clientPart: false }), null);
  assert.equal(pushEventForStatus('chegou'), null);
  assert.equal(pushEventForStatus('diagnosticando'), null);
  assert.equal(pushEventForStatus('entregue_paga'), null);
});

test('conteúdo da notificação é mínimo e seguro', () => {
  const payload = buildPushPayload({
    workshopName: 'Guinho Moto Peças',
    orderId: ORDER_A,
    model: 'CG 160',
    vehicleUnspecified: false,
    plate: 'ABC1D23',
    event: 'ready',
  });
  assert.match(payload.body, /CG 160/);
  assert.match(payload.body, /pronta para retirada/);
  assert.equal(payload.tag, `guinho-order-${ORDER_A}`);
  const text = JSON.stringify(payload);
  assert.ok(!/pix|telefone|whatsapp|R\$/i.test(text));
});

test('entrega deduplica evento e limpa endpoint expirado', async () => {
  const db = makeDb();
  await handlePublicPush({
    query: db.query, vapidPublicKey: 'publica',
    data: { token: db.tokenA, action: 'subscribe', subscription: SUB },
  });
  const payload = buildPushPayload({
    workshopName: 'Guinho Moto Peças', orderId: ORDER_A,
    model: 'CG 160', vehicleUnspecified: false, plate: null, event: 'ready',
  });
  let sends = 0;
  const send = async () => { sends += 1; };
  const first = await deliverOrderPush({
    query: db.query, send, orderId: ORDER_A,
    eventKey: 'status:pronta:2026-12-23T18:00:00Z', payload,
  });
  const retry = await deliverOrderPush({
    query: db.query, send, orderId: ORDER_A,
    eventKey: 'status:pronta:2026-12-23T18:00:00Z', payload,
  });
  assert.equal(first.sent, 1);
  assert.equal(retry.skipped, 1);
  assert.equal(sends, 1);

  const expired = await deliverOrderPush({
    query: db.query,
    send: async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); },
    orderId: ORDER_A,
    eventKey: 'status:pronta:outra',
    payload,
  });
  assert.equal(expired.expired, 1);
  assert.equal(db.subs.length, 0);
  assert.ok(isExpiredPushStatus(404));
  assert.ok(!isExpiredPushStatus(500));
});
