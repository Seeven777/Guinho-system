'use client';
import { useMemo, useState, type FormEvent } from 'react';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import {
  COMMON_STOCK_ITEMS, formatBRL, formatDateTime, loyaltyProgress, normalizeSearch,
  orderTotals, todayInSaoPaulo, vehicleLabel, type SearchOption,
} from '@/lib/pure';
import { BackHome, ConfirmDialog, Field, api, useBusyAction, type PanelCtx } from './ui';
import { SearchSelect } from './search-select';

const UNIT_OPTIONS: SearchOption[] = [
  { id: 'un', label: 'un', detail: 'Unidade', weight: 80 },
  { id: 'par', label: 'par', weight: 60 },
  { id: 'jogo', label: 'jogo', weight: 55 },
  { id: 'kit', label: 'kit', weight: 50 },
  { id: 'litro', label: 'litro', weight: 45 },
  { id: 'caixa', label: 'caixa', weight: 40 },
];

/* ------------------------------------------------------------------ estoque */
export function EstoqueView({ ctx }: { ctx: PanelCtx }) {
  const { busy, busyKey, error, setError, run } = useBusyAction();
  const [search, setSearch] = useState('');
  const [filterLabel, setFilterLabel] = useState('Todos');
  const [visible, setVisible] = useState(30);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [stockFromList, setStockFromList] = useState(false);
  const [form, setForm] = useState({
    name: '', quantity: '0',
    min_quantity: String(ctx.state.settings.default_stock_minimum), unit: 'un',
  });
  const patch = (partial: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...partial }));

  const lowCount = ctx.state.stock.filter((s) => s.quantity <= s.min_quantity).length;
  const filterOptions: SearchOption[] = [
    { id: 'todos', label: 'Todos', detail: `${ctx.state.stock.length} itens`, weight: 80 },
    { id: 'repor', label: 'Pra repor', detail: `${lowCount} itens`, weight: 75 },
    { id: 'acabou', label: 'Acabou', detail: `${ctx.state.stock.filter((s) => s.quantity === 0).length} itens`, weight: 70 },
  ];
  const filter = filterOptions.find(
    (option) => normalizeSearch(option.label) === normalizeSearch(filterLabel),
  )?.id || 'todos';

  const items = useMemo(() => {
    const query = normalizeSearch(search);
    return ctx.state.stock.filter((item) => {
      if (filter === 'repor' && item.quantity > item.min_quantity) return false;
      if (filter === 'acabou' && item.quantity !== 0) return false;
      return !query || normalizeSearch(item.name).includes(query);
    });
  }, [ctx.state.stock, search, filter]);

  const nameOptions = useMemo<SearchOption[]>(() => [
    ...ctx.state.stock.map((item) => ({
      id: `stock:${item.id}`,
      dedupeKey: `stock:${item.id}`,
      label: item.name,
      detail: `Já existe · ${item.quantity} ${item.unit} · salvar soma a quantidade`,
      weight: 75,
    })),
    ...ctx.state.catalog.filter((c) => c.is_active).map((item) => ({
      id: `catalog:${item.id}`,
      dedupeKey: `catalog:${item.id}`,
      label: item.name,
      detail: item.kind === 'peca' ? 'Do catálogo · peça' : 'Do catálogo · serviço',
      weight: 55,
    })),
    ...COMMON_STOCK_ITEMS.map((label) => ({
      id: `common:${normalizeSearch(label)}`, label, detail: 'Item comum', weight: 20,
    })),
  ], [ctx.state.stock, ctx.state.catalog]);

  async function adjust(id: string, delta: number, name: string) {
    await run(async () => {
      await api(`/api/stock/${id}`, { method: 'PATCH', body: { delta } });
      await ctx.reload();
      ctx.toast(delta > 0 ? `+1 em ${name}` : `-1 em ${name}`);
    }, `stock-${id}`);
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const quantity = Number(form.quantity);
    const minQuantity = Number(form.min_quantity);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000) {
      setError('Quantidade precisa ser um número inteiro.');
      return;
    }
    if (!Number.isInteger(minQuantity) || minQuantity < 0 || minQuantity > 100000) {
      setError('Mínimo precisa ser um número inteiro.');
      return;
    }
    await run(async () => {
      await api('/api/stock', {
        method: 'POST',
        body: { name: form.name, quantity, min_quantity: minQuantity, unit: form.unit || 'un' },
      });
      setForm({
        name: '', quantity: '0',
        min_quantity: String(ctx.state.settings.default_stock_minimum), unit: 'un',
      });
      setAdding(false);
      await ctx.reload();
      ctx.toast('Item salvo no estoque.');
    }, 'stock-add');
  }

  return (
    <section>
      <BackHome go={ctx.go} />
      <h1 className="view-title">ESTOQUE</h1>
      <p className="view-sub">{lowCount ? `${lowCount} pra repor.` : 'Nada em falta.'}</p>

      <div className="search-row">
        <input className="input" type="search" enterKeyHint="search" autoComplete="off"
          autoCorrect="off" spellCheck={false} placeholder="Buscar no estoque…"
          aria-label="Buscar no estoque" value={search}
          onChange={(e) => { setSearch(e.target.value); setVisible(30); }} />
        {search && (
          <button type="button" className="btn" aria-label="Limpar busca"
            onClick={() => { setSearch(''); setVisible(30); }}>
            <X size={20} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="btn primary" onClick={() => setAdding(!adding)}>
          <Plus size={22} aria-hidden="true" /> Item
        </button>
      </div>
      <SearchSelect
        id="estoque-filtro"
        label="Mostrar"
        value={filterLabel}
        options={filterOptions}
        allowFreeText={false}
        recentKey="estoque-filtro"
        placeholder="Buscar filtro…"
        hint="Toque para trocar. Todos mostra o estoque inteiro."
        onChange={(value) => { setFilterLabel(value); setVisible(30); }}
      />
      {error && <p className="message error" role="alert">{error}</p>}

      {adding && (
        <form className="panel" onSubmit={add} aria-busy={busy}>
          <SearchSelect
            id="stock-name"
            label="Item *"
            value={form.name}
            options={nameOptions}
            required
            recentKey="item-estoque"
            placeholder="Buscar item ou digitar novo…"
            hint="Item novo também vale — é só digitar e usar o texto."
            onChange={(value, option, source) => {
              if (option?.id.startsWith('stock:')) {
                const existing = ctx.state.stock.find((item) => `stock:${item.id}` === option.id);
                if (existing) {
                  setStockFromList(true);
                  patch({
                    name: existing.name,
                    min_quantity: String(existing.min_quantity),
                    unit: existing.unit,
                  });
                  return;
                }
              }
              if (source === 'clear') {
                setStockFromList(false);
                patch({
                  name: '', unit: 'un',
                  min_quantity: String(ctx.state.settings.default_stock_minimum),
                });
                return;
              }
              if (source === 'free-text' && stockFromList) {
                setStockFromList(false);
                patch({
                  name: value, unit: 'un',
                  min_quantity: String(ctx.state.settings.default_stock_minimum),
                });
                return;
              }
              if (source === 'option') setStockFromList(false);
              patch({ name: value });
            }}
          />
          <div className="grid-2">
            <Field label="Quantidade a somar" htmlFor="stock-qty">
              <input id="stock-qty" className="input" type="text" inputMode="numeric" pattern="[0-9]*"
                enterKeyHint="next" value={form.quantity}
                onChange={(e) => patch({ quantity: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
            </Field>
            <Field label="Avisar quando chegar em" htmlFor="stock-min">
              <input id="stock-min" className="input" type="text" inputMode="numeric" pattern="[0-9]*"
                enterKeyHint="next" value={form.min_quantity}
                onChange={(e) => patch({ min_quantity: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
            </Field>
          </div>
          <SearchSelect
            id="stock-unit"
            label="Unidade"
            value={form.unit}
            options={UNIT_OPTIONS}
            recentKey="unidade-estoque"
            placeholder="Buscar unidade…"
            hint="Outra unidade? Digite e use o texto."
            autoCapitalize="none"
            onChange={(value) => patch({ unit: value })}
          />
          <button type="submit" className="btn primary block" disabled={busy || !form.name.trim()}>
            {busy && busyKey === 'stock-add' ? 'Salvando…' : 'Salvar item'}
          </button>
        </form>
      )}

      {items.length === 0 && (
        <div className="empty">
          <strong>{search || filter !== 'todos' ? 'Nada com essa busca/filtro' : 'Estoque vazio'}</strong>
          {search || filter !== 'todos'
            ? 'Limpe a busca ou troque “Mostrar”.'
            : 'Cadastre só o que gira todo dia — pastilha, óleo, vela…'}
          {(search || filter !== 'todos') && (
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn"
                onClick={() => { setSearch(''); setFilterLabel('Todos'); setVisible(30); }}>
                Ver todo o estoque
              </button>
            </div>
          )}
        </div>
      )}

      {items.slice(0, visible).map((item) => {
        const low = item.quantity <= item.min_quantity;
        const adjusting = busy && busyKey === `stock-${item.id}`;
        return (
          <div className="stock-row" key={item.id}>
            <div className="grow">
              <div className="name">{item.name} {item.is_example && <span className="chip example">Exemplo</span>}</div>
              <div className="muted small">
                mínimo {item.min_quantity} {item.unit}
                {low && <span className="chip warn" style={{ marginLeft: 8 }}>{item.quantity === 0 ? 'Acabou' : 'Repor'}</span>}
              </div>
            </div>
            <button type="button" className="qty-btn" disabled={busy || item.quantity === 0}
              aria-label={`Tirar 1 de ${item.name}`} onClick={() => adjust(item.id, -1, item.name)}>
              <Minus size={22} aria-hidden="true" />
            </button>
            <span className="qty-value" aria-label={`${item.quantity} em estoque`}>
              {adjusting ? '…' : item.quantity}
            </span>
            <button type="button" className="qty-btn" disabled={busy}
              aria-label={`Adicionar 1 em ${item.name}`} onClick={() => adjust(item.id, 1, item.name)}>
              <Plus size={22} aria-hidden="true" />
            </button>
            <details className="more-options" style={{ marginTop: 0 }}>
              <summary aria-label={`Mais opções de ${item.name}`}>Mais</summary>
              <button type="button" className="btn small-btn danger" disabled={busy}
                onClick={() => setConfirmDelete(item.id)}>
                <Trash2 size={18} aria-hidden="true" /> Excluir item
              </button>
            </details>
          </div>
        );
      })}
      {items.length > visible && (
        <button type="button" className="btn block load-more" onClick={() => setVisible((n) => n + 30)}>
          Mostrar mais itens ({items.length - visible} restantes)
        </button>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Excluir do estoque?"
          description="O item sai da lista. Dá para cadastrar de novo depois."
          confirmLabel="Excluir item"
          busy={busy}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const id = confirmDelete;
            setConfirmDelete(null);
            void run(async () => {
              await api(`/api/stock/${id}`, { method: 'DELETE' });
              await ctx.reload();
              ctx.toast('Item excluído.');
            }, `stock-delete-${id}`);
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ caixa + fidelidade */
export function CaixaView({ ctx }: { ctx: PanelCtx }) {
  const { busy, busyKey, error, run } = useBusyAction();
  const [search, setSearch] = useState('');
  const [visibleReceivable, setVisibleReceivable] = useState(20);
  const [visibleLoyalty, setVisibleLoyalty] = useState(20);
  const [confirmRedeem, setConfirmRedeem] = useState<string | null>(null);
  const settings = ctx.state.settings;
  const today = todayInSaoPaulo();
  const query = normalizeSearch(search);

  const receivableAll = ctx.state.orders.filter((o) => !o.is_example)
    .map((o) => ({ order: o, totals: orderTotals(o.items, o.paid_cents) }))
    .filter(({ totals }) => totals.balanceCents > 0);
  const receivableTotal = receivableAll.reduce((sum, r) => sum + r.totals.balanceCents, 0);
  const receivable = receivableAll.filter(({ order }) =>
    !query || normalizeSearch(`${order.customer_name} ${order.model || ''} ${order.plate || ''}`).includes(query));

  const recentPayments = ctx.state.orders.filter((o) => !o.is_example)
    .flatMap((o) => o.payments.map((p) => ({ ...p, customer: o.customer_name, orderId: o.id })))
    .filter((p) => !query || normalizeSearch(`${p.customer} ${p.method}`).includes(query))
    .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
    .slice(0, 15);

  const loyalty = ctx.state.loyalty.filter((account) =>
    !query || normalizeSearch(account.customer_name).includes(query));

  async function adjustLoyalty(accountId: string, customerName: string, delta: number) {
    await run(async () => {
      await api('/api/loyalty', { method: 'POST', body: { action: 'adjust', account_id: accountId, delta } });
      await ctx.reload();
      ctx.toast(delta > 0 ? `+1 carimbo para ${customerName}.` : `-1 carimbo de ${customerName}.`);
    }, `loyalty-${accountId}`);
  }

  return (
    <section>
      <BackHome go={ctx.go} />
      <h1 className="view-title">CAIXA E FIDELIDADE</h1>
      <div className="search-row">
        <input className="input" type="search" enterKeyHint="search" autoComplete="off"
          autoCorrect="off" spellCheck={false} aria-label="Buscar cliente no caixa e na fidelidade"
          placeholder="Buscar cliente…" value={search}
          onChange={(e) => { setSearch(e.target.value); setVisibleReceivable(20); setVisibleLoyalty(20); }} />
        {search && (
          <button type="button" className="btn" aria-label="Limpar busca"
            onClick={() => { setSearch(''); setVisibleReceivable(20); setVisibleLoyalty(20); }}>
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      {error && <p className="message error" role="alert">{error}</p>}

      <div className="grid-2">
        <div className="panel">
          <div className="muted">Caixa de hoje ({today.split('-').reverse().join('/')})</div>
          <div className="big-number">{formatBRL(ctx.state.cashTodayCents)}</div>
          <div className="muted small">
            {ctx.state.cashTodayCount} {ctx.state.cashTodayCount === 1 ? 'pagamento' : 'pagamentos'}
          </div>
        </div>
        <div className="panel">
          <div className="muted">A receber</div>
          <div className="big-number">{formatBRL(receivableTotal)}</div>
          <div className="muted small">{receivableAll.length} OS em aberto</div>
        </div>
      </div>

      {receivable.length > 0 && (
        <div className="panel">
          <h2>A receber</h2>
          {receivable.slice(0, visibleReceivable).map(({ order, totals }) => (
            <button key={order.id} type="button" className="order-row" style={{ marginBottom: 8 }}
              onClick={() => ctx.go('motos', order.id)}>
              <span className="row-top">
                <span>
                  <span className="customer">{order.customer_name}</span>
                  <span className="meta" style={{ display: 'block' }}>
                    {[vehicleLabel(order), order.plate].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <strong>{formatBRL(totals.balanceCents)}</strong>
              </span>
            </button>
          ))}
          {receivable.length > visibleReceivable && (
            <button type="button" className="btn block load-more"
              onClick={() => setVisibleReceivable((n) => n + 20)}>
              Mostrar mais ({receivable.length - visibleReceivable} restantes)
            </button>
          )}
        </div>
      )}

      {recentPayments.length > 0 && (
        <details className="panel">
          <summary><h2 style={{ display: 'inline' }}>Pagamentos recentes</h2></summary>
          <div style={{ marginTop: 12 }}>
            {recentPayments.map((p) => (
              <button key={p.id} type="button" className="order-row" style={{ marginBottom: 8 }}
                onClick={() => ctx.go('motos', p.orderId)}>
                <span className="row-top">
                  <span>{p.customer} · {p.method === 'pix' ? 'Pix' : p.method}</span>
                  <span><strong>{formatBRL(p.amount_cents)}</strong>{' '}
                    <span className="muted small">{formatDateTime(p.paid_at)}</span></span>
                </span>
              </button>
            ))}
          </div>
        </details>
      )}

      <div className="panel">
        <h2>Fidelidade — {settings.loyalty_goal} serviços = {settings.loyalty_reward}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Carimbo automático quando a OS {settings.loyalty_stamp_on === 'ready' ? 'fica pronta' : 'é entregue/paga'}.
        </p>
        {loyalty.length === 0 && (
          <>
            <p className="muted">{search ? 'Nenhum cliente com essa busca.' : 'Nenhum carimbo ainda.'}</p>
            {search && (
              <button type="button" className="btn small-btn ghost" onClick={() => setSearch('')}>
                Ver todos os clientes
              </button>
            )}
          </>
        )}
        {loyalty.slice(0, visibleLoyalty).map((account) => {
          const progress = loyaltyProgress(account.stamps, settings.loyalty_goal);
          const adjusting = busy && busyKey === `loyalty-${account.id}`;
          return (
            <div key={account.id} className="item-row">
              <div className="item-top">
                <span className="item-desc">{account.customer_name}</span>
                <span className={`chip ${progress.readyToRedeem ? 'ok' : ''}`}>
                  {progress.inCard}/{progress.goal}
                </span>
              </div>
              <div className="progress-track" aria-label={`${progress.inCard} de ${progress.goal} carimbos`}>
                <span style={{ width: `${Math.min(100, (progress.inCard / progress.goal) * 100)}%` }} />
              </div>
              <div className="muted small">
                {progress.readyToRedeem
                  ? `Completou! Pode resgatar: ${settings.loyalty_reward}.`
                  : `Faltam ${progress.remaining} para ${settings.loyalty_reward}.`}
                {account.total_redeemed > 0 ? ` Já resgatou ${account.total_redeemed}×.` : ''}
              </div>
              {progress.readyToRedeem && (
                <div className="btn-row">
                  <button type="button" className="btn small-btn primary" disabled={busy}
                    onClick={() => setConfirmRedeem(account.id)}>
                    Resgatar {settings.loyalty_reward}
                  </button>
                </div>
              )}
              <details className="more-options">
                <summary>Ajuste manual</summary>
                <div className="btn-row">
                  <button type="button" className="btn small-btn ghost" disabled={busy}
                    onClick={() => adjustLoyalty(account.id, account.customer_name, 1)}>
                    {adjusting ? 'Salvando…' : '+1 manual'}
                  </button>
                  <button type="button" className="btn small-btn ghost" disabled={busy || account.stamps === 0}
                    onClick={() => adjustLoyalty(account.id, account.customer_name, -1)}>
                    -1 manual
                  </button>
                </div>
              </details>
            </div>
          );
        })}
        {loyalty.length > visibleLoyalty && (
          <button type="button" className="btn block load-more" onClick={() => setVisibleLoyalty((n) => n + 20)}>
            Mostrar mais clientes ({loyalty.length - visibleLoyalty} restantes)
          </button>
        )}
      </div>

      {confirmRedeem && (
        <ConfirmDialog
          title={`Resgatar ${settings.loyalty_reward}?`}
          description={`Serão usados ${settings.loyalty_goal} carimbos. O resgate fica registrado.`}
          confirmLabel="Confirmar resgate"
          busy={busy}
          onCancel={() => setConfirmRedeem(null)}
          onConfirm={() => {
            const id = confirmRedeem;
            setConfirmRedeem(null);
            void run(async () => {
              await api('/api/loyalty', { method: 'POST', body: { action: 'redeem', account_id: id } });
              await ctx.reload();
              ctx.toast('Resgate registrado.');
            }, `redeem-${id}`);
          }}
        />
      )}
    </section>
  );
}
