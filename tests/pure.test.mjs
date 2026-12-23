import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATUSES, nextStatus, prevStatus, isStatus,
  formatBRL, parseMoneyToCents, centsToInput,
  normalizeWhatsapp, whatsappLink,
  buildOrderLink, isValidPublicToken,
  nextStepForClient, normalizeVehicle, orderMatchesSearch, orderPriority,
  vehicleDraftReducer, vehicleLabel,
  orderTotals, isOverdue, todayInSaoPaulo,
  loyaltyKey, loyaltyProgress,
  computeAlerts, spokenSummary, buildClientMessage,
  COMMON_MODELS, csvCell, formatDate, isValidDateOnly, mergeRecentLabels,
  normalizeSearch, searchOptions,
} from '../lib/pure.ts';

test('status: fluxo completo e limites', () => {
  assert.equal(STATUSES.length, 7);
  assert.equal(nextStatus('chegou'), 'diagnosticando');
  assert.equal(nextStatus('pronta'), 'entregue_paga');
  assert.equal(nextStatus('entregue_paga'), null);
  assert.equal(prevStatus('chegou'), null);
  assert.equal(prevStatus('entregue_paga'), 'pronta');
  assert.ok(isStatus('em_servico'));
  assert.ok(!isStatus('pronto'));
  assert.ok(!isStatus(42));
});

test('dinheiro: parse e formato em centavos', () => {
  assert.equal(parseMoneyToCents('120'), 12000);
  assert.equal(parseMoneyToCents('120,50'), 12050);
  assert.equal(parseMoneyToCents('1.234,56'), 123456);
  assert.equal(parseMoneyToCents('R$ 80'), 8000);
  assert.equal(parseMoneyToCents('0,99'), 99);
  assert.equal(parseMoneyToCents('120.50'), 12050);
  assert.equal(parseMoneyToCents('1.234'), 123400);
  assert.equal(parseMoneyToCents('1.2.3'), null);
  assert.equal(parseMoneyToCents('12,345'), null);
  assert.equal(parseMoneyToCents('abc'), null);
  assert.equal(parseMoneyToCents(''), null);
  assert.equal(parseMoneyToCents('-10'), null);
  assert.match(formatBRL(123456), /1\.234,56/);
  assert.equal(centsToInput(12050), '120,50');
});

test('whatsapp: normalização e link', () => {
  assert.equal(normalizeWhatsapp('(11) 99999-9999'), '5511999999999');
  assert.equal(normalizeWhatsapp('+55 11 3333-4444'), '551133334444');
  assert.equal(normalizeWhatsapp('(10) 99999-9999'), null);
  assert.equal(normalizeWhatsapp('(11) 89999-9999'), null);
  assert.equal(normalizeWhatsapp('+1 415 555 2671'), null);
  assert.equal(normalizeWhatsapp('123'), null);
  assert.equal(normalizeWhatsapp(''), null);
  assert.match(whatsappLink('5511999999999', 'olá mundo'), /^https:\/\/wa\.me\/5511999999999\?text=/);
});

test('totais da OS: aprovado, pendente, saldo', () => {
  const items = [
    { quantity: 1, unit_price_cents: 15000, approval: 'aprovado' },
    { quantity: 2, unit_price_cents: 5000, approval: 'aprovado' },
    { quantity: 1, unit_price_cents: 8000, approval: 'pendente' },
    { quantity: 1, unit_price_cents: 9999, approval: 'recusado' },
  ];
  const totals = orderTotals(items, 10000);
  assert.equal(totals.approvedCents, 25000);
  assert.equal(totals.pendingCents, 8000);
  assert.equal(totals.balanceCents, 15000);
  assert.equal(totals.pendingCount, 1);
  assert.equal(orderTotals(items, 999999).balanceCents, 0);
});

test('atraso e fuso', () => {
  assert.ok(isOverdue({ status: 'em_servico', due_date: '2026-12-20' }, '2026-12-22'));
  assert.ok(!isOverdue({ status: 'entregue_paga', due_date: '2026-12-20' }, '2026-12-22'));
  assert.ok(!isOverdue({ status: 'pronta', due_date: null }, '2026-12-22'));
  assert.match(todayInSaoPaulo(new Date('2026-12-22T15:00:00Z')), /^2026-12-22$/);
});

test('fidelidade: chave e progresso', () => {
  assert.equal(loyaltyKey('5511999999999', 'Carlos'), 'tel:5511999999999');
  assert.equal(loyaltyKey(null, 'José  Silva'), 'nome:jose silva');
  assert.deepEqual(
    (({ inCard, remaining, readyToRedeem }) => ({ inCard, remaining, readyToRedeem }))(loyaltyProgress(7, 10)),
    { inCard: 7, remaining: 3, readyToRedeem: false },
  );
  assert.equal(loyaltyProgress(10, 10).readyToRedeem, true);
  assert.equal(loyaltyProgress(10, 10).inCard, 10);
  assert.equal(loyaltyProgress(12, 10).inCard, 2);
});

test('avisos: agrupamento acionável', () => {
  const now = new Date('2026-12-22T15:00:00Z').getTime();
  const orders = [
    {
      id: '1', customer_name: 'Carlos', model: 'CG 160', status: 'aguardando_aprovacao',
      due_date: '2026-12-20', status_changed_at: '2026-12-20T12:00:00Z',
      pending_items: 2, balance_cents: 0,
    },
    {
      id: '2', customer_name: 'Maria', model: 'Biz', status: 'pronta',
      due_date: null, status_changed_at: '2026-12-22T12:00:00Z',
      pending_items: 0, balance_cents: 11500,
    },
    {
      id: '3', customer_name: 'João', model: null, status: 'entregue_paga',
      due_date: '2026-12-01', status_changed_at: '2026-12-21T12:00:00Z',
      pending_items: 0, balance_cents: 0,
    },
  ];
  const stock = [{ id: 's1', name: 'Pastilha', quantity: 0, min_quantity: 2 }];
  const alerts = computeAlerts(orders, stock, now, '2026-12-22');
  const groups = alerts.map((a) => a.group);
  // Uma OS gera um aviso principal, sem duplicar a mesma moto em vários grupos.
  assert.deepEqual(groups, ['atrasadas', 'prontas', 'estoque']);
  assert.match(alerts[0].detail, /2 aguardando aprovação/);
  assert.ok(!alerts.some((a) => a.orderId === '3'));
  assert.match(spokenSummary(alerts, 2), /2 motos/);
  assert.match(spokenSummary([], 0), /tranquila/);
});

test('mensagem do cliente: link só desta moto, sem código genérico', () => {
  const link = buildOrderLink('https://exemplo.vercel.app', 'a'.repeat(43));
  const msg = buildClientMessage({
    workshopName: 'Guinho Moto Peças',
    customerName: 'Carlos Silva',
    model: 'Honda CG 160',
    status: 'pronta',
    link,
  });
  assert.match(msg, /Carlos/);
  assert.ok(msg.includes(link));
  assert.match(msg, /Pronta/);
  assert.match(msg, /só o processo desta moto/);
  assert.doesNotMatch(msg, /cartão fidelidade|código/i);
  assert.ok(isValidPublicToken('a'.repeat(43)));
  assert.ok(!isValidPublicToken('token-invalido'));
});

test('próximo passo do cliente é uma frase simples por situação', () => {
  assert.match(nextStepForClient({ status: 'aguardando_aprovacao', pendingItems: 2, balanceCents: 0 }), /2 itens/);
  assert.match(nextStepForClient({ status: 'pronta', pendingItems: 0, balanceCents: 5000 }), /pronta pra retirar/);
  assert.match(nextStepForClient({ status: 'aguardando_peca', pendingItems: 0, balanceCents: 0 }), /peça/);
  assert.match(nextStepForClient({ status: 'entregue_paga', pendingItems: 0, balanceCents: 0 }), /concluído/);
});

test('veículo não especificado nunca desmarca sozinho', () => {
  let draft = { model: '', vehicleUnspecified: false };
  draft = vehicleDraftReducer(draft, { type: 'toggleUnspecified' });
  assert.deepEqual(draft, { model: '', vehicleUnspecified: true });
  // Digitar em outros campos / teclado abrir e fechar / rolar: nada muda.
  for (let i = 0; i < 20; i += 1) {
    draft = vehicleDraftReducer(draft, { type: 'otherFieldChanged' });
  }
  assert.equal(draft.vehicleUnspecified, true);
  // Salvar: modelo null + flag preservada.
  assert.deepEqual(
    normalizeVehicle({ model: 'Honda CG 160', vehicle_unspecified: true }),
    { model: null, vehicle_unspecified: true },
  );
  assert.equal(vehicleLabel({ model: null, vehicle_unspecified: true }), 'Modelo a confirmar');
  // Só desmarca tocando de novo ou digitando um modelo.
  draft = vehicleDraftReducer(draft, { type: 'setModel', model: 'Biz 125' });
  assert.deepEqual(draft, { model: 'Biz 125', vehicleUnspecified: false });
  assert.deepEqual(
    normalizeVehicle({ model: ' Biz 125 ', vehicle_unspecified: false }),
    { model: 'Biz 125', vehicle_unspecified: false },
  );
});

test('busca tolerante e fila priorizada do Guinho', () => {
  const order = {
    customer_name: 'José Silva', model: 'Honda CG 160', plate: 'ABC1D23', whatsapp: '5511999999999',
  };
  assert.ok(orderMatchesSearch(order, 'jose'));
  assert.ok(orderMatchesSearch(order, 'cg160'));
  assert.ok(orderMatchesSearch(order, 'abc-1d23'));
  assert.ok(!orderMatchesSearch(order, 'maria'));
  const today = '2026-12-23';
  assert.ok(
    orderPriority({ status: 'em_servico', due_date: '2026-12-20' }, today)
      < orderPriority({ status: 'pronta', due_date: null }, today),
  );
  assert.ok(
    orderPriority({ status: 'pronta', due_date: null }, today)
      < orderPriority({ status: 'aguardando_peca', due_date: null }, today),
  );
  assert.equal(orderPriority({ status: 'entregue_paga', due_date: '2026-12-20' }, today), 90);
});


test('busca de seleção: acento, caixa, espaço, ranking e recentes', () => {
  const options = [
    { id: '1', label: 'Honda CG 160', weight: 10 },
    { id: '2', label: 'Honda CG 125', weight: 80 },
    { id: '3', label: 'Óleo 10W30', weight: 5 },
    { id: '4', label: 'Pastilha de freio', weight: 5 },
  ];
  assert.equal(normalizeSearch('  ÓLEO   10W30 '), 'oleo 10w30');
  assert.equal(searchOptions(options, 'cg160')[0].label, 'Honda CG 160');
  assert.equal(searchOptions(options, 'oleo')[0].label, 'Óleo 10W30');
  assert.equal(searchOptions(options, 'FREIO')[0].label, 'Pastilha de freio');
  // Vazio: frequente/recente primeiro.
  assert.equal(searchOptions(options, '')[0].label, 'Honda CG 125');
  // Duplicado com/sem acento não aparece duas vezes.
  const deduped = searchOptions([
    { id: 'a', label: 'Óleo' }, { id: 'b', label: 'Oleo', weight: 50 },
  ], 'oleo');
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'b');
  assert.deepEqual(
    mergeRecentLabels(['Biz 125', 'CG 160'], 'biz 125'),
    ['biz 125', 'CG 160'],
  );
  assert.ok(COMMON_MODELS.includes('Honda CG 160'));
});

test('datas reais, CSV seguro e estoque mínimo', () => {
  assert.ok(isValidDateOnly('2026-02-28'));
  assert.ok(!isValidDateOnly('2026-02-31'));
  assert.ok(!isValidDateOnly('31/12/2026'));
  assert.equal(formatDate('2026-02-31'), '—');
  assert.equal(csvCell('=2+2'), "'=2+2");
  assert.equal(csvCell('@formula'), "'@formula");
  assert.equal(csvCell('Carlos; Silva'), '"Carlos; Silva"');
  const alerts = computeAlerts([], [
    { id: 'ok', name: 'Vela', quantity: 3, min_quantity: 2 },
    { id: 'low', name: 'Óleo', quantity: 2, min_quantity: 2 },
    { id: 'zero', name: 'Pastilha', quantity: 0, min_quantity: 2 },
  ]);
  assert.deepEqual(alerts.map((a) => a.id), ['estoque-low', 'estoque-zero']);
});
