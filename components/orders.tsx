'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight, Check, Copy, MessageCircle, Plus, QrCode as QrCodeIcon, RefreshCw,
  Trash2, Undo2, X,
} from 'lucide-react';
import {
  COMMON_COMPLAINTS, COMMON_MODELS, COMMON_STOCK_ITEMS, STATUSES, STATUS_LABEL,
  buildOrderLink, buildClientMessage, centsToInput, dueShortcutIso, formatBRL,
  formatDueLabel, fromDateTimeLocalValue, toDateTimeLocalValue,
  formatDateTime, isOverdue, nextStatus, normalizeSearch, normalizeVehicle,
  orderMatchesSearch, orderPriority, orderTotals, parseMoneyToCents, prevStatus,
  normalizeItemSelection, todayInSaoPaulo, vehicleDraftReducer, vehicleLabel, whatsappLink,
  type OrderStatus, type SearchOption,
} from '@/lib/pure';
import { QrCode } from './qr-code';
import { SearchSelect } from './search-select';
import type { Order } from '@/lib/types';
import { BackHome, ConfirmDialog, Field, api, appOrigin, copyToClipboard, useBusyAction, type PanelCtx } from './ui';

/*
 * Link de cada OS conhecido NESTE aparelho (o servidor guarda só o hash).
 * Fica no localStorage do aparelho da oficina para o QR continuar disponível;
 * apagar os dados do navegador apaga. Cada OS tem o seu token: o QR/WhatsApp
 * de uma moto nunca abre outra.
 */
const LINK_KEY = 'guinho-order-links';
const SHOW_QR_KEY = 'guinho-show-qr-order';
const NOVA_OS_DRAFT_KEY = 'guinho-nova-os-draft';

type StoredOrderToken = { token: string; fingerprint: string };

function readMap(key: string): Record<string, StoredOrderToken> {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(key) || sessionStorage.getItem(key) || '{}',
    ) as Record<string, unknown>;
    const map: Record<string, StoredOrderToken> = {};
    for (const [orderId, value] of Object.entries(parsed)) {
      if (
        value && typeof value === 'object' &&
        typeof (value as StoredOrderToken).token === 'string' &&
        typeof (value as StoredOrderToken).fingerprint === 'string'
      ) {
        map[orderId] = value as StoredOrderToken;
      }
    }
    return map;
  } catch {
    return {};
  }
}
function writeMap(key: string, map: Record<string, StoredOrderToken>) {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch { /* sem storage, tudo bem */ }
}
export function rememberOrderToken(orderId: string, token: string, fingerprint: string) {
  const map = readMap(LINK_KEY);
  map[orderId] = { token, fingerprint };
  writeMap(LINK_KEY, map);
}
export function knownOrderToken(orderId: string, fingerprint: string | null): string | null {
  if (!fingerprint) return null;
  const stored = readMap(LINK_KEY)[orderId];
  return stored?.fingerprint === fingerprint ? stored.token : null;
}
export function forgetOrderToken(orderId: string) {
  const map = readMap(LINK_KEY);
  delete map[orderId];
  writeMap(LINK_KEY, map);
}
export function clearOrderTokens() {
  try {
    localStorage.removeItem(LINK_KEY);
    sessionStorage.removeItem(LINK_KEY);
    sessionStorage.removeItem(SHOW_QR_KEY);
  } catch { /* sem storage, tudo bem */ }
}

const ORIGIN_LABEL = {
  oficina: 'Peça/serviço da oficina',
  cliente_online: 'Cliente comprou online',
  cliente_loja: 'Cliente comprou na loja',
} as const;

function frequencyOptions(
  values: (string | null | undefined)[],
  prefix: string,
  detail?: (label: string, count: number) => string | undefined,
): SearchOption[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const raw of values) {
    const label = String(raw || '').trim();
    if (!label) continue;
    const key = normalizeSearch(label);
    const current = counts.get(key);
    counts.set(key, { label: current?.label || label, count: (current?.count || 0) + 1 });
  }
  return [...counts.values()].map(({ label, count }) => ({
    id: `${prefix}:${normalizeSearch(label)}`,
    label,
    detail: detail?.(label, count),
    weight: Math.min(60, count * 12),
  }));
}

function commonOptions(values: readonly string[], prefix: string, weight = 8): SearchOption[] {
  return values.map((label) => ({ id: `${prefix}:${normalizeSearch(label)}`, label, weight }));
}

function orderChips(order: Order) {
  const totals = orderTotals(order.items, order.paid_cents);
  return { totals, overdue: isOverdue(order) };
}

/* ------------------------------------------------------------------ lista */
type MotoFilter = 'fila' | 'todas' | 'atrasadas' | 'aprovacao' | OrderStatus;

export function MotosView({ ctx }: { ctx: PanelCtx }) {
  const [search, setSearch] = useState('');
  const [filterLabel, setFilterLabel] = useState('Fila de hoje');
  const [visible, setVisible] = useState(30);
  const { busy, busyKey, error, run } = useBusyAction();
  const selected = ctx.state.orders.find((o) => o.id === ctx.selectedOrderId);
  const today = todayInSaoPaulo();

  const filterOptions = useMemo<SearchOption[]>(() => {
    const open = ctx.state.orders.filter((o) => o.status !== 'entregue_paga');
    const count = (fn: (o: Order) => boolean) => open.filter(fn).length;
    return [
      { id: 'fila', label: 'Fila de hoje', detail: `${open.length} na oficina`, weight: 90 },
      { id: 'atrasadas', label: 'Atrasadas', detail: `${count((o) => isOverdue(o, today))} OS`, weight: 80 },
      { id: 'pronta', label: 'Prontas pra retirar', detail: `${count((o) => o.status === 'pronta')} OS`, weight: 75 },
      {
        id: 'aprovacao', label: 'Esperando aprovação',
        detail: `${count((o) => o.status === 'aguardando_aprovacao' || orderTotals(o.items, o.paid_cents).pendingCount > 0)} OS`,
        weight: 70,
      },
      { id: 'aguardando_peca', label: 'Aguardando peça', detail: `${count((o) => o.status === 'aguardando_peca')} OS`, weight: 65 },
      { id: 'todas', label: 'Todas as OS', detail: 'Inclusive entregues', weight: 40 },
      ...STATUSES.map((status, index) => ({
        id: status,
        label: STATUS_LABEL[status],
        detail: `${ctx.state.orders.filter((o) => o.status === status).length} OS`,
        weight: 30 - index,
      })),
    ];
  }, [ctx.state.orders, today]);
  const filter = (filterOptions.find(
    (option) => normalizeSearch(option.label) === normalizeSearch(filterLabel),
  )?.id || 'fila') as MotoFilter;

  const filtered = useMemo(() => {
    const list = ctx.state.orders.filter((o) => {
      if (filter === 'fila' && o.status === 'entregue_paga') return false;
      if (filter === 'atrasadas' && !isOverdue(o, today)) return false;
      if (
        filter === 'aprovacao'
        && o.status !== 'aguardando_aprovacao'
        && orderTotals(o.items, o.paid_cents).pendingCount === 0
      ) return false;
      if (
        filter !== 'fila' && filter !== 'todas' && filter !== 'atrasadas'
        && filter !== 'aprovacao' && o.status !== filter
      ) return false;
      return orderMatchesSearch(o, search);
    });
    return [...list].sort((a, b) => {
      const pa = orderPriority(
        { status: a.status, due_date: a.due_date, due_at: a.due_at, pending_items: orderTotals(a.items, a.paid_cents).pendingCount },
        today,
      );
      const pb = orderPriority(
        { status: b.status, due_date: b.due_date, due_at: b.due_at, pending_items: orderTotals(b.items, b.paid_cents).pendingCount },
        today,
      );
      if (pa !== pb) return pa - pb;
      return (a.due_at || a.due_date || '9999').localeCompare(b.due_at || b.due_date || '9999')
        || a.created_at.localeCompare(b.created_at);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.state.orders, search, filter]);

  if (selected) return <OrderDetail key={selected.id} ctx={ctx} order={selected} />;

  async function advance(order: Order) {
    const next = nextStatus(order.status);
    if (!next) return;
    const before = order.status;
    await run(async () => {
      await api(`/api/orders/${order.id}`, { method: 'PATCH', body: { status: next } });
      await ctx.reload();
      ctx.toast(`${order.customer_name}: ${STATUS_LABEL[next]}`, () => {
        void (async () => {
          try {
            await api(`/api/orders/${order.id}`, { method: 'PATCH', body: { status: before } });
            await ctx.reload();
          } catch {
            ctx.toast('Não consegui desfazer. Abra a OS e volte o status.');
          }
        })();
      });
    }, `advance-${order.id}`);
  }

  return (
    <section>
      <BackHome go={ctx.go} />
      <h1 className="view-title">Motos</h1>

      <div className="search-row">
        <input
          className="input" type="search" enterKeyHint="search" autoComplete="off"
          autoCorrect="off" spellCheck={false} aria-label="Buscar por cliente, modelo ou placa"
          placeholder="Buscar nome, modelo ou placa…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setVisible(30); }}
        />
        {search && (
          <button type="button" className="btn" aria-label="Limpar busca"
            onClick={() => { setSearch(''); setVisible(30); }}>
            <X size={20} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="btn primary" onClick={() => ctx.go('nova')} aria-label="Nova OS">
          <Plus size={22} aria-hidden="true" /> Nova
        </button>
      </div>
      <SearchSelect
        id="motos-filtro"
        label="Mostrar"
        value={filterLabel}
        options={filterOptions}
        allowFreeText={false}
        recentKey="motos-filtro"
        placeholder="Buscar filtro…"
        emptyText="Nenhum filtro com esse nome."
        maxResults={filterOptions.length}
        hint="Toque para trocar o filtro."
        onChange={(value) => { setFilterLabel(value); setVisible(30); }}
      />
      {error && <p className="message error" role="alert">{error}</p>}

      {filtered.length === 0 && (
        <div className="empty">
          <strong>{search ? 'Nada com essa busca' : `Nada em “${filterLabel}”`}</strong>
          {search
            ? 'Tente só o primeiro nome ou parte da placa.'
            : filter === 'fila'
              ? 'Quando uma moto chegar, toque em Nova — só o nome já abre.'
              : 'Troque o filtro em “Mostrar” para ver as outras motos.'}
          {(search || filter !== 'fila') && (
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn"
                onClick={() => { setSearch(''); setFilterLabel('Fila de hoje'); setVisible(30); }}>
                Ver fila de hoje
              </button>
            </div>
          )}
          {!search && filter === 'fila' && (
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn primary" onClick={() => ctx.go('nova')}>
                <Plus size={20} aria-hidden="true" /> Nova OS
              </button>
            </div>
          )}
        </div>
      )}

      {filtered.slice(0, visible).map((order) => {
        const { totals, overdue } = orderChips(order);
        const next = nextStatus(order.status);
        const advancing = busy && busyKey === `advance-${order.id}`;
        return (
          <div key={order.id} className="order-card">
            <button type="button" className="order-row order-row-main"
              onClick={() => ctx.setSelectedOrderId(order.id)}>
              <span className="row-top">
                <span>
                  <span className="customer">{order.customer_name}</span>
                  <span className="meta" style={{ display: 'block' }}>
                    {[vehicleLabel(order), order.plate].filter(Boolean).join(' · ')}
                    {order.due_at || order.due_date ? ` · prazo ${formatDueLabel(order.due_at, order.due_date)}` : ''}
                  </span>
                </span>
                <span className={`chip ${order.status}`}>{STATUS_LABEL[order.status]}</span>
              </span>
              {(overdue || totals.pendingCount > 0 || order.is_example) && (
                <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                  {overdue && <span className="chip danger">Atrasada</span>}
                  {totals.pendingCount > 0 && (
                    <span className="chip warn">{totals.pendingCount} aguardando aprovação</span>
                  )}
                  {order.is_example && <span className="chip example">Exemplo</span>}
                </span>
              )}
            </button>
            {next && !order.is_example && (
              <button type="button" className="btn small-btn order-advance" disabled={busy}
                onClick={() => void advance(order)}
                aria-label={`Avançar ${order.customer_name} para ${STATUS_LABEL[next]}`}>
                {advancing ? 'Avançando…' : STATUS_LABEL[next]} <ArrowRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
      {filtered.length > visible && (
        <button type="button" className="btn block load-more" onClick={() => setVisible((n) => n + 30)}>
          Mostrar mais motos ({filtered.length - visible} restantes)
        </button>
      )}
    </section>
  );
}


/* Prazo real: atalho rápido, data/hora escolhida ou sem prazo — sempre trocável. */
function DueField({
  id, value, onChange,
}: {
  id: string;
  value: string;
  onChange: (dueAt: string) => void;
}) {
  const [showCustom, setShowCustom] = useState(false);
  const shortcuts = [
    { days: 0, label: 'Hoje', weight: 75 },
    { days: 1, label: 'Amanhã', weight: 70 },
    { days: 2, label: 'Em 2 dias', weight: 65 },
    { days: 7, label: 'Próxima semana', weight: 60 },
  ].map((item) => {
    const iso = dueShortcutIso(item.days);
    return { id: iso, label: item.label, detail: formatDueLabel(iso), weight: item.weight };
  });
  const isShortcut = shortcuts.some((option) => option.id === value);
  const options: SearchOption[] = [
    ...(value && !isShortcut
      ? [{ id: value, label: formatDueLabel(value), detail: 'Prazo atual', weight: 90 }]
      : []),
    ...shortcuts,
    { id: 'custom', label: 'Escolher data e hora', detail: 'Seletor do aparelho', weight: 55 },
    { id: '', label: 'Sem prazo definido', weight: 50 },
  ];
  const label = value
    ? (shortcuts.find((option) => option.id === value)?.label || formatDueLabel(value))
    : 'Sem prazo definido';
  const [now] = useState(() => Date.now());
  const past = Boolean(value) && new Date(value).getTime() < now;
  const customVisible = showCustom || Boolean(value && !isShortcut);

  return (
    <>
      <SearchSelect
        id={`${id}-busca`}
        label="Prazo (opcional)"
        value={label}
        options={options}
        allowFreeText={false}
        maxResults={options.length}
        placeholder="Buscar prazo…"
        hint="Toque para trocar. Atalho marca às 18:00; ou escolha data e hora."
        onChange={(_value, option) => {
          if (!option) return;
          if (option.id === 'custom') {
            setShowCustom(true);
            if (!value) onChange(dueShortcutIso(1));
          } else {
            setShowCustom(false);
            onChange(option.id);
          }
        }}
      />
      {customVisible && (
        <Field label="Data e hora do prazo" htmlFor={id}>
          <input
            id={id}
            className="input due-input"
            type="datetime-local"
            value={toDateTimeLocalValue(value)}
            onChange={(event) => {
              const iso = fromDateTimeLocalValue(event.target.value);
              if (iso) onChange(iso);
            }}
          />
          <div className="btn-row">
            <button type="button" className="btn small-btn ghost"
              onClick={() => { setShowCustom(false); onChange(''); }}>
              Sem prazo definido
            </button>
          </div>
        </Field>
      )}
      {past && (
        <p className="message error" role="alert">
          Esse prazo já passou ({formatDueLabel(value)}). Dá para salvar assim,
          mas a OS já nasce atrasada — toque no prazo para trocar.
        </p>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ nova OS */
type NovaOsDraft = {
  customer_name: string;
  whatsapp: string;
  plate: string;
  model: string;
  vehicle_unspecified: boolean;
  complaint: string;
  due_at: string;
};

const EMPTY_DRAFT: NovaOsDraft = {
  customer_name: '', whatsapp: '', plate: '', model: '',
  vehicle_unspecified: false, complaint: '', due_at: '',
};

function readDraft(): NovaOsDraft {
  try {
    const raw = JSON.parse(localStorage.getItem(NOVA_OS_DRAFT_KEY) || 'null') as (Partial<NovaOsDraft> & { due_date?: string }) | null;
    if (!raw) return EMPTY_DRAFT;
    const vehicle = normalizeVehicle(raw);
    return {
      customer_name: String(raw.customer_name || ''),
      whatsapp: String(raw.whatsapp || ''),
      plate: String(raw.plate || ''),
      model: vehicle.model || '',
      vehicle_unspecified: vehicle.vehicle_unspecified,
      complaint: String(raw.complaint || ''),
      due_at: String(raw.due_at || (raw.due_date ? fromDateTimeLocalValue(`${raw.due_date}T18:00`) || '' : '')),
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function NovaOsView({ ctx }: { ctx: PanelCtx }) {
  const { busy, error, run } = useBusyAction();
  const [form, setForm] = useState<NovaOsDraft>(() => readDraft());
  const [customerFromHistory, setCustomerFromHistory] = useState(false);
  const [restored] = useState(() => {
    const d = readDraft();
    return Boolean(d.customer_name || d.whatsapp || d.plate || d.model || d.complaint);
  });

  const patch = (partial: Partial<NovaOsDraft>) =>
    setForm((prev) => {
      const next = { ...prev, ...partial };
      try { localStorage.setItem(NOVA_OS_DRAFT_KEY, JSON.stringify(next)); } catch { /* sem storage */ }
      return next;
    });
  const set = (k: keyof NovaOsDraft) => (e: { target: { value: string } }) =>
    patch({ [k]: e.target.value } as Partial<NovaOsDraft>);

  const customerOptions = useMemo<SearchOption[]>(() => {
    const seen = new Set<string>();
    const options: SearchOption[] = [];
    const sorted = [...ctx.state.orders]
      .filter((o) => !o.is_example)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    for (const order of sorted) {
      const key = `${normalizeSearch(order.customer_name)}|${order.whatsapp || ''}|${normalizeSearch(order.plate || '')}|${normalizeSearch(order.model || '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const vehicle = [vehicleLabel(order), order.plate].filter(Boolean).join(' · ');
      options.push({
        id: order.id,
        dedupeKey: `cliente:${order.id}`,
        value: order.customer_name,
        label: vehicle ? `${order.customer_name} — ${vehicle}` : order.customer_name,
        detail: order.whatsapp || 'Cliente já atendido',
        keywords: `${order.customer_name} ${order.whatsapp || ''} ${order.plate || ''} ${order.model || ''}`,
        weight: Math.max(10, 70 - options.length * 3),
      });
    }
    return options;
  }, [ctx.state.orders]);

  const modelOptions = useMemo<SearchOption[]>(() => [
    ...frequencyOptions(
      ctx.state.orders.filter((o) => !o.is_example).map((o) => o.model),
      'modelo-historico',
      (_label, count) => count > 1 ? `${count} OS com este modelo` : 'Já usado aqui',
    ),
    ...commonOptions(COMMON_MODELS, 'modelo-comum', 6),
  ], [ctx.state.orders]);

  const complaintOptions = useMemo<SearchOption[]>(() => [
    ...frequencyOptions(
      ctx.state.orders.filter((o) => !o.is_example).map((o) => o.complaint),
      'queixa-historico',
    ),
    ...commonOptions(COMMON_COMPLAINTS, 'queixa-comum', 6),
    ...frequencyOptions(ctx.state.catalog.filter((c) => c.is_active).map((c) => c.name), 'queixa-catalogo'),
  ], [ctx.state.orders, ctx.state.catalog]);


  async function submit(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const created = await api<{ id: string; customer_id: string; public_token: string; public_link_fingerprint: string }>('/api/orders', {
        method: 'POST',
        body: {
          customer_name: form.customer_name,
          whatsapp: form.whatsapp,
          plate: form.plate,
          model: form.vehicle_unspecified ? null : form.model,
          vehicle_unspecified: form.vehicle_unspecified,
          complaint: form.complaint,
          due_at: form.due_at || null,
        },
      });
      rememberOrderToken(created.id, created.public_token, created.public_link_fingerprint);
      try {
        localStorage.removeItem(NOVA_OS_DRAFT_KEY);
        sessionStorage.setItem(SHOW_QR_KEY, created.id);
      } catch { /* sem storage, abre pelo botão */ }
      await ctx.reload();
      ctx.toast('OS criada! Mostre o QR desta moto para o cliente.');
      ctx.go('motos', created.id);
    });
  }

  return (
    <section>
      <BackHome go={ctx.go} />
      <h1 className="view-title">NOVA OS</h1>
      <p className="view-sub">Só o nome é obrigatório.</p>
      {restored && form.customer_name && (
        <p className="message info" role="status">Rascunho recuperado.</p>
      )}
      <form className="panel form-with-sticky" onSubmit={submit} aria-busy={busy}>
        <SearchSelect
          id="nova-nome"
          label="Cliente *"
          value={form.customer_name}
          options={customerOptions}
          required
          recentKey="cliente"
          placeholder="Buscar cliente ou digitar nome…"
          autoCapitalize="words"
          enterKeyHint="next"
          hint="Cliente conhecido preenche WhatsApp e moto. Nome novo também vale."
          onChange={(value, option, source) => {
            const previous = option ? ctx.state.orders.find((o) => o.id === option.id) : undefined;
            if (previous) {
              setCustomerFromHistory(true);
              patch({
                customer_name: previous.customer_name,
                whatsapp: previous.whatsapp || '',
                plate: previous.plate || '',
                model: previous.model || '',
                vehicle_unspecified: !previous.model,
              });
            } else if (source === 'clear') {
              setCustomerFromHistory(false);
              patch({
                customer_name: '', whatsapp: '', plate: '', model: '',
                vehicle_unspecified: false,
              });
            } else if (source === 'free-text' && customerFromHistory) {
              // Trocou para um nome novo: não carrega WhatsApp/moto do anterior.
              setCustomerFromHistory(false);
              patch({
                customer_name: value, whatsapp: '', plate: '', model: '',
                vehicle_unspecified: false,
              });
            } else {
              patch({ customer_name: value });
            }
          }}
        />
        <div className="grid-2">
          <Field label="WhatsApp (opcional)" htmlFor="nova-whats">
            <input id="nova-whats" className="input" type="tel" inputMode="tel" autoComplete="tel"
              enterKeyHint="next" value={form.whatsapp} onChange={set('whatsapp')}
              placeholder="(11) 99999-9999" />
          </Field>
          <Field label="Placa (opcional)" htmlFor="nova-placa">
            <input id="nova-placa" className="input" autoCapitalize="characters" autoComplete="off"
              autoCorrect="off" spellCheck={false} enterKeyHint="next" value={form.plate}
              onChange={(e) => patch({ plate: e.target.value.toUpperCase() })}
              placeholder="ABC1D23" />
          </Field>
        </div>

        <SearchSelect
          id="nova-modelo"
          label="Modelo da moto (opcional)"
          value={form.vehicle_unspecified ? 'Não sei o modelo ainda' : form.model}
          options={modelOptions}
          recentKey="modelo"
          placeholder="Buscar modelo… ex.: CG 160"
          autoCapitalize="words"
          enterKeyHint="next"
          footerAction={{
            label: 'Não sei o modelo ainda',
            detail: 'Completa depois, na OS',
            onSelect: () => patch({ model: '', vehicle_unspecified: true }),
          }}
          onChange={(value) => {
            if (!value) {
              patch({ model: '', vehicle_unspecified: false });
              return;
            }
            const vehicle = vehicleDraftReducer(
              { model: form.model, vehicleUnspecified: form.vehicle_unspecified },
              { type: 'setModel', model: value },
            );
            patch({ model: vehicle.model, vehicle_unspecified: vehicle.vehicleUnspecified });
          }}
        />

        <SearchSelect
          id="nova-queixa"
          label="Queixa / serviço (opcional)"
          value={form.complaint}
          options={complaintOptions}
          recentKey="queixa"
          placeholder="Buscar ou escrever… ex.: freio fraco"
          enterKeyHint="next"
          onChange={(value) => patch({ complaint: value })}
        />

        <DueField id="nova-prazo" value={form.due_at} onChange={(due_at) => patch({ due_at })} />

        {error && <p className="message error" role="alert">{error}</p>}
        <div className="sticky-action">
          <button type="submit" className="btn primary block" disabled={busy || !form.customer_name.trim()}>
            {busy ? 'Criando…' : 'Criar OS e mostrar QR'}
          </button>
        </div>
      </form>
    </section>
  );
}

/* ------------------------------------------------------------------ detalhe */
function OrderDetail({ ctx, order }: { ctx: PanelCtx; order: Order }) {
  const { busy, error, setError, run } = useBusyAction();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const totals = orderTotals(order.items, order.paid_cents);
  const next = nextStatus(order.status);
  const prev = prevStatus(order.status);

  async function changeStatus(status: OrderStatus, label: string) {
    const before = order.status;
    await run(async () => {
      await api(`/api/orders/${order.id}`, { method: 'PATCH', body: { status } });
      await ctx.reload();
      ctx.toast(label, () => {
        void (async () => {
          try {
            await api(`/api/orders/${order.id}`, { method: 'PATCH', body: { status: before } });
            await ctx.reload();
          } catch {
            ctx.toast('Não consegui desfazer. Use “Mais opções de status”.');
          }
        })();
      });
    });
  }

  const statusIndex = STATUSES.indexOf(order.status);
  const statusOptions: SearchOption[] = STATUSES.map((status, index) => ({
    id: status,
    label: STATUS_LABEL[status],
    detail: status === order.status ? 'Status atual' : `Etapa ${index + 1} de ${STATUSES.length}`,
    weight: 70 - Math.abs(index - statusIndex) * 8,
  }));

  return (
    <section>
      <button type="button" className="back-home" onClick={() => ctx.setSelectedOrderId(null)}>
        ‹ Motos
      </button>

      <h1 className="view-title">{order.customer_name}</h1>
      <p className="view-sub">
        {[vehicleLabel(order), order.plate].filter(Boolean).join(' · ')}
        {order.due_at || order.due_date ? ` · prazo ${formatDueLabel(order.due_at, order.due_date)}` : ''}
        {order.is_example ? ' · exemplo' : ''}
      </p>
      {order.complaint && <p className="muted" style={{ marginTop: 0 }}>“{order.complaint}”</p>}
      {isOverdue(order) && <p className="message error" role="alert">Atrasada — prazo era {formatDueLabel(order.due_at, order.due_date)}.</p>}
      {error && <p className="message error" role="alert">{error}</p>}

      <div className="panel" aria-label="Status">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <h2 style={{ margin: 0 }}>{STATUS_LABEL[order.status]}</h2>
          <span className="muted small">desde {formatDateTime(order.status_changed_at)}</span>
        </div>
        <div className="progress-track" aria-hidden="true">
          <span style={{ width: `${((statusIndex + 1) / STATUSES.length) * 100}%` }} />
        </div>
        <div className="progress-label">Etapa {statusIndex + 1} de {STATUSES.length}</div>
        {!order.is_example && (
          <details className="more-options">
            <summary>Mais opções de status</summary>
            <SearchSelect
              id={`status-${order.id}`}
              label="Mudar para"
              value={STATUS_LABEL[order.status]}
              options={statusOptions}
              allowFreeText={false}
              placeholder="Buscar status…"
              maxResults={STATUSES.length}
              hint="Toque para ver todas as etapas e trocar."
              onChange={(_value, option) => {
                if (option && option.id !== order.status) {
                  void changeStatus(option.id as OrderStatus, `Status: ${option.label}`);
                }
              }}
            />
            {prev && (
              <button type="button" className="btn ghost" disabled={busy}
                onClick={() => changeStatus(prev, `Voltou para ${STATUS_LABEL[prev]}`)}>
                <Undo2 size={18} aria-hidden="true" /> Voltar para {STATUS_LABEL[prev]}
              </button>
            )}
          </details>
        )}
      </div>

      <ClientLinkPanel ctx={ctx} order={order} />
      <ItemsPanel ctx={ctx} order={order} />
      <PaymentPanel ctx={ctx} order={order} totals={totals} />

      <div className="panel" aria-label="Dados da OS">
        <h2>Dados</h2>
        <div className="kv">
          <div className="line"><span>WhatsApp</span><span>{order.whatsapp || '—'}</span></div>
          <div className="line"><span>Criada em</span><span>{formatDateTime(order.created_at)}</span></div>
          {order.notes && <div className="line"><span>Obs. interna</span><span>{order.notes}</span></div>}
        </div>
        <div className="btn-row">
          <button type="button" className="btn small-btn" onClick={() => setEditing(!editing)}>
            {editing ? 'Fechar edição' : 'Editar dados'}
          </button>
        </div>
        <details className="more-options">
          <summary>Mais opções</summary>
          <button type="button" className="btn small-btn danger" disabled={busy}
            onClick={() => setConfirmDelete(true)}>
            <Trash2 size={18} aria-hidden="true" /> Excluir OS
          </button>
        </details>
        {editing && <EditOrderForm ctx={ctx} order={order} done={() => setEditing(false)} setError={setError} />}
      </div>

      {next && !order.is_example && (
        <div className="sticky-action detail-action">
          <button type="button" className="btn primary block" disabled={busy}
            onClick={() => changeStatus(next, `Avançou para ${STATUS_LABEL[next]}`)}>
            Avançar: {STATUS_LABEL[next]} <ArrowRight size={20} aria-hidden="true" />
          </button>
        </div>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Excluir esta OS?"
          description={`A OS de ${order.customer_name}, com orçamento e pagamentos, será apagada de vez. Não dá para desfazer.`}
          confirmLabel="Excluir de vez"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            void run(async () => {
              await api(`/api/orders/${order.id}`, { method: 'DELETE' });
              forgetOrderToken(order.id);
              ctx.setSelectedOrderId(null);
              await ctx.reload();
              ctx.toast('OS excluída.');
            });
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------- link desta OS / QR */
function ClientLinkPanel({ ctx, order }: { ctx: PanelCtx; order: Order }) {
  const { busy, error, run } = useBusyAction();
  const [token, setToken] = useState<string | null>(() => knownOrderToken(order.id, order.public_link_fingerprint));
  const [showQr, setShowQr] = useState(false);
  const [confirm, setConfirm] = useState<'rotate' | 'revoke' | null>(null);
  const settings = ctx.state.settings;
  const link = token ? buildOrderLink(ctx.state.public_app_url || appOrigin(), token) : null;

  // Logo após criar a OS, já abre o QR em tela cheia para mostrar ao cliente.
  useEffect(() => {
    try {
      if (sessionStorage.getItem(SHOW_QR_KEY) === order.id && knownOrderToken(order.id, order.public_link_fingerprint)) {
        sessionStorage.removeItem(SHOW_QR_KEY);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setShowQr(true);
      }
    } catch { /* sem storage, abre pelo botão */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const message = link
    ? buildClientMessage({
        workshopName: settings.workshop_name,
        customerName: order.customer_name,
        model: order.model,
        vehicleUnspecified: order.vehicle_unspecified,
        status: order.status,
        link,
      })
    : '';

  async function rotateLink() {
    setConfirm(null);
    await run(async () => {
      const res = await api<{ public_token: string; public_link_fingerprint: string }>(`/api/orders/${order.id}/link`, {
        method: 'POST',
        body: { action: 'rotate' },
      });
      rememberOrderToken(order.id, res.public_token, res.public_link_fingerprint);
      setToken(res.public_token);
      await ctx.reload();
      ctx.toast('Novo link desta moto gerado. O anterior parou de funcionar.');
      setShowQr(true);
    });
  }

  async function revokeLink() {
    setConfirm(null);
    await run(async () => {
      await api(`/api/orders/${order.id}/link`, {
        method: 'POST',
        body: { action: 'revoke' },
      });
      forgetOrderToken(order.id);
      setToken(null);
      await ctx.reload();
      ctx.toast('Link desta moto revogado.');
    });
  }

  if (order.is_example) return null;

  return (
    <div className="panel" aria-label="Link do cliente desta moto">
      <h2>Cliente</h2>
      {link ? (
        <>
          <p className="muted" style={{ marginTop: 0 }}>QR e WhatsApp abrem só o processo desta moto.</p>
          <div className="btn-row">
            <button type="button" className="btn primary" onClick={() => setShowQr(true)}>
              <QrCodeIcon size={20} aria-hidden="true" /> Mostrar QR
            </button>
            {order.whatsapp && (
              <a className="btn" target="_blank" rel="noreferrer" href={whatsappLink(order.whatsapp, message)}>
                <MessageCircle size={18} aria-hidden="true" /> WhatsApp
              </a>
            )}
          </div>
          <details className="more-options">
            <summary>Mais opções do link</summary>
            <div className="qr-row">
              <QrCode value={link} size={144} label={`QR Code do processo de ${order.customer_name}`} />
              <p className="link-text">{link}</p>
            </div>
            <div className="btn-row">
              <button type="button" className="btn small-btn" onClick={async () => {
                ctx.toast(await copyToClipboard(message) ? 'Mensagem copiada!' : 'Não consegui copiar.');
              }}>
                <Copy size={18} aria-hidden="true" /> Copiar mensagem
              </button>
              <button type="button" className="btn small-btn ghost" onClick={async () => {
                ctx.toast(await copyToClipboard(link) ? 'Link copiado!' : 'Não consegui copiar.');
              }}>
                <Copy size={18} aria-hidden="true" /> Copiar link
              </button>
              <button type="button" className="btn small-btn ghost" disabled={busy}
                onClick={() => setConfirm('rotate')}>
                <RefreshCw size={18} aria-hidden="true" /> Gerar novo link
              </button>
              <button type="button" className="btn small-btn ghost" disabled={busy}
                onClick={() => setConfirm('revoke')}>
                <X size={18} aria-hidden="true" /> Revogar link
              </button>
            </div>
          </details>
        </>
      ) : (
        <>
          <p className="muted">
            {order.link_revoked
              ? 'Link revogado.'
              : order.has_public_link
                ? 'O link ativo foi gerado em outro aparelho. Gere um novo aqui; o anterior para de funcionar.'
                : 'Gere o link para mostrar o QR e mandar no WhatsApp.'}
          </p>
          <button type="button" className="btn primary" disabled={busy}
            onClick={() => (order.has_public_link ? setConfirm('rotate') : void rotateLink())}>
            <QrCodeIcon size={20} aria-hidden="true" /> Gerar link/QR desta moto
          </button>
          {order.has_public_link && (
            <details className="more-options">
              <summary>Mais opções do link</summary>
              <button type="button" className="btn small-btn ghost" disabled={busy}
                onClick={() => setConfirm('revoke')}>
                <X size={18} aria-hidden="true" /> Revogar link
              </button>
            </details>
          )}
        </>
      )}
      {error && <p className="message error" role="alert">{error}</p>}

      {showQr && link && (
        <QrFullscreen
          customerName={order.customer_name}
          subtitle={`${vehicleLabel(order)}${order.plate ? ` · ${order.plate}` : ''} · ${STATUS_LABEL[order.status]}`}
          link={link}
          onClose={() => setShowQr(false)}
        />
      )}
      {confirm === 'rotate' && (
        <ConfirmDialog
          title="Gerar novo link/QR desta moto?"
          description="O link anterior desta OS para de funcionar na hora (QR antigo e mensagem antiga do WhatsApp). Outras motos do mesmo cliente não são afetadas. Você mostra/manda o novo para o cliente."
          confirmLabel="Gerar novo link"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={rotateLink}
        />
      )}
      {confirm === 'revoke' && (
        <ConfirmDialog
          title="Revogar o link desta moto?"
          description="O QR e o link do WhatsApp desta OS param de abrir o processo. Você pode gerar um link novo depois."
          confirmLabel="Revogar link"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={revokeLink}
        />
      )}
    </div>
  );
}

function QrFullscreen({ customerName, subtitle, link, onClose }: {
  customerName: string;
  subtitle: string;
  link: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="qr-fullscreen" role="dialog" aria-modal="true" aria-label="Mostrar QR Code para o cliente">
      <button type="button" className="back-home qr-close" onClick={onClose}>
        ‹ Voltar
      </button>
      <h2 className="qr-name">{customerName}</h2>
      <p className="qr-subtitle">{subtitle}</p>
      <QrCode value={link} size={300} label={`QR Code do processo de ${customerName}`} />
      <p className="qr-instruction">Aponte a câmera para ver o processo da sua moto</p>
      <p className="qr-note">O mesmo link vai no seu WhatsApp.</p>
    </div>
  );
}

function EditOrderForm({ ctx, order, done, setError }: {
  ctx: PanelCtx; order: Order; done: () => void; setError: (s: string) => void;
}) {
  const [form, setForm] = useState({
    customer_name: order.customer_name,
    whatsapp: order.whatsapp || '',
    plate: order.plate || '',
    model: order.model || '',
    vehicle_unspecified: order.vehicle_unspecified,
    complaint: order.complaint || '',
    notes: order.notes || '',
    due_at: order.due_at || (order.due_date ? fromDateTimeLocalValue(`${order.due_date}T18:00`) || '' : ''),
  });
  const [busy, setBusy] = useState(false);
  const patch = (partial: Partial<typeof form>) =>
    setForm((prev) => ({ ...prev, ...partial }));
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    patch({ [k]: e.target.value } as Partial<typeof form>);

  const modelOptions = useMemo<SearchOption[]>(() => [
    ...frequencyOptions(ctx.state.orders.filter((o) => !o.is_example).map((o) => o.model), 'edit-modelo'),
    ...commonOptions(COMMON_MODELS, 'edit-modelo-comum', 6),
  ], [ctx.state.orders]);
  const complaintOptions = useMemo<SearchOption[]>(() => [
    ...frequencyOptions(ctx.state.orders.filter((o) => !o.is_example).map((o) => o.complaint), 'edit-queixa'),
    ...commonOptions(COMMON_COMPLAINTS, 'edit-queixa-comum', 6),
  ], [ctx.state.orders]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/orders/${order.id}`, {
        method: 'PATCH',
        body: {
          ...form,
          model: form.vehicle_unspecified ? null : form.model,
          due_at: form.due_at || null,
        },
      });
      await ctx.reload();
      ctx.toast('Dados salvos.');
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 16 }} aria-busy={busy}>
      <Field label="Nome do cliente *" htmlFor="edit-nome">
        <input id="edit-nome" className="input" required autoComplete="name" autoCapitalize="words"
          enterKeyHint="next" value={form.customer_name} onChange={set('customer_name')} />
      </Field>
      <div className="grid-2">
        <Field label="WhatsApp" htmlFor="edit-whats">
          <input id="edit-whats" className="input" type="tel" inputMode="tel" autoComplete="tel"
            enterKeyHint="next" value={form.whatsapp} onChange={set('whatsapp')} />
        </Field>
        <Field label="Placa" htmlFor="edit-placa">
          <input id="edit-placa" className="input" autoCapitalize="characters" autoComplete="off"
            autoCorrect="off" spellCheck={false} enterKeyHint="next" value={form.plate}
            onChange={(e) => patch({ plate: e.target.value.toUpperCase() })} />
        </Field>
      </div>
      <SearchSelect
        id="edit-modelo"
        label="Modelo da moto"
        value={form.vehicle_unspecified ? 'Não sei o modelo ainda' : form.model}
        options={modelOptions}
        recentKey="modelo"
        placeholder="Buscar modelo…"
        autoCapitalize="words"
        footerAction={{
          label: 'Não sei o modelo ainda',
          detail: 'Completa depois, na OS',
          onSelect: () => patch({ model: '', vehicle_unspecified: true }),
        }}
        onChange={(value) => {
          if (!value) return patch({ model: '', vehicle_unspecified: false });
          setForm((prev) => {
            const vehicle = vehicleDraftReducer(
              { model: prev.model, vehicleUnspecified: prev.vehicle_unspecified },
              { type: 'setModel', model: value },
            );
            return { ...prev, model: vehicle.model, vehicle_unspecified: vehicle.vehicleUnspecified };
          });
        }}
      />
      <SearchSelect
        id="edit-queixa"
        label="Queixa / serviço"
        value={form.complaint}
        options={complaintOptions}
        recentKey="queixa"
        placeholder="Buscar ou escrever…"
        onChange={(value) => patch({ complaint: value })}
      />
      <DueField id="edit-prazo" value={form.due_at} onChange={(due_at) => patch({ due_at })} />
      <Field label="Observação interna (cliente não vê)" htmlFor="edit-obs">
        <textarea id="edit-obs" className="input" value={form.notes} onChange={set('notes')} />
      </Field>
      <div className="sticky-action">
        <button type="submit" className="btn primary block" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar dados'}
        </button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ itens */
function ItemsPanel({ ctx, order }: { ctx: PanelCtx; order: Order }) {
  const { busy, busyKey, error, setError, run } = useBusyAction();
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [itemFromList, setItemFromList] = useState(false);
  const [form, setForm] = useState({
    description: '', kind: 'servico', origin: 'oficina', quantity: '1', price: '', approval: 'pendente',
  });
  const totals = orderTotals(order.items, order.paid_cents);
  const catalog = ctx.state.catalog.filter((c) => c.is_active);
  const patch = (partial: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...partial }));

  const itemOptions = useMemo<SearchOption[]>(() => [
    ...catalog.map((item) => ({
      id: `catalog:${item.id}`,
      dedupeKey: `catalog:${item.id}`,
      label: item.name,
      detail: `${item.kind === 'peca' ? 'Peça' : 'Serviço'}${item.default_price_cents !== null ? ` · ${formatBRL(item.default_price_cents)}` : ''}`,
      keywords: item.kind,
      weight: 70,
    })),
    ...ctx.state.stock.map((item) => ({
      id: `stock:${item.id}`,
      dedupeKey: `stock:${item.id}`,
      label: item.name,
      detail: `Estoque · ${item.quantity} ${item.unit}`,
      keywords: 'peça estoque',
      weight: 55,
    })),
    ...frequencyOptions(
      ctx.state.orders.filter((o) => !o.is_example).flatMap((o) => o.items.map((i) => i.description)),
      'item-historico',
    ),
    ...commonOptions(COMMON_STOCK_ITEMS, 'item-comum', 8),
    ...commonOptions(COMMON_COMPLAINTS, 'servico-comum', 6),
  ], [catalog, ctx.state.stock, ctx.state.orders]);

  async function addItem(e: FormEvent) {
    e.preventDefault();
    const cents = form.price ? parseMoneyToCents(form.price) : 0;
    const quantity = Number(form.quantity);
    if (cents === null) { setError('Confira o valor. Ex.: 120 ou 120,50.'); return; }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      setError('Quantidade precisa ser um número inteiro de 1 a 999.');
      return;
    }
    await run(async () => {
      await api(`/api/orders/${order.id}/items`, {
        method: 'POST',
        body: {
          description: form.description, kind: form.kind, origin: form.origin,
          quantity, unit_price_cents: cents, approval: form.approval,
        },
      });
      setForm({ description: '', kind: 'servico', origin: 'oficina', quantity: '1', price: '', approval: 'pendente' });
      setItemFromList(false);
      setAdding(false);
      await ctx.reload();
      ctx.toast('Item adicionado ao orçamento.');
    }, 'add-item');
  }

  async function decide(itemId: string, approval: string, label: string) {
    await run(async () => {
      await api(`/api/items/${itemId}`, { method: 'PATCH', body: { approval } });
      await ctx.reload();
      ctx.toast(label);
    }, `decide-${itemId}`);
  }

  const kindOptions: SearchOption[] = [
    { id: 'servico', label: 'Serviço', weight: 70 },
    { id: 'peca', label: 'Peça', weight: 65 },
  ];
  const originOptions: SearchOption[] = [
    { id: 'oficina', label: 'Oficina', detail: 'Peça/serviço da oficina', weight: 70 },
    { id: 'cliente_online', label: 'Cliente online', detail: 'Cliente comprou pela internet', weight: 60 },
    { id: 'cliente_loja', label: 'Cliente na loja', detail: 'Cliente comprou na loja', weight: 55 },
  ];
  const approvalOptions: SearchOption[] = [
    { id: 'pendente', label: 'Cliente aprova no link', weight: 70 },
    { id: 'aprovado', label: 'Já aprovado', weight: 60 },
  ];

  return (
    <div className="panel" aria-label="Orçamento">
      <h2>Orçamento</h2>
      {order.items.length === 0 && <p className="muted">Nenhum item ainda.</p>}
      {order.items.map((item) => {
        const deciding = busy && busyKey === `decide-${item.id}`;
        return (
          <div className="item-row" key={item.id}>
            <div className="item-top">
              <span className="item-desc">
                {item.quantity > 1 ? `${item.quantity}× ` : ''}{item.description}
              </span>
              <strong>{formatBRL(item.quantity * item.unit_price_cents)}</strong>
            </div>
            <div className="item-meta">
              {item.kind === 'peca' ? 'Peça' : 'Serviço'} · {ORIGIN_LABEL[item.origin]}
              {item.quantity > 1 ? ` · ${formatBRL(item.unit_price_cents)} cada` : ''}
              {item.decided_by ? ` · decidido por ${item.decided_by === 'cliente' ? 'cliente' : 'oficina'}` : ''}
            </div>
            {item.approval === 'pendente' ? (
              <div className="btn-row" style={{ marginTop: 10 }}>
                <span className="chip warn">Aguardando aprovação</span>
                <button type="button" className="btn small-btn" disabled={busy}
                  onClick={() => decide(item.id, 'aprovado', 'Item aprovado.')}>
                  <Check size={16} aria-hidden="true" /> {deciding ? 'Salvando…' : 'Aprovar'}
                </button>
                <button type="button" className="btn small-btn" disabled={busy}
                  onClick={() => decide(item.id, 'recusado', 'Item recusado.')}>
                  <X size={16} aria-hidden="true" /> Recusar
                </button>
              </div>
            ) : (
              <>
                <div className="btn-row" style={{ marginTop: 10 }}>
                  <span className={`chip ${item.approval === 'aprovado' ? 'ok' : 'danger'}`}>
                    {item.approval === 'aprovado' ? 'Aprovado' : 'Recusado'}
                  </span>
                </div>
                <details className="more-options">
                  <summary>Mais opções do item</summary>
                  <div className="btn-row">
                    <button type="button" className="btn small-btn ghost" disabled={busy}
                      onClick={() => decide(item.id, 'pendente', 'Item voltou para aguardando.')}>
                      Voltar p/ aguardando
                    </button>
                    <button type="button" className="btn small-btn ghost" disabled={busy}
                      aria-label={`Excluir ${item.description}`}
                      onClick={() => setConfirmDelete(item.id)}>
                      <Trash2 size={16} aria-hidden="true" /> Excluir item
                    </button>
                  </div>
                </details>
              </>
            )}
            {item.approval === 'pendente' && (
              <details className="more-options">
                <summary>Mais opções do item</summary>
                <button type="button" className="btn small-btn ghost" disabled={busy}
                  aria-label={`Excluir ${item.description}`}
                  onClick={() => setConfirmDelete(item.id)}>
                  <Trash2 size={16} aria-hidden="true" /> Excluir item
                </button>
              </details>
            )}
          </div>
        );
      })}

      <div className="totals">
        {totals.pendingCents > 0 && (
          <div className="line"><span>Aguardando aprovação</span><span>{formatBRL(totals.pendingCents)}</span></div>
        )}
        <div className="line strong"><span>Total aprovado</span><span>{formatBRL(totals.approvedCents)}</span></div>
      </div>
      {error && <p className="message error" role="alert">{error}</p>}

      {!adding ? (
        <div className="btn-row">
          <button type="button" className="btn primary" onClick={() => setAdding(true)}>
            <Plus size={20} aria-hidden="true" /> Adicionar item
          </button>
        </div>
      ) : (
        <form onSubmit={addItem} style={{ marginTop: 16 }} aria-busy={busy}>
          <SearchSelect
            id="item-desc"
            label="Serviço ou peça *"
            value={form.description}
            options={itemOptions}
            required
            recentKey="item-orcamento"
            placeholder="Buscar serviço/peça…"
            hint="Item novo também vale — é só digitar e usar o texto."
            onChange={(value, option, source) => {
              if (option?.id.startsWith('catalog:')) {
                const catalogItem = catalog.find((c) => `catalog:${c.id}` === option.id);
                if (catalogItem) {
                  setItemFromList(true);
                  patch({
                    description: catalogItem.name,
                    kind: catalogItem.kind,
                    origin: 'oficina',
                    price: catalogItem.default_price_cents !== null
                      ? centsToInput(catalogItem.default_price_cents)
                      : '',
                  });
                  return;
                }
              }
              if (option?.id.startsWith('stock:')) {
                const stockItem = ctx.state.stock.find((c) => `stock:${c.id}` === option.id);
                if (stockItem) {
                  setItemFromList(true);
                  patch({ description: stockItem.name, kind: 'peca', origin: 'oficina', price: '' });
                  return;
                }
              }
              if (source === 'clear') {
                setItemFromList(false);
                patch({ description: '', kind: 'servico', origin: 'oficina', price: '' });
                return;
              }
              if (source === 'free-text' && itemFromList) {
                // Descrição nova não herda tipo/origem/preço do item anterior.
                setItemFromList(false);
                patch({ description: value, kind: 'servico', origin: 'oficina', price: '' });
                return;
              }
              if (source === 'option') setItemFromList(false);
              patch({ description: value });
            }}
          />
          <div className="grid-2">
            <SearchSelect
              id="item-kind"
              label="Tipo"
              value={kindOptions.find((o) => o.id === form.kind)?.label || 'Serviço'}
              options={kindOptions}
              allowFreeText={false}
              placeholder="Buscar tipo…"
              hint="Serviço é da oficina; peça pode ser do cliente."
              onChange={(_value, option) => option && patch(normalizeItemSelection(option.id, form.origin))}
            />
            <SearchSelect
              id="item-origin"
              label="Quem comprou?"
              value={originOptions.find((o) => o.id === form.origin)?.label || 'Oficina'}
              options={originOptions}
              allowFreeText={false}
              placeholder="Buscar origem…"
              hint="Cliente comprou? Vira peça e valor zero."
              onChange={(_value, option) => {
                if (!option) return;
                const next = normalizeItemSelection(form.kind, option.id);
                patch({
                  ...next,
                  price: next.origin === 'oficina' ? form.price : '0,00',
                });
              }}
            />
          </div>
          <div className="grid-2">
            <Field label="Quantidade" htmlFor="item-qty">
              <input id="item-qty" className="input" type="text" inputMode="numeric" pattern="[0-9]*"
                enterKeyHint="next" value={form.quantity}
                onChange={(e) => patch({ quantity: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
            </Field>
            <Field label="Valor unitário (R$)" htmlFor="item-price" hint="0 se a peça é do cliente.">
              <input id="item-price" className="input" inputMode="decimal" enterKeyHint="next"
                value={form.price} onChange={(e) => patch({ price: e.target.value })}
                placeholder="0,00" />
            </Field>
          </div>
          <SearchSelect
            id="item-approval"
            label="Aprovação"
            value={approvalOptions.find((o) => o.id === form.approval)?.label || 'Cliente aprova no link'}
            options={approvalOptions}
            allowFreeText={false}
            placeholder="Buscar aprovação…"
            hint="Depois dá para aprovar, recusar ou voltar para aguardando."
            onChange={(_value, option) => option && patch({ approval: option.id })}
          />
          <div className="sticky-action">
            <button type="submit" className="btn primary block" disabled={busy || !form.description.trim()}>
              {busy && busyKey === 'add-item' ? 'Adicionando…' : 'Adicionar ao orçamento'}
            </button>
            <button type="button" className="btn ghost block" disabled={busy} onClick={() => setAdding(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Excluir este item?"
          description="Ele sai do orçamento desta OS. Não dá para desfazer."
          confirmLabel="Excluir item"
          busy={busy}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const id = confirmDelete;
            setConfirmDelete(null);
            void run(async () => {
              await api(`/api/items/${id}`, { method: 'DELETE' });
              await ctx.reload();
              ctx.toast('Item excluído.');
            }, `delete-${id}`);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ pagamentos */
function PaymentPanel({ ctx, order, totals }: {
  ctx: PanelCtx; order: Order; totals: ReturnType<typeof orderTotals>;
}) {
  const { busy, busyKey, error, setError, run } = useBusyAction();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('pix');
  const [methodNote, setMethodNote] = useState('');
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const methodOptions: SearchOption[] = [
    { id: 'pix', label: 'Pix', weight: 80 },
    { id: 'dinheiro', label: 'Dinheiro', weight: 60 },
    { id: 'cartao', label: 'Cartão', weight: 55 },
    { id: 'outro', label: 'Outro', weight: 40 },
  ];

  async function payBalancePix() {
    if (totals.balanceCents <= 0) return;
    await run(async () => {
      const created = await api<{ id: string }>('/api/payments', {
        method: 'POST',
        body: { order_id: order.id, method: 'pix', amount_cents: totals.balanceCents },
      });
      await ctx.reload();
      ctx.toast(`Pix de ${formatBRL(totals.balanceCents)} registrado.`, () => {
        void (async () => {
          try {
            await api(`/api/payments/${created.id}`, { method: 'DELETE' });
            await ctx.reload();
          } catch {
            ctx.toast('Não consegui desfazer o Pix. Use “Desfazer pagamento”.');
          }
        })();
      });
    }, 'pay-balance');
  }

  async function pay(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoneyToCents(amount);
    if (!cents) { setError('Confira o valor recebido. Ex.: 120 ou 120,50.'); return; }
    if (cents > totals.balanceCents) {
      setError(`Valor maior que o saldo de ${formatBRL(totals.balanceCents)}.`);
      return;
    }
    await run(async () => {
      await api('/api/payments', {
        method: 'POST',
        body: { order_id: order.id, method, amount_cents: cents, note: method === 'outro' ? methodNote : '' },
      });
      setAmount('');
      setMethodNote('');
      await ctx.reload();
      ctx.toast(`Pagamento de ${formatBRL(cents)} registrado.`);
    }, 'pay-custom');
  }

  if (totals.approvedCents === 0 && order.payments.length === 0) return null;

  return (
    <div className="panel" aria-label="Pagamentos">
      <h2>Pagamento</h2>
      <div className="totals" style={{ marginTop: 0 }}>
        <div className="line"><span>Já pago</span><span>{formatBRL(totals.paidCents)}</span></div>
        <div className="line strong"><span>Falta</span><span>{formatBRL(totals.balanceCents)}</span></div>
      </div>

      {order.payments.map((p) => (
        <div key={p.id} className="item-row" style={{ marginTop: 10 }}>
          <div className="item-top">
            <span className="item-desc">{formatBRL(p.amount_cents)}</span>
            <span className="muted small">{formatDateTime(p.paid_at)}</span>
          </div>
          <div className="item-meta">
            {methodOptions.find((o) => o.id === p.method)?.label || 'Outro'}
            {p.note ? ` · ${p.note}` : ''}
          </div>
          <details className="more-options">
            <summary>Mais opções do pagamento</summary>
            <button type="button" className="btn small-btn ghost" disabled={busy}
              onClick={() => setConfirmUndo(p.id)}>
              <Undo2 size={16} aria-hidden="true" /> Desfazer pagamento
            </button>
          </details>
        </div>
      ))}

      {totals.balanceCents > 0 && (
        <>
          <button type="button" className="btn primary block" style={{ marginTop: 14 }} disabled={busy}
            onClick={() => void payBalancePix()}>
            {busy && busyKey === 'pay-balance' ? 'Registrando Pix…' : `Recebi o saldo no Pix · ${formatBRL(totals.balanceCents)}`}
          </button>
          <details className="more-options">
            <summary>Outro valor ou forma</summary>
            <form onSubmit={pay} aria-busy={busy}>
              <div className="grid-2">
                <Field label="Valor recebido (R$)" htmlFor="pay-amount">
                  <input id="pay-amount" className="input" inputMode="decimal" enterKeyHint="done" value={amount}
                    onChange={(e) => setAmount(e.target.value)} placeholder={centsToInput(totals.balanceCents)} />
                </Field>
                <SearchSelect
                  id="pay-method"
                  label="Forma"
                  value={methodOptions.find((o) => o.id === method)?.label || 'Pix'}
                  options={methodOptions}
                  allowFreeText={false}
                  recentKey="forma-pagamento"
                  placeholder="Buscar forma…"
                  onChange={(_value, option) => option && setMethod(option.id)}
                />
              </div>
              {method === 'outro' && (
                <Field label="Qual forma? (opcional)" htmlFor="pay-note">
                  <input id="pay-note" className="input" value={methodNote}
                    onChange={(e) => setMethodNote(e.target.value)}
                    placeholder="Ex.: transferência, combinado…" />
                </Field>
              )}
              <button type="button" className="btn small-btn ghost" style={{ marginBottom: 10 }}
                onClick={() => setAmount(centsToInput(totals.balanceCents))}>
                Preencher saldo ({formatBRL(totals.balanceCents)})
              </button>
              <button type="submit" className="btn primary block" disabled={busy || !amount}>
                {busy && busyKey === 'pay-custom' ? 'Registrando…' : 'Registrar pagamento'}
              </button>
            </form>
          </details>
        </>
      )}
      {error && <p className="message error" role="alert">{error}</p>}

      {confirmUndo && (
        <ConfirmDialog
          title="Desfazer este pagamento?"
          description="O registro sai do caixa e o saldo volta a ficar em aberto."
          confirmLabel="Desfazer pagamento"
          busy={busy}
          onCancel={() => setConfirmUndo(null)}
          onConfirm={() => {
            const id = confirmUndo;
            setConfirmUndo(null);
            void run(async () => {
              await api(`/api/payments/${id}`, { method: 'DELETE' });
              await ctx.reload();
              ctx.toast('Pagamento desfeito.');
            }, `undo-pay-${id}`);
          }}
        />
      )}
    </div>
  );
}
