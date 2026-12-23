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
  normalizeSearch, searchOptions, selectionOptionsForReopen, resolveSelectionBlur,
  normalizeItemSelection, clientCanChangeDecision, dueShortcutIso, formatDueLabel,
  fromDateTimeLocalValue, toDateTimeLocalValue,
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

test('seleção preenchida reabre com alternativas, sem ficar presa na atual', () => {
  const options = [
    { id: 'fila', label: 'Fila de hoje', weight: 90 },
    { id: 'atrasadas', label: 'Atrasadas', weight: 80 },
    { id: 'todas', label: 'Todas as OS', weight: 40 },
    { id: 'pronta', label: 'Pronta', weight: 10 },
  ];
  // Busca vazia ao reabrir: mostra as outras, não só a marcada.
  const reopened = selectionOptionsForReopen(options, '', 'Fila de hoje', 7);
  assert.ok(reopened.length > 1);
  assert.ok(reopened.some((o) => o.label === 'Todas as OS'));
  // Atual fora das frequentes continua visível para saber onde está.
  const many = Array.from({ length: 10 }, (_, i) => ({
    id: String(i), label: `Opção ${i}`, weight: 100 - i,
  }));
  const withCurrent = selectionOptionsForReopen(many, '', 'Opção 9', 3);
  assert.equal(withCurrent[0].label, 'Opção 9');
  assert.equal(withCurrent.length, 3);
  // Mesmo rótulo, escolhas diferentes: dedupeKey mantém as duas.
  const sameName = searchOptions([
    { id: 'catalog:1', dedupeKey: 'catalog:1', label: 'Pastilha', detail: 'Catálogo' },
    { id: 'stock:1', dedupeKey: 'stock:1', label: 'Pastilha', detail: 'Estoque' },
  ], 'pastilha');
  assert.equal(sameName.length, 2);
});

test('sair da seleção sem escolher não apaga nem deixa valor inválido', () => {
  const options = [
    { id: 'pix', label: 'Pix' },
    { id: 'dinheiro', label: 'Dinheiro' },
    { id: 'outro', label: 'Outro' },
  ];
  assert.deepEqual(
    resolveSelectionBlur({ query: '', currentValue: 'Pix', options, allowFreeText: false }),
    { action: 'keep' },
  );
  assert.equal(
    resolveSelectionBlur({ query: 'dinheiro', currentValue: 'Pix', options, allowFreeText: false }).action,
    'choose-option',
  );
  assert.deepEqual(
    resolveSelectionBlur({ query: 'din', currentValue: 'Pix', options, allowFreeText: false }),
    { action: 'revert' },
  );
  assert.deepEqual(
    resolveSelectionBlur({ query: 'Modelo novo', currentValue: '', options, allowFreeText: true }),
    { action: 'use-free-text', value: 'Modelo novo' },
  );
  assert.deepEqual(
    resolveSelectionBlur({ query: 'xyz-sem-resultado', currentValue: 'Pix', options, allowFreeText: false }),
    { action: 'revert' },
  );
});

test('tipo e origem do item se ajustam em vez de travar', () => {
  assert.deepEqual(normalizeItemSelection('servico', 'cliente_online'),
    { kind: 'peca', origin: 'cliente_online' });
  assert.deepEqual(normalizeItemSelection('servico', 'cliente_loja'),
    { kind: 'peca', origin: 'cliente_loja' });
  assert.deepEqual(normalizeItemSelection('servico', 'oficina'),
    { kind: 'servico', origin: 'oficina' });
  assert.deepEqual(normalizeItemSelection('peca', 'oficina'),
    { kind: 'peca', origin: 'oficina' });
});

test('cliente corrige a própria decisão; decisão da oficina não muda no link', () => {
  assert.ok(clientCanChangeDecision({ status: 'em_servico', approval: 'aprovado', decidedBy: 'cliente' }));
  assert.ok(clientCanChangeDecision({ status: 'diagnosticando', approval: 'recusado', decidedBy: 'cliente' }));
  assert.ok(!clientCanChangeDecision({ status: 'em_servico', approval: 'aprovado', decidedBy: 'oficina' }));
  assert.ok(!clientCanChangeDecision({ status: 'pronta', approval: 'aprovado', decidedBy: 'cliente' }));
  assert.ok(clientCanChangeDecision({ status: 'aguardando_aprovacao', approval: 'pendente', decidedBy: null }));
});

test('prazo real com data e hora em America/Sao_Paulo', () => {
  const iso = fromDateTimeLocalValue('2026-12-26T18:00');
  assert.equal(iso, '2026-12-26T21:00:00.000Z');
  assert.equal(toDateTimeLocalValue(iso), '2026-12-26T18:00');
  assert.equal(formatDueLabel(iso), 'sáb, 26/12 às 18:00');
  assert.equal(fromDateTimeLocalValue('2026-02-31T18:00'), null);
  assert.equal(fromDateTimeLocalValue('26/12/2026 18:00'), null);
  const now = new Date('2026-12-23T15:00:00-03:00');
  assert.equal(formatDueLabel(dueShortcutIso(0, now)), 'qua, 23/12 às 18:00');
  assert.equal(formatDueLabel(dueShortcutIso(1, now)), 'qui, 24/12 às 18:00');
  assert.equal(formatDueLabel(dueShortcutIso(7, now)), 'qua, 30/12 às 18:00');
  // Hoje depois das 18:00: atalho vai para daqui a 2h, não nasce vencido.
  const late = new Date('2026-12-23T19:30:00-03:00');
  assert.ok(new Date(dueShortcutIso(0, late)).getTime() > late.getTime());
  // Atraso pelo horário exato, não só pelo dia.
  assert.ok(isOverdue(
    { status: 'em_servico', due_date: '2026-12-23', due_at: '2026-12-23T17:00:00-03:00' },
    '2026-12-23', new Date('2026-12-23T18:00:00-03:00').getTime(),
  ));
  assert.ok(!isOverdue(
    { status: 'em_servico', due_date: '2026-12-23', due_at: '2026-12-23T19:00:00-03:00' },
    '2026-12-23', new Date('2026-12-23T18:00:00-03:00').getTime(),
  ));
  assert.equal(formatDueLabel(null, null), 'Sem prazo definido');
});
