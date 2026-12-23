import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handlePublicOrder, GENERIC_PUBLIC_ERROR } from '../lib/public-order.ts';
import { generatePublicToken, hashToken } from '../lib/public-token.ts';

// Banco fake em memória: duas OS do MESMO cliente, com itens e pagamentos.
// O link de uma OS nunca pode enxergar/alterar a outra.
const ORDER_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const ORDER_B = 'bbbbbbbb-2222-4222-8222-222222222222';
const ITEM_A = 'aaaaaaaa-3333-4333-8333-333333333333';
const ITEM_B = 'bbbbbbbb-4444-4444-8444-444444444444';

const settings = {
  workshop_name: 'Guinho Moto Peças',
  address: 'R. Djalma Rodrigues dos Santos, Francisco Morato - SP, CEP 07957-080',
  hours_text: 'Seg–sáb 09:00–19:00 · Dom 09:00–12:00',
  maps_url: 'https://maps.app.goo.gl/exemplo',
  whatsapp: '5511999999999',
  pix_key: 'oficina@exemplo.com',
  pix_receiver_name: 'Guinho Moto Peças',
};

function makeDb() {
  const tokenA = generatePublicToken();
  const tokenB = generatePublicToken();
  const orders = [
    {
      id: ORDER_A, customer_name: 'Carlos Silva', plate: 'ABC1D23',
      model: null, vehicle_unspecified: true, complaint: 'Revisão',
      status: 'aguardando_aprovacao', due_date: '2026-12-24',
      created_at: '2026-12-23T12:00:00Z', status_changed_at: '2026-12-23T12:00:00Z',
      delivered_at: null, public_token_hash: hashToken(tokenA),
      token_revoked_at: null, is_example: false,
    },
    {
      id: ORDER_B, customer_name: 'Carlos Silva', plate: 'XYZ9K87',
      model: 'Honda Biz 125', vehicle_unspecified: false, complaint: 'Freio',
      status: 'em_servico', due_date: null,
      created_at: '2026-12-22T12:00:00Z', status_changed_at: '2026-12-22T12:00:00Z',
      delivered_at: null, public_token_hash: hashToken(tokenB),
      token_revoked_at: null, is_example: false,
    },
  ];
  const items = [
    {
      id: ITEM_A, order_id: ORDER_A, kind: 'servico', description: 'Revisão completa',
      origin: 'oficina', quantity: 1, unit_price_cents: 15000,
      approval: 'pendente', decided_at: null, decided_by: null,
    },
    {
      id: ITEM_B, order_id: ORDER_B, kind: 'peca', description: 'Pastilha de freio',
      origin: 'oficina', quantity: 1, unit_price_cents: 5500,
      approval: 'pendente', decided_at: null, decided_by: null,
    },
  ];
  const payments = [{ order_id: ORDER_B, amount_cents: 5500 }];
  const calls = [];

  async function query(sql, params = []) {
    calls.push({ sql, params });
    const norm = sql.replace(/\s+/g, ' ').trim().toLowerCase();
    if (norm.startsWith('update order_items')) {
      const [itemId, orderId, decision] = params;
      const item = items.find(
        (i) => i.id === itemId && i.order_id === orderId
          && (i.approval === 'pendente' || i.decided_by === 'cliente'),
      );
      if (!item) return [];
      item.approval = decision;
      item.decided_by = 'cliente';
      item.decided_at = new Date().toISOString();
      return [{ id: item.id }];
    }
    if (norm.startsWith('update service_orders')) {
      const order = orders.find((o) => o.id === params[0]);
      const hasPending = items.some((i) => i.order_id === params[0] && i.approval === 'pendente');
      const hasApproved = items.some((i) => i.order_id === params[0] && i.approval === 'aprovado');
      if (order && ['aguardando_aprovacao', 'diagnosticando', 'em_servico'].includes(order.status) && !hasPending) {
        order.status = hasApproved ? 'em_servico' : 'diagnosticando';
        return [{ id: order.id }];
      }
      return [];
    }
    if (norm.includes('from service_orders') && norm.includes('public_token_hash')) {
      const found = orders.find(
        (o) => o.public_token_hash === params[0] && !o.token_revoked_at && !o.is_example,
      );
      return found ? [{ ...found }] : [];
    }
    if (norm.includes('from order_items')) {
      return items.filter((i) => i.order_id === params[0]).map((i) => ({ ...i }));
    }
    if (norm.includes('from payments')) {
      const paid = payments
        .filter((pay) => pay.order_id === params[0])
        .reduce((sum, pay) => sum + pay.amount_cents, 0);
      return [{ paid }];
    }
    throw new Error(`query inesperada no fake: ${norm}`);
  }

  return { query, tokenA, tokenB, orders, items, calls };
}

test('link da OS abre só o processo daquela moto', async () => {
  const db = makeDb();
  const res = await handlePublicOrder({
    query: db.query, settings, data: { token: db.tokenA },
  });
  assert.equal(res.ok, true);
  assert.equal(res.body.order.plate, 'ABC1D23');
  assert.equal(res.body.order.vehicle_label, 'Modelo a confirmar');
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].id, ITEM_A);
  assert.match(res.body.order.next_step, /aprovar ou recusar 1 item/);
  // Nada de fidelidade/telefone/outra OS na resposta.
  const serialized = JSON.stringify(res.body);
  assert.doesNotMatch(serialized, /loyalty|carimbo|XYZ9K87|Biz/i);
  assert.equal(res.body.customer, undefined);
});

test('trocar order_id ou usar código genérico não vaza nada', async () => {
  const db = makeDb();
  const swapped = await handlePublicOrder({
    query: db.query, settings, data: { token: db.tokenA, order_id: ORDER_B },
  });
  assert.equal(swapped.ok, false);
  assert.equal(swapped.status, 404);
  assert.equal(swapped.body.error, GENERIC_PUBLIC_ERROR);

  const byCode = await handlePublicOrder({
    query: db.query, settings, data: { code: 'ABCDE-23456' },
  });
  assert.equal(byCode.ok, false);
  assert.equal(byCode.body.error, GENERIC_PUBLIC_ERROR);

  const invalid = await handlePublicOrder({
    query: db.query, settings, data: { token: generatePublicToken() },
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.body.error, GENERIC_PUBLIC_ERROR);
});

test('aprovar item de outra OS é negado e não altera nada', async () => {
  const db = makeDb();
  const res = await handlePublicOrder({
    query: db.query,
    settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_B, decision: 'aprovado' },
  });
  assert.equal(res.ok, false);
  assert.equal(db.items.find((i) => i.id === ITEM_B).approval, 'pendente');
  // A mutação sempre filtra pelo order_id da OS do token.
  const update = db.calls.find((c) => c.sql.toLowerCase().includes('update order_items'));
  assert.match(update.sql, /order_id = \$2/);
  assert.equal(update.params[1], ORDER_A);
});

test('aprovar item da própria OS funciona e Pix é só dela', async () => {
  const db = makeDb();
  const res = await handlePublicOrder({
    query: db.query,
    settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_A, decision: 'aprovado' },
  });
  assert.equal(res.ok, true);
  assert.equal(res.body.order.status, 'em_servico');
  assert.equal(res.body.totals.approved_cents, 15000);
  assert.equal(res.body.totals.paid_cents, 0); // pagamento da OS B não entra
  assert.equal(res.body.totals.balance_cents, 15000);
  assert.equal(res.body.workshop.pix_key, 'oficina@exemplo.com');

  // Sem saldo, Pix nem aparece.
  const db2 = makeDb();
  db2.items[0].approval = 'recusado';
  const noBalance = await handlePublicOrder({
    query: db2.query, settings, data: { token: db2.tokenA },
  });
  assert.equal(noBalance.body.totals.balance_cents, 0);
  assert.equal(noBalance.body.workshop.pix_key, null);
});

test('token revogado para de abrir com erro genérico', async () => {
  const db = makeDb();
  db.orders[0].token_revoked_at = new Date().toISOString();
  const res = await handlePublicOrder({
    query: db.query, settings, data: { token: db.tokenA },
  });
  assert.equal(res.ok, false);
  assert.equal(res.body.error, GENERIC_PUBLIC_ERROR);
});


test('recusar tudo volta para diagnóstico, não para em serviço', async () => {
  const db = makeDb();
  const res = await handlePublicOrder({
    query: db.query, settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_A, decision: 'recusado' },
  });
  assert.equal(res.ok, true);
  assert.equal(res.body.order.status, 'diagnosticando');
  assert.equal(res.body.totals.balance_cents, 0);
  assert.equal(res.body.workshop.pix_key, null);
});

test('cliente não decide item com moto pronta', async () => {
  const db = makeDb();
  db.orders[0].status = 'pronta';
  const res = await handlePublicOrder({
    query: db.query, settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_A, decision: 'aprovado' },
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 409);
  assert.equal(db.items.find((i) => i.id === ITEM_A).approval, 'pendente');
});

test('prazo Date e Maps vazio não quebram a tela do cliente', async () => {
  const db = makeDb();
  db.orders[0].due_date = new Date('2026-12-24T00:00:00Z');
  const res = await handlePublicOrder({
    query: db.query,
    settings: { ...settings, maps_url: '' },
    data: { token: db.tokenA },
  });
  assert.equal(res.ok, true);
  assert.equal(res.body.order.due_date, '2026-12-24');
  assert.equal(res.body.workshop.maps_url, null);
});

test('cliente muda a própria decisão sem sair da OS do link', async () => {
  const db = makeDb();
  db.orders[0].due_at = '2026-12-26T21:00:00.000Z';
  const approved = await handlePublicOrder({
    query: db.query, settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_A, decision: 'aprovado' },
  });
  assert.equal(approved.body.order.status, 'em_servico');
  assert.equal(approved.body.order.due_at, '2026-12-26T21:00:00.000Z');
  assert.equal(approved.body.items[0].decided_by, 'cliente');

  const changed = await handlePublicOrder({
    query: db.query, settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_A, decision: 'recusado' },
  });
  assert.equal(changed.ok, true);
  assert.equal(changed.body.items[0].approval, 'recusado');
  assert.equal(changed.body.order.status, 'diagnosticando');
  assert.equal(changed.body.totals.balance_cents, 0);

  // Decisão registrada pela oficina não muda pelo link do cliente.
  db.items[0].decided_by = 'oficina';
  const blocked = await handlePublicOrder({
    query: db.query, settings,
    data: { token: db.tokenA, action: 'decide', item_id: ITEM_A, decision: 'aprovado' },
  });
  assert.equal(blocked.ok, false);
  assert.equal(db.items[0].approval, 'recusado');
});
