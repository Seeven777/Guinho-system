'use client';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Download, LogOut, Plus, Trash2, Volume2, X } from 'lucide-react';
import {
  COMMON_COMPLAINTS, COMMON_STOCK_ITEMS, centsToInput, computeAlerts, formatBRL,
  formatDateTime, normalizeSearch, orderTotals, parseMoneyToCents, spokenSummary,
  type SearchOption,
} from '@/lib/pure';
import { authClient } from '@/lib/auth/client';
import { BackHome, ConfirmDialog, Field, api, copyToClipboard, useBusyAction, type PanelCtx } from './ui';
import { SearchSelect } from './search-select';
import { clearOrderTokens } from './orders';

type InviteData = {
  profiles: { auth_user_id: string; full_name: string; email: string; role: string; is_active: boolean }[];
  invitations: {
    id: string; email: string; full_name: string; role: string;
    expires_at: string; accepted_at: string | null; revoked_at: string | null;
  }[];
};

export function speakSummary(ctx: PanelCtx) {
  const alerts = ctx.state.settings.alerts_enabled ? computeAlerts(
    ctx.state.orders.filter((o) => !o.is_example).map((o) => {
      const totals = orderTotals(o.items, o.paid_cents);
      return {
        id: o.id, customer_name: o.customer_name, model: o.model, status: o.status,
        due_date: o.due_date, due_at: o.due_at, status_changed_at: o.status_changed_at,
        pending_items: totals.pendingCount, balance_cents: totals.balanceCents,
      };
    }),
    ctx.state.stock.filter((s) => !s.is_example),
  ) : [];
  const open = ctx.state.orders.filter((o) => !o.is_example && o.status !== 'entregue_paga').length;
  const text = spokenSummary(alerts, open);
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
  }
  return text;
}

export function AjustesView({ ctx }: { ctx: PanelCtx }) {
  const router = useRouter();
  const { busy, error, run } = useBusyAction();
  const isAdmin = ctx.state.profile.role === 'admin';
  const settings = ctx.state.settings;
  const [panelMode, setPanelMode] = useState(
    () => typeof document !== 'undefined' && document.body.classList.contains('panel-mode'),
  );
  const [confirmExamples, setConfirmExamples] = useState<'load' | 'clear' | null>(null);
  const [spoken, setSpoken] = useState('');

  const [form, setForm] = useState({
    workshop_name: settings.workshop_name,
    whatsapp: settings.whatsapp || '',
    pix_key: settings.pix_key || '',
    pix_receiver_name: settings.pix_receiver_name || '',
    address: settings.address,
    maps_url: settings.maps_url,
    hours_text: settings.hours_text,
    loyalty_goal: String(settings.loyalty_goal),
    loyalty_reward: settings.loyalty_reward,
    loyalty_stamp_on: settings.loyalty_stamp_on,
    alerts_enabled: settings.alerts_enabled,
    default_stock_minimum: String(settings.default_stock_minimum),
  });
  const set = (k: keyof typeof form, value: string | boolean) =>
    setForm((prev) => ({ ...prev, [k]: value }));

  function togglePanelMode(on: boolean) {
    setPanelMode(on);
    document.body.classList.toggle('panel-mode', on);
    localStorage.setItem('guinho-panel-mode', on ? '1' : '0');
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault();
    const goal = Number(form.loyalty_goal);
    const stockMinimum = Number(form.default_stock_minimum);
    if (!Number.isInteger(goal) || goal < 2 || goal > 50) {
      ctx.toast('Carimbos para ganhar: use um número de 2 a 50.');
      return;
    }
    if (!Number.isInteger(stockMinimum) || stockMinimum < 0 || stockMinimum > 1000) {
      ctx.toast('Estoque mínimo padrão: use um número de 0 a 1000.');
      return;
    }
    await run(async () => {
      await api('/api/settings', {
        method: 'PATCH',
        body: {
          ...form,
          loyalty_goal: goal,
          default_stock_minimum: stockMinimum,
        },
      });
      await ctx.reload();
      ctx.toast('Ajustes salvos.');
    });
  }

  const hasExamples = ctx.state.orders.some((o) => o.is_example) || ctx.state.stock.some((s) => s.is_example);

  return (
    <section>
      <BackHome go={ctx.go} />
      <h1 className="view-title">AJUSTES</h1>
      <p className="view-sub">
        {ctx.state.profile.name} · {ctx.state.profile.email} · {isAdmin ? 'admin' : 'operador'}
      </p>
      {error && <p className="message error" role="alert">{error}</p>}

      <div className="panel">
        <h2>Uso na correria</h2>
        <div className="switch-row">
          <span>
            <strong>Modo painel (letra grande)</strong>
            <span className="muted small" style={{ display: 'block' }}>Pra enxergar de longe, no suporte ou no painel.</span>
          </span>
          <input type="checkbox" checked={panelMode} aria-label="Modo painel, letra grande"
            onChange={(e) => togglePanelMode(e.target.checked)} />
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => setSpoken(speakSummary(ctx))}>
            <Volume2 size={20} aria-hidden="true" /> Ouvir resumo do dia
          </button>
        </div>
        {spoken && <p className="message info" role="status">{spoken}</p>}
      </div>

      <details className="panel" open={!settings.pix_key || !settings.whatsapp}>
        <summary><h2 style={{ display: 'inline' }}>Oficina, Pix e fidelidade</h2></summary>
      <form onSubmit={saveSettings} aria-busy={busy} style={{ marginTop: 14 }}>
        {!isAdmin && <p className="muted">Só o admin altera estes ajustes. Você pode consultar.</p>}
        <fieldset disabled={!isAdmin || busy} style={{ border: 0, margin: 0, padding: 0 }}>
          <Field label="Nome da oficina" htmlFor="set-name">
            <input id="set-name" className="input" value={form.workshop_name}
              onChange={(e) => set('workshop_name', e.target.value)} />
          </Field>
          <div className="grid-2">
            <Field label="WhatsApp da oficina" htmlFor="set-whats" hint="Aparece pro cliente chamar. Vazio = não mostra.">
              <input id="set-whats" className="input" type="tel" inputMode="tel" autoComplete="tel" value={form.whatsapp}
                onChange={(e) => set('whatsapp', e.target.value)} placeholder="(11) 99999-9999" />
            </Field>
            <Field label="Horário de funcionamento" htmlFor="set-hours">
              <input id="set-hours" className="input" value={form.hours_text}
                onChange={(e) => set('hours_text', e.target.value)} />
            </Field>
          </div>
          <Field label="Endereço" htmlFor="set-address">
            <input id="set-address" className="input" value={form.address}
              onChange={(e) => set('address', e.target.value)} />
          </Field>
          <Field label="Link do Google Maps" htmlFor="set-maps">
            <input id="set-maps" className="input" type="url" inputMode="url" autoComplete="off" autoCorrect="off" spellCheck={false} value={form.maps_url}
              onChange={(e) => set('maps_url', e.target.value)} />
          </Field>

          <h3>Pix (mostrado ao cliente)</h3>
          <div className="grid-2">
            <Field label="Chave Pix" htmlFor="set-pix" hint="Vazio = cliente não vê Pix.">
              <input id="set-pix" className="input" autoComplete="off" autoCorrect="off" spellCheck={false} value={form.pix_key}
                onChange={(e) => set('pix_key', e.target.value)} placeholder="CPF, telefone, e-mail ou aleatória" />
            </Field>
            <Field label="Nome do recebedor" htmlFor="set-pix-name">
              <input id="set-pix-name" className="input" value={form.pix_receiver_name}
                onChange={(e) => set('pix_receiver_name', e.target.value)} />
            </Field>
          </div>

          <h3>Fidelidade e avisos</h3>
          <div className="grid-2">
            <Field label="Carimbos para ganhar" htmlFor="set-goal">
              <input id="set-goal" className="input" type="text" inputMode="numeric" pattern="[0-9]*"
                value={form.loyalty_goal}
                onChange={(e) => set('loyalty_goal', e.target.value.replace(/\D/g, '').slice(0, 2))} />
            </Field>
            <Field label="Recompensa" htmlFor="set-reward">
              <input id="set-reward" className="input" value={form.loyalty_reward}
                onChange={(e) => set('loyalty_reward', e.target.value)} />
            </Field>
            <SearchSelect
              id="set-stamp-on"
              label="Carimbo quando…"
              value={form.loyalty_stamp_on === 'ready' ? 'Moto pronta' : 'OS entregue/paga'}
              options={[
                { id: 'paid', label: 'OS entregue/paga', weight: 70 },
                { id: 'ready', label: 'Moto pronta', weight: 60 },
              ]}
              allowFreeText={false}
              placeholder="Buscar momento…"
              hint="Toque para trocar quando o carimbo entra."
              onChange={(_value, option) => option && set('loyalty_stamp_on', option.id)}
            />
            <Field label="Estoque mínimo padrão" htmlFor="set-stock-min">
              <input id="set-stock-min" className="input" type="text" inputMode="numeric" pattern="[0-9]*"
                value={form.default_stock_minimum}
                onChange={(e) => set('default_stock_minimum', e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </Field>
          </div>
          <div className="switch-row">
            <span><strong>Avisos no sino</strong>
              <span className="muted small" style={{ display: 'block' }}>Atrasadas, aprovações, peças, prontas, estoque e a receber.</span>
            </span>
            <input type="checkbox" checked={form.alerts_enabled} aria-label="Avisos no sino"
              onChange={(e) => set('alerts_enabled', e.target.checked)} />
          </div>
          {isAdmin && (
            <button type="submit" className="btn primary block" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar ajustes'}
            </button>
          )}
        </fieldset>
      </form>
      </details>

      <CatalogPanel ctx={ctx} />
      {isAdmin && <InvitationsPanel ctx={ctx} />}

      {isAdmin && (
        <details className="panel">
          <summary><h2 style={{ display: 'inline' }}>Backup e exemplos</h2></summary>
          <div style={{ marginTop: 14 }}>
          <div className="btn-row" style={{ marginTop: 0 }}>
            <a className="btn" href="/api/export?format=json" download>
              <Download size={20} aria-hidden="true" /> Backup JSON
            </a>
            <a className="btn" href="/api/export?format=csv" download>
              <Download size={20} aria-hidden="true" /> OS em CSV
            </a>
          </div>
          <hr className="divider" />
          <p className="muted" style={{ marginTop: 0 }}>
            Exemplos servem para testar o sistema sem sujar os dados reais. Ficam marcados como “Exemplo”.
          </p>
          <div className="btn-row">
            {!hasExamples ? (
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirmExamples('load')}>
                Carregar exemplos
              </button>
            ) : (
              <button type="button" className="btn danger" disabled={busy} onClick={() => setConfirmExamples('clear')}>
                <Trash2 size={18} aria-hidden="true" /> Apagar exemplos
              </button>
            )}
          </div>
          </div>
        </details>
      )}

      <div className="panel">
        <h2>Conta</h2>
        <button type="button" className="btn danger" onClick={async () => {
          clearOrderTokens();
          await authClient.signOut().catch(() => undefined);
          router.replace('/login');
        }}>
          <LogOut size={20} aria-hidden="true" /> Sair
        </button>
      </div>

      {confirmExamples && (
        <ConfirmDialog
          title={confirmExamples === 'load' ? 'Carregar exemplos?' : 'Apagar os exemplos?'}
          description={
            confirmExamples === 'load'
              ? 'Entram 3 OS e 2 itens de estoque marcados como exemplo. Dá para apagar depois aqui mesmo.'
              : 'Todas as OS e itens de estoque marcados como exemplo serão apagados. Dados reais não são tocados.'
          }
          confirmLabel={confirmExamples === 'load' ? 'Carregar exemplos' : 'Apagar exemplos'}
          busy={busy}
          onCancel={() => setConfirmExamples(null)}
          onConfirm={() => {
            const action = confirmExamples;
            setConfirmExamples(null);
            void run(async () => {
              await api('/api/examples', { method: action === 'load' ? 'POST' : 'DELETE' });
              await ctx.reload();
              ctx.toast(action === 'load' ? 'Exemplos carregados.' : 'Exemplos apagados.');
            });
          }}
        />
      )}
    </section>
  );
}


/* ------------------------------------------------------------------ catálogo */
function CatalogPanel({ ctx }: { ctx: PanelCtx }) {
  const { busy, busyKey, error, setError, run } = useBusyAction();
  const [search, setSearch] = useState('');
  const [visible, setVisible] = useState(20);
  const [form, setForm] = useState({ name: '', kind: 'servico', price: '' });
  const [editingPrice, setEditingPrice] = useState<{ id: string; price: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [catalogFromList, setCatalogFromList] = useState(false);
  const patch = (partial: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...partial }));

  const filtered = useMemo(() => {
    const query = normalizeSearch(search);
    return ctx.state.catalog.filter((item) =>
      !query || normalizeSearch(`${item.name} ${item.kind}`).includes(query));
  }, [ctx.state.catalog, search]);

  const nameOptions = useMemo<SearchOption[]>(() => [
    ...ctx.state.catalog.map((item) => ({
      id: `catalog:${item.id}`,
      dedupeKey: `catalog:${item.id}`,
      label: item.name,
      detail: `${item.kind === 'peca' ? 'Peça' : 'Serviço'}${item.default_price_cents !== null ? ` · ${formatBRL(item.default_price_cents)}` : ''}`,
      weight: 70,
    })),
    ...ctx.state.stock.map((item) => ({
      id: `stock:${item.id}`, dedupeKey: `stock:${item.id}`,
      label: item.name, detail: 'Do estoque', weight: 50,
    })),
    ...COMMON_COMPLAINTS.map((label) => ({
      id: `common-service:${normalizeSearch(label)}`, label, detail: 'Serviço comum', weight: 20,
    })),
    ...COMMON_STOCK_ITEMS.map((label) => ({
      id: `common-stock:${normalizeSearch(label)}`, label, detail: 'Peça comum', weight: 18,
    })),
  ], [ctx.state.catalog, ctx.state.stock]);

  const kindOptions: SearchOption[] = [
    { id: 'servico', label: 'Serviço', weight: 70 },
    { id: 'peca', label: 'Peça', weight: 65 },
  ];

  async function add(e: FormEvent) {
    e.preventDefault();
    const cents = form.price ? parseMoneyToCents(form.price) : null;
    if (form.price && cents === null) { setError('Confira o preço. Ex.: 120 ou 120,50.'); return; }
    await run(async () => {
      await api('/api/catalog', {
        method: 'POST',
        body: { name: form.name, kind: form.kind, default_price_cents: cents },
      });
      setForm({ name: '', kind: 'servico', price: '' });
      setCatalogFromList(false);
      await ctx.reload();
      ctx.toast('Atalho salvo.');
    }, 'catalog-add');
  }

  async function savePrice(itemId: string) {
    if (!editingPrice) return;
    const cents = editingPrice.price.trim() ? parseMoneyToCents(editingPrice.price) : null;
    if (editingPrice.price.trim() && cents === null) {
      setError('Confira o preço. Ex.: 120 ou 120,50.');
      return;
    }
    await run(async () => {
      await api(`/api/catalog/${itemId}`, { method: 'PATCH', body: { default_price_cents: cents } });
      setEditingPrice(null);
      await ctx.reload();
      ctx.toast('Preço atualizado.');
    }, `catalog-price-${itemId}`);
  }

  return (
    <details className="panel">
      <summary><h2 style={{ display: 'inline' }}>Serviços e preços</h2></summary>
      <div style={{ marginTop: 14 }}>
        <p className="muted" style={{ marginTop: 0 }}>Atalhos do orçamento. Preço é opcional.</p>
        <div className="search-row">
          <input className="input" type="search" enterKeyHint="search" autoComplete="off"
            autoCorrect="off" spellCheck={false} aria-label="Buscar serviço ou peça"
            placeholder="Buscar atalho…" value={search}
            onChange={(e) => { setSearch(e.target.value); setVisible(20); }} />
          {search && (
            <button type="button" className="btn" aria-label="Limpar busca"
              onClick={() => { setSearch(''); setVisible(20); }}>
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        {error && <p className="message error" role="alert">{error}</p>}
        {filtered.length === 0 && (
          <>
            <p className="muted">{search ? 'Nada com essa busca.' : 'Nenhum atalho ainda.'}</p>
            {search && (
              <button type="button" className="btn small-btn ghost"
                onClick={() => { setSearch(''); setVisible(20); }}>
                Ver todos os atalhos
              </button>
            )}
          </>
        )}
        {filtered.slice(0, visible).map((item) => (
          <div key={item.id} className="item-row">
            <div className="item-top">
              <span className="item-desc">{item.name}</span>
              <strong>{item.default_price_cents !== null ? formatBRL(item.default_price_cents) : 'sem preço'}</strong>
            </div>
            <div className="item-meta">{item.kind === 'peca' ? 'Peça' : 'Serviço'}{item.is_active ? '' : ' · desativado'}</div>
            {editingPrice?.id === item.id ? (
              <form
                style={{ marginTop: 10 }}
                onSubmit={(e) => { e.preventDefault(); void savePrice(item.id); }}
              >
                <Field label="Preço padrão (R$)" htmlFor={`cat-price-${item.id}`} hint="Vazio = sem preço.">
                  <input id={`cat-price-${item.id}`} className="input" inputMode="decimal" enterKeyHint="done"
                    value={editingPrice.price}
                    onChange={(e) => setEditingPrice({ id: item.id, price: e.target.value })}
                    placeholder="0,00" />
                </Field>
                <div className="btn-row">
                  <button type="submit" className="btn small-btn primary" disabled={busy}>
                    {busy && busyKey === `catalog-price-${item.id}` ? 'Salvando…' : 'Salvar preço'}
                  </button>
                  <button type="button" className="btn small-btn ghost" disabled={busy}
                    onClick={() => setEditingPrice(null)}>
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <details className="more-options">
                <summary>Mais opções</summary>
                <div className="btn-row">
                  <button type="button" className="btn small-btn ghost" disabled={busy}
                    onClick={() => setEditingPrice({
                      id: item.id,
                      price: item.default_price_cents !== null ? centsToInput(item.default_price_cents) : '',
                    })}>
                    Editar preço
                  </button>
                  <button type="button" className="btn small-btn ghost" disabled={busy}
                    onClick={() => run(async () => {
                      await api(`/api/catalog/${item.id}`, { method: 'PATCH', body: { is_active: !item.is_active } });
                      await ctx.reload();
                    }, `catalog-toggle-${item.id}`)}>
                    {item.is_active ? 'Desativar' : 'Ativar'}
                  </button>
                  <button type="button" className="btn small-btn ghost" disabled={busy}
                    aria-label={`Excluir ${item.name}`} onClick={() => setConfirmDelete(item.id)}>
                    <Trash2 size={16} aria-hidden="true" /> Excluir
                  </button>
                </div>
              </details>
            )}
          </div>
        ))}
        {filtered.length > visible && (
          <button type="button" className="btn block load-more" onClick={() => setVisible((n) => n + 20)}>
            Mostrar mais ({filtered.length - visible} restantes)
          </button>
        )}

        <form onSubmit={add} style={{ marginTop: 14 }} aria-busy={busy}>
          <SearchSelect
            id="cat-name"
            label="Novo serviço/peça *"
            value={form.name}
            options={nameOptions}
            required
            recentKey="catalogo"
            placeholder="Buscar ou digitar novo…"
            hint="Nome novo também vale. Existente atualiza tipo e preço."
            onChange={(value, option, source) => {
              if (option?.id.startsWith('catalog:')) {
                const existing = ctx.state.catalog.find((item) => `catalog:${item.id}` === option.id);
                if (existing) {
                  setCatalogFromList(true);
                  patch({
                    name: existing.name,
                    kind: existing.kind,
                    price: existing.default_price_cents !== null
                      ? centsToInput(existing.default_price_cents)
                      : '',
                  });
                  return;
                }
              }
              if (option?.id.startsWith('stock:')) {
                setCatalogFromList(true);
                patch({ name: option.label, kind: 'peca', price: '' });
                return;
              }
              if (source === 'clear') {
                setCatalogFromList(false);
                patch({ name: '', kind: 'servico', price: '' });
                return;
              }
              if (source === 'free-text' && catalogFromList) {
                setCatalogFromList(false);
                patch({ name: value, kind: 'servico', price: '' });
                return;
              }
              if (source === 'option') setCatalogFromList(false);
              patch({ name: value });
            }}
          />
          <div className="grid-2">
            <SearchSelect
              id="cat-kind"
              label="Tipo"
              value={kindOptions.find((o) => o.id === form.kind)?.label || 'Serviço'}
              options={kindOptions}
              allowFreeText={false}
              placeholder="Buscar tipo…"
              onChange={(_value, option) => option && patch({ kind: option.id })}
            />
            <Field label="Preço padrão (opcional)" htmlFor="cat-price">
              <input id="cat-price" className="input" inputMode="decimal" enterKeyHint="done"
                value={form.price} onChange={(e) => patch({ price: e.target.value })}
                placeholder="0,00" />
            </Field>
          </div>
          <button type="submit" className="btn primary" disabled={busy || !form.name.trim()}>
            <Plus size={20} aria-hidden="true" />
            {busy && busyKey === 'catalog-add' ? 'Salvando…' : 'Adicionar atalho'}
          </button>
        </form>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="Excluir este atalho?"
          description="Ele sai dos atalhos do orçamento. OS antigas não mudam."
          confirmLabel="Excluir atalho"
          busy={busy}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const id = confirmDelete;
            setConfirmDelete(null);
            void run(async () => {
              await api(`/api/catalog/${id}`, { method: 'DELETE' });
              await ctx.reload();
              ctx.toast('Atalho excluído.');
            }, `catalog-delete-${id}`);
          }}
        />
      )}
    </details>
  );
}

/* ------------------------------------------------------------------ convites */
function InvitationsPanel({ ctx }: { ctx: PanelCtx }) {
  const { busy, busyKey, error, run } = useBusyAction();
  const [data, setData] = useState<InviteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ full_name: '', email: '', role: 'operator' });
  const [inviteUrl, setInviteUrl] = useState('');
  const patch = (partial: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...partial }));

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setData(await api<InviteData>('/api/invitations'));
    } catch (e) {
      setData(null);
      setLoadError(e instanceof Error ? e.message : 'Não consegui carregar os acessos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Busca inicial dos acessos (sistema externo: API).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const res = await api<{ invite_url: string }>('/api/invitations', { method: 'POST', body: form });
      setInviteUrl(res.invite_url);
      setForm({ full_name: '', email: '', role: 'operator' });
      await load();
      ctx.toast('Convite criado. Copie o link e mande para a pessoa.');
    }, 'invite-create');
  }

  const query = normalizeSearch(search);
  const profiles = (data?.profiles || []).filter((p) =>
    !query || normalizeSearch(`${p.full_name} ${p.email} ${p.role}`).includes(query));
  const pending = (data?.invitations || [])
    .filter((i) => !i.accepted_at && !i.revoked_at)
    .filter((i) => !query || normalizeSearch(`${i.full_name} ${i.email} ${i.role}`).includes(query));
  const roleOptions: SearchOption[] = [
    { id: 'operator', label: 'Operador', detail: 'Usa a oficina no dia a dia', weight: 80 },
    { id: 'admin', label: 'Admin', detail: 'Também muda ajustes e acessos', weight: 60 },
  ];

  return (
    <details className="panel">
      <summary><h2 style={{ display: 'inline' }}>Acessos da equipe</h2></summary>
      <div style={{ marginTop: 14 }}>
        <p className="muted" style={{ marginTop: 0 }}>
          A pessoa cria a própria senha e confirma o código do e-mail dela. O link vale 7 dias e aparece uma vez.
        </p>
        <div className="search-row">
          <input className="input" type="search" enterKeyHint="search" autoComplete="off"
            autoCorrect="off" spellCheck={false} aria-label="Buscar acesso ou convite"
            placeholder="Buscar pessoa…" value={search}
            onChange={(e) => setSearch(e.target.value)} />
          {search && (
            <button type="button" className="btn" aria-label="Limpar busca" onClick={() => setSearch('')}>
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        {error && <p className="message error" role="alert">{error}</p>}
        {loading && <p className="muted" aria-busy="true">Carregando acessos…</p>}
        {loadError && (
          <div className="message error" role="alert">
            {loadError}{' '}
            <button type="button" className="btn small-btn" onClick={() => void load()}>Tentar de novo</button>
          </div>
        )}

        {profiles.length > 0 && (
          <>
            <h3>Quem já acessa</h3>
            {profiles.slice(0, 20).map((p) => (
              <div key={p.auth_user_id} className="item-row">
                <div className="item-top">
                  <span className="item-desc">{p.full_name}</span>
                  <span className={`chip ${p.is_active ? 'ok' : 'danger'}`}>{p.is_active ? 'Ativo' : 'Desativado'}</span>
                </div>
                <div className="item-meta">{p.email} · {p.role === 'admin' ? 'admin' : 'operador'}</div>
                {p.auth_user_id !== ctx.state.profile.id && (
                  <details className="more-options">
                    <summary>Mais opções</summary>
                    <button type="button" className="btn small-btn ghost" disabled={busy}
                      onClick={() => run(async () => {
                        await api('/api/invitations', {
                          method: 'PATCH',
                          body: { action: 'set_profile_active', auth_user_id: p.auth_user_id, is_active: !p.is_active },
                        });
                        await load();
                        ctx.toast(p.is_active ? 'Acesso desativado.' : 'Acesso reativado.');
                      }, `profile-${p.auth_user_id}`)}>
                      {p.is_active ? 'Desativar acesso' : 'Reativar acesso'}
                    </button>
                  </details>
                )}
              </div>
            ))}
          </>
        )}

        <form onSubmit={create} style={{ marginTop: 14 }} aria-busy={busy}>
          <div className="grid-2">
            <Field label="Nome de quem vai entrar" htmlFor="inv-name">
              <input id="inv-name" className="input" required autoComplete="name" autoCapitalize="words"
                enterKeyHint="next" value={form.full_name}
                onChange={(e) => patch({ full_name: e.target.value })} placeholder="Ex.: Guinho" />
            </Field>
            <Field label="E-mail da pessoa" htmlFor="inv-email">
              <input id="inv-email" className="input" type="email" required autoComplete="email"
                autoCorrect="off" spellCheck={false} enterKeyHint="next" value={form.email}
                onChange={(e) => patch({ email: e.target.value })} placeholder="pessoa@exemplo.com" />
            </Field>
          </div>
          <SearchSelect
            id="inv-role"
            label="Perfil"
            value={roleOptions.find((o) => o.id === form.role)?.label || 'Operador'}
            options={roleOptions}
            allowFreeText={false}
            placeholder="Buscar perfil…"
            hint="Errado? Revogue o convite e gere outro com o perfil certo."
            onChange={(_value, option) => option && patch({ role: option.id })}
          />
          <button type="submit" className="btn primary" disabled={busy}>
            <Plus size={20} aria-hidden="true" />
            {busy && busyKey === 'invite-create' ? 'Gerando…' : 'Gerar convite'}
          </button>
        </form>

        {inviteUrl && (
          <div style={{ marginTop: 14 }}>
            <p className="message success" role="status">
              Link do convite (copie agora, ele não aparece de novo):
            </p>
            <div className="code-box" style={{ fontSize: '.85rem', letterSpacing: 0 }}>{inviteUrl}</div>
            <button type="button" className="btn blue block" onClick={async () => {
              ctx.toast(await copyToClipboard(inviteUrl) ? 'Link copiado!' : 'Não consegui copiar.');
            }}>
              <Copy size={18} aria-hidden="true" /> Copiar link do convite
            </button>
          </div>
        )}

        {pending.length > 0 && (
          <>
            <h3>Convites aguardando</h3>
            {pending.slice(0, 20).map((inv) => (
              <div key={inv.id} className="item-row">
                <div className="item-top">
                  <span className="item-desc">{inv.full_name}</span>
                  <span className="muted small">vence {formatDateTime(inv.expires_at)}</span>
                </div>
                <div className="item-meta">{inv.email} · {inv.role === 'admin' ? 'admin' : 'operador'}</div>
                <details className="more-options">
                  <summary>Mais opções</summary>
                  <button type="button" className="btn small-btn ghost" disabled={busy}
                    onClick={() => run(async () => {
                      await api('/api/invitations', { method: 'PATCH', body: { action: 'revoke_invite', id: inv.id } });
                      await load();
                      ctx.toast('Convite revogado.');
                    }, `invite-revoke-${inv.id}`)}>
                    Revogar convite
                  </button>
                </details>
              </div>
            ))}
          </>
        )}
        {!loading && !loadError && search && profiles.length === 0 && pending.length === 0 && (
          <>
            <p className="muted">Nada com essa busca.</p>
            <button type="button" className="btn small-btn ghost" onClick={() => setSearch('')}>
              Ver todas as pessoas
            </button>
          </>
        )}
      </div>
    </details>
  );
}
