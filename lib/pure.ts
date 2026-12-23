// Lógica pura do Guinho System (sem banco, sem rede) — testada em tests/pure.test.mjs.

export const STATUSES = [
  'chegou',
  'diagnosticando',
  'aguardando_aprovacao',
  'aguardando_peca',
  'em_servico',
  'pronta',
  'entregue_paga',
] as const;
export type OrderStatus = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  chegou: 'Chegou',
  diagnosticando: 'Diagnosticando',
  aguardando_aprovacao: 'Aguardando aprovação',
  aguardando_peca: 'Aguardando peça',
  em_servico: 'Em serviço',
  pronta: 'Pronta',
  entregue_paga: 'Entregue/Paga',
};

export function isStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

export function nextStatus(status: OrderStatus): OrderStatus | null {
  const i = STATUSES.indexOf(status);
  return i >= 0 && i < STATUSES.length - 1 ? STATUSES[i + 1] : null;
}

export function prevStatus(status: OrderStatus): OrderStatus | null {
  const i = STATUSES.indexOf(status);
  return i > 0 ? STATUSES[i - 1] : null;
}

export const OPEN_STATUSES: OrderStatus[] = STATUSES.filter((s) => s !== 'entregue_paga');

// ------------------------------------------------------------------ dinheiro (centavos)
export function formatBRL(cents: number): string {
  const value = Math.round(cents) / 100;
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Aceita "120", "120,50", "1.234,56", "R$ 80". Retorna centavos ou null. */
export function parseMoneyToCents(input: string): number | null {
  const raw = String(input ?? '').trim().replace(/R\$\s*/i, '');
  if (!raw) return null;
  // Formatos aceitos: 120 · 120,50 · 1.234,56 · 120.50 · 1.234
  if (!/^(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)$/.test(raw)) return null;
  let normalized: string;
  if (raw.includes(',')) {
    normalized = raw.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+\.\d{1,2}$/.test(raw)) {
    normalized = raw;
  } else {
    normalized = raw.replace(/\./g, '');
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export function centsToInput(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2).replace('.', ',');
}

// ------------------------------------------------------------------ telefone / WhatsApp
export function onlyDigits(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '');
}

/** Normaliza para dígitos com DDI 55 quando parece número brasileiro. */
export function normalizeWhatsapp(value: string | null | undefined): string | null {
  let digits = onlyDigits(value);
  if (!digits) return null;
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  if (!digits.startsWith('55') || (digits.length !== 12 && digits.length !== 13)) return null;
  const ddd = Number(digits.slice(2, 4));
  const subscriber = digits.slice(4);
  if (ddd < 11 || ddd > 99 || ddd % 10 === 0) return null;
  if (subscriber.length === 9 && !subscriber.startsWith('9')) return null;
  if (subscriber.length === 8 && !/^[2-5]/.test(subscriber)) return null;
  return digits;
}

export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  // Planilha não pode interpretar texto do cliente como fórmula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function whatsappLink(phoneDigits: string, message: string): string {
  return `https://wa.me/${onlyDigits(phoneDigits)}?text=${encodeURIComponent(message)}`;
}

// ------------------------------------------------------------------ totais da OS
export type ItemLike = {
  quantity: number;
  unit_price_cents: number;
  approval: 'pendente' | 'aprovado' | 'recusado';
};

export function orderTotals(items: ItemLike[], paidCents: number) {
  const approved = items
    .filter((i) => i.approval === 'aprovado')
    .reduce((sum, i) => sum + i.quantity * i.unit_price_cents, 0);
  const pending = items
    .filter((i) => i.approval === 'pendente')
    .reduce((sum, i) => sum + i.quantity * i.unit_price_cents, 0);
  return {
    approvedCents: approved,
    pendingCents: pending,
    paidCents,
    balanceCents: Math.max(0, approved - paidCents),
    pendingCount: items.filter((i) => i.approval === 'pendente').length,
  };
}

// ------------------------------------------------------------------ datas (America/Sao_Paulo)
export const TIME_ZONE = 'America/Sao_Paulo';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate || !isValidDateOnly(isoDate.slice(0, 10))) return '—';
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00-03:00`);
  return d.toLocaleDateString('pt-BR', { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Hoje (yyyy-mm-dd) no fuso da oficina. */
export function todayInSaoPaulo(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
}

function saoPauloParts(date: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

/** ISO -> valor do input datetime-local, sempre no horário da oficina. */
export function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const p = saoPauloParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Valor do datetime-local interpretado em America/Sao_Paulo -> ISO UTC. */
export function fromDateTimeLocalValue(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || '');
  if (!match) return null;
  const [, y, mo, d, h, mi] = match;
  if (!isValidDateOnly(`${y}-${mo}-${d}`) || Number(h) > 23 || Number(mi) > 59) return null;
  // Brasil sem horário de verão desde 2019; ainda assim calcula o offset
  // real do fuso em vez de chumbar -03:00.
  let utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  for (let i = 0; i < 2; i += 1) {
    const p = saoPauloParts(new Date(utc));
    const asUtc = Date.UTC(
      Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute),
    );
    utc += Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)) - asUtc;
  }
  return new Date(utc).toISOString();
}

/** Atalho de prazo: daqui a N dias às 18:00 da oficina (hoje: +2h se já passou). */
export function dueShortcutIso(days: number, now = new Date()): string {
  const today = todayInSaoPaulo(now);
  const base = new Date(`${today}T12:00:00-03:00`);
  base.setDate(base.getDate() + days);
  const dateOnly = base.toISOString().slice(0, 10);
  const iso = fromDateTimeLocalValue(`${dateOnly}T18:00`) || now.toISOString();
  if (days === 0 && new Date(iso).getTime() <= now.getTime()) {
    const soon = new Date(now.getTime() + 2 * 3_600_000);
    soon.setMinutes(0, 0, 0);
    return soon.toISOString();
  }
  return iso;
}

/** "sex, 26/12 às 18:00" no horário da oficina; cai para a data antiga se preciso. */
export function formatDueLabel(
  dueAt: string | null | undefined,
  dueDate?: string | null,
): string {
  if (dueAt) {
    const date = new Date(dueAt);
    if (!Number.isNaN(date.getTime())) {
      const weekday = date.toLocaleDateString('pt-BR', { timeZone: TIME_ZONE, weekday: 'short' })
        .replace('.', '');
      const dayMonth = date.toLocaleDateString('pt-BR', {
        timeZone: TIME_ZONE, day: '2-digit', month: '2-digit',
      });
      const time = date.toLocaleTimeString('pt-BR', {
        timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      });
      return `${weekday}, ${dayMonth} às ${time}`;
    }
  }
  return dueDate ? formatDate(dueDate) : 'Sem prazo definido';
}

export function dueDateOnlyInSaoPaulo(
  dueAt: string | null | undefined,
  dueDate?: string | null,
): string | null {
  if (dueAt) {
    const date = new Date(dueAt);
    if (!Number.isNaN(date.getTime())) return todayInSaoPaulo(date);
  }
  return dueDate || null;
}

export function isOverdue(
  order: { status: OrderStatus; due_date: string | null; due_at?: string | null },
  today = todayInSaoPaulo(),
  now = Date.now(),
): boolean {
  if (order.status === 'entregue_paga') return false;
  if (order.due_at) {
    const due = new Date(order.due_at).getTime();
    if (!Number.isNaN(due)) return due < now;
  }
  return Boolean(order.due_date) && order.due_date! < today;
}

export function hoursSince(iso: string, now = Date.now()): number {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : (now - t) / 3_600_000;
}

// ------------------------------------------------------------------ fidelidade
export function loyaltyKey(whatsapp: string | null | undefined, name: string): string {
  const digits = onlyDigits(whatsapp);
  if (digits.length >= 10) return `tel:${digits}`;
  const normalized = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  return `nome:${normalized}`;
}

export function loyaltyProgress(stamps: number, goal: number) {
  const safeGoal = Math.max(2, goal || 10);
  const inCard = stamps % safeGoal;
  const readyToRedeem = stamps >= safeGoal;
  return {
    goal: safeGoal,
    stamps,
    inCard: readyToRedeem && inCard === 0 ? safeGoal : inCard,
    remaining: readyToRedeem ? 0 : safeGoal - inCard,
    readyToRedeem,
  };
}

// ------------------------------------------------------------------ avisos
export type AlertOrder = {
  id: string;
  customer_name: string;
  model: string | null;
  status: OrderStatus;
  due_date: string | null;
  due_at?: string | null;
  status_changed_at: string;
  pending_items: number;
  balance_cents: number;
};
export type AlertStock = { id: string; name: string; quantity: number; min_quantity: number };

export type WorkshopAlert = {
  id: string;
  group: 'atrasadas' | 'aprovacao' | 'peca' | 'prontas' | 'estoque' | 'receber';
  title: string;
  detail: string;
  orderId?: string;
  view: 'motos' | 'estoque' | 'caixa';
};

export function computeAlerts(
  orders: AlertOrder[],
  stock: AlertStock[],
  now = Date.now(),
  today = todayInSaoPaulo(new Date(now)),
): WorkshopAlert[] {
  const alerts: WorkshopAlert[] = [];
  for (const o of orders) {
    if (o.status === 'entregue_paga' && o.balance_cents <= 0) continue;
    const label = o.model ? `${o.customer_name} · ${o.model}` : o.customer_name;
    const waitingHours = Math.max(0, Math.floor(hoursSince(o.status_changed_at, now)));
    // Um aviso principal por moto: o mais urgente. Nada de repetir a mesma
    // OS em atrasada + aprovação + pronta + a receber ao mesmo tempo.
    if (isOverdue(o, today, now)) {
      alerts.push({
        id: `atrasada-${o.id}`, group: 'atrasadas', orderId: o.id, view: 'motos',
        title: `Atrasada: ${label}`,
        detail: `Prazo era ${formatDueLabel(o.due_at, o.due_date)} · está em “${STATUS_LABEL[o.status]}”${o.pending_items > 0 ? ` · ${o.pending_items} aguardando aprovação` : ''}`,
      });
    } else if (o.status === 'aguardando_aprovacao' || o.pending_items > 0) {
      alerts.push({
        id: `aprovacao-${o.id}`, group: 'aprovacao', orderId: o.id, view: 'motos',
        title: `Esperando aprovação: ${label}`,
        detail: o.pending_items > 0
          ? `${o.pending_items} ${o.pending_items === 1 ? 'item aguardando' : 'itens aguardando'} o cliente${waitingHours >= 24 ? ` há ${Math.floor(waitingHours / 24)}d` : ''}`
          : 'Orçamento enviado, sem resposta ainda',
      });
    } else if (o.status === 'aguardando_peca') {
      const days = Math.floor(waitingHours / 24);
      alerts.push({
        id: `peca-${o.id}`, group: 'peca', orderId: o.id, view: 'motos',
        title: `Aguardando peça: ${label}`,
        detail: days >= 1 ? `Parada há ${days} ${days === 1 ? 'dia' : 'dias'}` : 'Peça a caminho',
      });
    } else if (o.status === 'pronta') {
      alerts.push({
        id: `pronta-${o.id}`, group: 'prontas', orderId: o.id, view: 'motos',
        title: `Pronta pra retirar: ${label}`,
        detail: o.balance_cents > 0 ? `Falta receber ${formatBRL(o.balance_cents)}` : 'Tudo pago',
      });
    } else if (o.balance_cents > 0 && o.status === 'entregue_paga') {
      alerts.push({
        id: `receber-${o.id}`, group: 'receber', orderId: o.id, view: 'caixa',
        title: `A receber: ${label}`,
        detail: formatBRL(o.balance_cents),
      });
    }
  }
  for (const s of stock) {
    if (s.quantity <= s.min_quantity) {
      alerts.push({
        id: `estoque-${s.id}`, group: 'estoque', view: 'estoque',
        title: s.quantity === 0 ? `Acabou: ${s.name}` : `Estoque baixo: ${s.name}`,
        detail: `${s.quantity} em estoque · mínimo ${s.min_quantity}`,
      });
    }
  }
  const groupOrder = ['atrasadas', 'aprovacao', 'peca', 'prontas', 'receber', 'estoque'];
  return alerts.sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group));
}

export const ALERT_GROUP_LABEL: Record<WorkshopAlert['group'], string> = {
  atrasadas: 'Atrasadas',
  aprovacao: 'Esperando aprovação do cliente',
  peca: 'Aguardando peça',
  prontas: 'Prontas pra retirar',
  receber: 'A receber',
  estoque: 'Estoque',
};

export function spokenSummary(alerts: WorkshopAlert[], openCount: number): string {
  if (alerts.length === 0) {
    return openCount === 0
      ? 'Oficina tranquila. Nenhuma moto na oficina e nenhum aviso.'
      : `Você tem ${openCount} ${openCount === 1 ? 'moto' : 'motos'} na oficina e nenhum aviso urgente.`;
  }
  const parts = [`Você tem ${openCount} ${openCount === 1 ? 'moto' : 'motos'} na oficina e ${alerts.length} ${alerts.length === 1 ? 'aviso' : 'avisos'}.`];
  for (const a of alerts.slice(0, 8)) parts.push(`${a.title}. ${a.detail}.`);
  if (alerts.length > 8) parts.push(`E mais ${alerts.length - 8} avisos na tela.`);
  return parts.join(' ');
}

// ------------------------------------------------------------------ link da OS / QR
// Token longo aleatório (base64url, gerado no servidor; banco guarda só o hash).
// O token é de UMA OS/veículo: quem abre vê só o processo daquela moto.
export const PUBLIC_TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,64}$/;

export function isValidPublicToken(value: unknown): value is string {
  return typeof value === 'string' && PUBLIC_TOKEN_PATTERN.test(value);
}

/** Link do processo desta OS: é o conteúdo do QR e da mensagem de WhatsApp. */
export function buildOrderLink(appUrl: string, token: string): string {
  return `${String(appUrl || '').replace(/\/$/, '')}/c/${token}`;
}


// ------------------------------------------------------- próximo passo (cliente)
/** Uma frase simples do que acontece agora, na tela do processo do cliente. */
export function nextStepForClient(opts: {
  status: OrderStatus;
  pendingItems: number;
  balanceCents: number;
}): string {
  if (opts.pendingItems > 0 && opts.status !== 'entregue_paga') {
    return opts.pendingItems === 1
      ? 'Falta você aprovar ou recusar 1 item do orçamento abaixo.'
      : `Falta você aprovar ou recusar ${opts.pendingItems} itens do orçamento abaixo.`;
  }
  switch (opts.status) {
    case 'chegou': return 'Sua moto chegou. A oficina vai olhar e montar o orçamento.';
    case 'diagnosticando': return 'A oficina está olhando sua moto para fechar o orçamento.';
    case 'aguardando_aprovacao': return 'Confira o orçamento abaixo e aprove para o serviço começar.';
    case 'aguardando_peca': return 'Estamos esperando a peça chegar para continuar.';
    case 'em_servico': return 'Sua moto está em serviço. Avisamos quando ficar pronta.';
    case 'pronta':
      return opts.balanceCents > 0
        ? 'Sua moto está pronta pra retirar. Falta só acertar o pagamento.'
        : 'Sua moto está pronta pra retirar. É só passar na oficina.';
    case 'entregue_paga': return 'Serviço concluído e moto entregue. Obrigado pela confiança!';
  }
}

// ------------------------------------------------------- veículo não especificado
export type VehicleDraft = { model: string; vehicleUnspecified: boolean };

/**
 * Estado do modelo da moto. "Não sei o modelo ainda" é escolha explícita e
 * estável: digitar em outros campos, abrir/fechar o teclado ou rolar a tela
 * nunca desmarca. Só desmarca se a pessoa tocar de novo ou digitar um modelo.
 */
export function vehicleDraftReducer(
  state: VehicleDraft,
  action:
    | { type: 'toggleUnspecified' }
    | { type: 'setUnspecified'; value: boolean }
    | { type: 'setModel'; model: string }
    | { type: 'otherFieldChanged' },
): VehicleDraft {
  switch (action.type) {
    case 'toggleUnspecified':
      return { model: '', vehicleUnspecified: !state.vehicleUnspecified };
    case 'setUnspecified':
      return { model: action.value ? '' : state.model, vehicleUnspecified: action.value };
    case 'setModel':
      return { model: action.model, vehicleUnspecified: action.model.trim() ? false : state.vehicleUnspecified };
    case 'otherFieldChanged':
      return state;
  }
}

/** Normaliza o que vai para o servidor: não especificado => modelo null. */
export function normalizeVehicle(input: {
  model?: unknown;
  vehicle_unspecified?: unknown;
}): { model: string | null; vehicle_unspecified: boolean } {
  const model = typeof input.model === 'string' ? input.model.trim().slice(0, 80) : '';
  if (input.vehicle_unspecified === true) return { model: null, vehicle_unspecified: true };
  return { model: model || null, vehicle_unspecified: false };
}

export function vehicleLabel(order: { model: string | null; vehicle_unspecified?: boolean }): string {
  if (order.model) return order.model;
  return order.vehicle_unspecified ? 'Modelo a confirmar' : 'Sua moto';
}

// ------------------------------------------------------- busca e prioridade (Guinho)
/** Busca sem acento/caixa e placa sem hífen: "cg160", "abc1d23", "jose". */
export function normalizeSearch(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function orderMatchesSearch(
  order: { customer_name: string; model: string | null; plate: string | null; whatsapp: string | null },
  query: string,
): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  const haystack = normalizeSearch(
    [order.customer_name, order.model || '', order.plate || '', order.whatsapp || ''].join(' '),
  );
  const compactHaystack = haystack.replace(/ /g, '');
  return q.split(' ').every((part) => haystack.includes(part) || compactHaystack.includes(part));
}

/**
 * Ordem da fila do Guinho: atrasada primeiro, depois pronta, esperando
 * aprovação, esperando peça, prazo mais perto e, por fim, as demais.
 */
export function orderPriority(
  order: { status: OrderStatus; due_date: string | null; due_at?: string | null; pending_items?: number },
  today = todayInSaoPaulo(),
): number {
  if (order.status === 'entregue_paga') return 90;
  if (isOverdue(order, today)) return 0;
  if (order.status === 'pronta') return 1;
  if (order.status === 'aguardando_aprovacao' || (order.pending_items || 0) > 0) return 2;
  if (order.status === 'aguardando_peca') return 3;
  if (dueDateOnlyInSaoPaulo(order.due_at, order.due_date) === today) return 4;
  if (order.status === 'em_servico') return 5;
  if (order.status === 'diagnosticando') return 6;
  return 7;
}


// ------------------------------------------------------- busca com sugestões
export type SearchOption = {
  id: string;
  label: string;
  /** Valor guardado quando difere do rótulo mostrado (ex.: cliente — moto). */
  value?: string;
  detail?: string;
  keywords?: string;
  /** Quanto maior, mais aparece quando a busca está vazia (uso/recentes). */
  weight?: number;
  /**
   * Por padrão opções com o mesmo rótulo são deduplicadas. Use uma chave
   * própria quando o mesmo nome representa escolhas diferentes de verdade
   * (ex.: mesmo cliente com outra moto, item do catálogo × item do estoque).
   */
  dedupeKey?: string;
};

function compactSearch(value: string): string {
  return normalizeSearch(value).replace(/ /g, '');
}

function optionScore(option: SearchOption, query: string): number | null {
  const q = normalizeSearch(query);
  const label = normalizeSearch(option.label);
  const haystack = normalizeSearch(`${option.label} ${option.detail || ''} ${option.keywords || ''}`);
  const compactHaystack = compactSearch(haystack);
  const compactQuery = compactSearch(q);
  if (!q) return 1000 + (option.weight || 0);
  const parts = q.split(' ').filter(Boolean);
  if (!parts.every((part) => haystack.includes(part) || compactHaystack.includes(part))) return null;
  let score = option.weight || 0;
  if (label === q) score += 500;
  else if (label.startsWith(q)) score += 350;
  else if (label.split(' ').some((word) => word.startsWith(parts[0]))) score += 220;
  else if (label.includes(q)) score += 160;
  else if (compactSearch(label).includes(compactQuery)) score += 140;
  else score += 60;
  // Frase completa e palavras no começo valem mais que achado solto no detalhe.
  if (haystack.startsWith(q)) score += 40;
  score -= Math.min(30, label.length / 4);
  return score;
}

/**
 * Pesquisa compacta para seleções comuns: sem acento/caixa, tolerante a
 * espaço/hífen ("cg160", "abc-1d23", "oleo"), deduplicada e ordenada por
 * relevância. Busca vazia mostra recentes/frequentes primeiro.
 */
export function searchOptions(
  options: SearchOption[],
  query: string,
  limit = 7,
): SearchOption[] {
  const byLabel = new Map<string, SearchOption>();
  for (const option of options) {
    const key = option.dedupeKey || normalizeSearch(option.label);
    if (!key || !normalizeSearch(option.label)) continue;
    const current = byLabel.get(key);
    if (!current || (option.weight || 0) > (current.weight || 0)) byLabel.set(key, option);
  }
  return [...byLabel.values()]
    .map((option) => ({ option, score: optionScore(option, query) }))
    .filter((row): row is { option: SearchOption; score: number } => row.score !== null)
    .sort((a, b) => b.score - a.score || a.option.label.localeCompare(b.option.label, 'pt-BR'))
    .slice(0, Math.max(1, limit))
    .map((row) => row.option);
}

/** Recentes do aparelho: o último usado volta primeiro, sem duplicar. */
export function mergeRecentLabels(current: string[], label: string, limit = 8): string[] {
  const clean = label.trim();
  if (!clean) return current.slice(0, limit);
  const key = normalizeSearch(clean);
  return [clean, ...current.filter((item) => normalizeSearch(item) !== key)].slice(0, limit);
}

/**
 * Opções ao reabrir um campo já preenchido.
 *
 * A busca começa vazia — nunca com o valor atual como filtro, senão só a
 * opção já marcada aparece e a pessoa fica presa nela. A opção atual entra
 * sempre na lista (mesmo fora das frequentes) para dar para confirmar onde
 * está e trocar tocando em outra.
 */
export function selectionOptionsForReopen(
  options: SearchOption[],
  query: string,
  currentValue: string,
  limit = 7,
): SearchOption[] {
  const results = searchOptions(options, query, limit);
  if (query.trim() || !currentValue.trim()) return results;
  const currentKey = normalizeSearch(currentValue);
  if (results.some((option) => normalizeSearch(option.value || option.label) === currentKey)) return results;
  const current = options.find((option) => normalizeSearch(option.value || option.label) === currentKey);
  if (!current) return results;
  return [current, ...results].slice(0, Math.max(1, limit));
}

export type SelectionBlurResult =
  | { action: 'keep' }
  | { action: 'choose-option'; option: SearchOption }
  | { action: 'use-free-text'; value: string }
  | { action: 'revert' };

/**
 * O que acontece ao sair de um campo de seleção sem tocar numa opção:
 * - busca vazia: mantém a escolha atual (só estava olhando as opções);
 * - texto igual a uma opção: escolhe aquela opção;
 * - campo de texto livre: usa o que foi digitado;
 * - campo fechado com texto parcial: volta para a escolha atual, sem
 *   apagar nem deixar valor inválido preso no formulário.
 */
export function resolveSelectionBlur(input: {
  query: string;
  currentValue: string;
  options: SearchOption[];
  allowFreeText: boolean;
}): SelectionBlurResult {
  const query = input.query.trim();
  if (!query) return { action: 'keep' };
  const exact = input.options.find(
    (option) => normalizeSearch(option.label) === normalizeSearch(query)
      || normalizeSearch(option.value || '') === normalizeSearch(query),
  );
  if (exact) return { action: 'choose-option', option: exact };
  if (input.allowFreeText) return { action: 'use-free-text', value: query };
  return { action: 'revert' };
}

/**
 * Tipo × origem do item do orçamento não podem ficar incoerentes:
 * peça comprada pelo cliente é peça; serviço é sempre da oficina.
 * Trocar um lado ajusta o outro em vez de travar o formulário.
 */
export function normalizeItemSelection(
  kind: string,
  origin: string,
): { kind: string; origin: string } {
  if (origin === 'cliente_online' || origin === 'cliente_loja') {
    return { kind: 'peca', origin };
  }
  if (kind === 'servico') return { kind, origin: 'oficina' };
  return { kind: kind === 'peca' ? 'peca' : 'servico', origin: 'oficina' };
}

/**
 * Cliente pode corrigir uma decisão que ele mesmo tomou enquanto a moto
 * não está pronta/entregue. Decisão registrada pela oficina não muda pelo
 * link — nesse caso ele fala com a oficina.
 */
export function clientCanChangeDecision(input: {
  status: OrderStatus;
  approval: string;
  decidedBy: string | null | undefined;
}): boolean {
  if (input.status === 'pronta' || input.status === 'entregue_paga') return false;
  if (input.approval === 'pendente') return true;
  return input.decidedBy === 'cliente';
}

/** Modelos comuns no Brasil só como sugestão de digitação (texto livre vale). */
export const COMMON_MODELS = [
  'Honda CG 160', 'Honda CG 160 Fan', 'Honda CG 160 Titan', 'Honda CG 160 Start',
  'Honda Biz 110i', 'Honda Biz 125', 'Honda Pop 110i', 'Honda NXR 160 Bros',
  'Honda XRE 190', 'Honda XRE 300', 'Honda CB 250F Twister', 'Honda CB 300F Twister',
  'Honda PCX 150', 'Honda PCX 160', 'Honda Elite 125', 'Honda ADV 150',
  'Yamaha Factor 125', 'Yamaha Factor 150', 'Yamaha Fazer 150', 'Yamaha Fazer 250',
  'Yamaha Crosser 150', 'Yamaha Lander 250', 'Yamaha MT-03', 'Yamaha NMAX 160',
  'Yamaha Neo 125', 'Yamaha Fluo 125', 'Suzuki Yes 125', 'Haojue DK 150',
  'Haojue Lindy 125', 'Shineray XY 50', 'Honda CG 150', 'Honda CG 125',
  'Honda Bros 150', 'Honda Twister 250', 'Yamaha YBR 125', 'Yamaha XTZ 125',
] as const;

/** Queixas/serviços comuns: buscar em vez de varrer fileira de chips. */
export const COMMON_COMPLAINTS = [
  'Revisão completa', 'Troca de óleo', 'Freio fraco', 'Barulho na corrente',
  'Não liga', 'Pneu furado', 'Troca de relação', 'Bateria descarregando',
  'Problema elétrico', 'Suspensão batendo', 'Embreagem patinando',
  'Limpeza de injeção', 'Limpeza de carburador', 'Vazamento de óleo',
  'Falha ao acelerar', 'Troca de vela', 'Troca de pastilha de freio',
  'Troca de pneu', 'Diagnóstico', 'Moto apagando',
] as const;

/** Itens de giro diário para sugerir no estoque/orçamento. */
export const COMMON_STOCK_ITEMS = [
  'Óleo 10W30 1L', 'Óleo 20W50 1L', 'Pastilha de freio', 'Lona de freio',
  'Vela de ignição', 'Filtro de ar', 'Filtro de óleo', 'Kit relação',
  'Corrente', 'Coroa', 'Pinhão', 'Cabo de embreagem', 'Cabo de acelerador',
  'Bateria', 'Lâmpada do farol', 'Câmara de ar', 'Pneu dianteiro', 'Pneu traseiro',
  'Retentor de bengala', 'Fluido de freio',
] as const;

// ------------------------------------------------------------------ mensagem do cliente
export function buildClientMessage(opts: {
  workshopName: string;
  customerName: string;
  model: string | null;
  vehicleUnspecified?: boolean;
  status: OrderStatus;
  /** Link do processo DESTA OS (QR e WhatsApp usam exatamente o mesmo). */
  link: string;
}): string {
  const first = opts.customerName.trim().split(/\s+/)[0] || opts.customerName;
  const moto = opts.model ? ` da sua ${opts.model}` : ' da sua moto';
  return [
    `Olá, ${first}! Aqui é da ${opts.workshopName}.`,
    `O serviço${moto} está em: ${STATUS_LABEL[opts.status]}.`,
    `Acompanhe só o processo desta moto, aprove o orçamento e veja o Pix por este link: ${opts.link}`,
  ].join('\n');
}
