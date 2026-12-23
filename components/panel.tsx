'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight, Banknote, Bell, Bike, Boxes, Menu, Plus, Settings, Volume2, Wrench, X,
} from 'lucide-react';
import {
  ALERT_GROUP_LABEL, computeAlerts, formatBRL, loyaltyProgress, normalizeSearch, orderTotals,
  type WorkshopAlert,
} from '@/lib/pure';
import type { PanelState } from '@/lib/types';
import { authClient } from '@/lib/auth/client';
import { MotosView, NovaOsView, clearOrderTokens } from './orders';
import { CaixaView, EstoqueView } from './estoque-caixa';
import { AjustesView, speakSummary } from './ajustes';
import { BackHome, api, type PanelCtx, type ToastState, type View } from './ui';

function RoadSvg() {
  return (
    <svg className="road-svg" viewBox="0 0 800 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M-20 108 C 200 30, 340 118, 520 58 S 740 14, 830 44"
        fill="none" stroke="#2c2e33" strokeWidth="1.5" />
      <path d="M-20 108 C 200 30, 340 118, 520 58 S 740 14, 830 44"
        fill="none" stroke="#f5c518" strokeWidth="1.5" strokeDasharray="2 14" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}

export function Panel() {
  const router = useRouter();
  const [state, setState] = useState<PanelState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<View>('home');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toastState, setToastState] = useState<ToastState>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    const data = await api<PanelState>('/api/state');
    setState(data);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api<PanelState>('/api/state');
        if (!cancelled) setState(data);
      } catch (e) {
        const message = e instanceof Error ? e.message : '';
        if (/autorizado/i.test(message)) {
          const me = await fetch('/api/me', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
          router.replace(me?.signedIn ? '/sem-acesso' : '/login');
        } else if (!cancelled) {
          setLoadError(message || 'Não foi possível carregar.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  const toast = useCallback((message: string, undo?: () => void) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastState({ message, undo });
    toastTimer.current = setTimeout(() => setToastState(null), undo ? 8000 : 4000);
  }, []);

  const go = useCallback((next: View, orderId?: string) => {
    setView(next);
    setSelectedOrderId(orderId ?? null);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const alerts = useMemo<WorkshopAlert[]>(() => {
    if (!state || !state.settings.alerts_enabled) return [];
    return computeAlerts(
      state.orders.filter((o) => !o.is_example).map((o) => {
        const totals = orderTotals(o.items, o.paid_cents);
        return {
          id: o.id, customer_name: o.customer_name, model: o.model, status: o.status,
          due_date: o.due_date, due_at: o.due_at, status_changed_at: o.status_changed_at,
          pending_items: totals.pendingCount, balance_cents: totals.balanceCents,
        };
      }),
      state.stock.filter((s) => !s.is_example),
    );
  }, [state]);

  if (loadError) {
    return (
      <main className="page">
        <h1 className="view-title">Guinho System</h1>
        <p className="message error" role="alert">{loadError}</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
      </main>
    );
  }
  if (!state) {
    return (
      <main className="page" aria-busy="true" aria-label="Carregando a oficina">
        <h1 className="view-title">Guinho System</h1>
        <div className="panel skeleton-panel" />
        <div className="panel skeleton-panel" />
      </main>
    );
  }

  const ctx: PanelCtx = {
    state, reload, go, toast, selectedOrderId, setSelectedOrderId,
  };

  const realOrders = state.orders.filter((o) => !o.is_example);
  const realStock = state.stock.filter((s) => !s.is_example);
  const openOrders = realOrders.filter((o) => o.status !== 'entregue_paga');
  const readyCount = realOrders.filter((o) => o.status === 'pronta').length;
  const lowStock = realStock.filter((s) => s.quantity <= s.min_quantity).length;
  const receivable = realOrders.reduce(
    (sum, o) => sum + orderTotals(o.items, o.paid_cents).balanceCents, 0,
  );
  const redeemReady = state.loyalty.filter(
    (a) => loyaltyProgress(a.stamps, state.settings.loyalty_goal).readyToRedeem,
  ).length;

  return (
    <>
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Abrir menu" aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}>
          <Menu size={26} aria-hidden="true" />
        </button>
        <button type="button" className="brand" onClick={() => go('home')} aria-label="Guinho System — voltar ao início">
          Guinho System
          <small>{state.settings.workshop_name}</small>
        </button>
        <span className="spacer" />
        <button type="button" className="icon-btn" onClick={() => go('avisos')}
          aria-label={alerts.length ? `Avisos: ${alerts.length}` : 'Avisos'}>
          <Bell size={26} aria-hidden="true" />
          {alerts.length > 0 && <span className="bell-dot" aria-hidden="true" />}
        </button>
      </header>

      {menuOpen && (
        <>
          <div className="menu-backdrop" role="presentation" onClick={() => setMenuOpen(false)} />
          <nav className="menu-drawer" aria-label="Menu">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h2>Guinho System</h2>
                <div className="who">{state.profile.name}<br />{state.profile.email}</div>
              </div>
              <button type="button" className="icon-btn" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}>
                <X size={24} aria-hidden="true" />
              </button>
            </div>
            <button type="button" className="menu-item" onClick={() => go('home')}><Bike size={22} aria-hidden="true" /> Início</button>
            <button type="button" className="menu-item" onClick={() => go('motos')}><Wrench size={22} aria-hidden="true" /> Motos</button>
            <button type="button" className="menu-item" onClick={() => go('nova')}><Plus size={22} aria-hidden="true" /> Nova OS</button>
            <button type="button" className="menu-item" onClick={() => go('estoque')}><Boxes size={22} aria-hidden="true" /> Estoque</button>
            <button type="button" className="menu-item" onClick={() => go('caixa')}><Banknote size={22} aria-hidden="true" /> Caixa e fidelidade</button>
            <button type="button" className="menu-item" onClick={() => go('avisos')}><Bell size={22} aria-hidden="true" /> Avisos</button>
            <button type="button" className="menu-item" onClick={() => go('ajustes')}><Settings size={22} aria-hidden="true" /> Ajustes</button>
            <hr className="divider" />
            <button type="button" className="menu-item" onClick={async () => {
              clearOrderTokens();
              await authClient.signOut().catch(() => undefined);
              router.replace('/login');
            }}>
              Sair
            </button>
          </nav>
        </>
      )}

      <main className="page">
        {view === 'home' && (
          <section>
            <div className="home-hero">
              <RoadSvg />
              <div className="home-hero-inner">
                <h1>Olá, {state.profile.name.split(' ')[0]}!</h1>
              </div>
            </div>

            <div className="cards">
              <button type="button" className="big-card card-motos" onClick={() => go('motos')}>
                <span className="card-head">
                  <span className="card-icon-box"><Bike size={22} strokeWidth={1.75} aria-hidden="true" /></span>
                  <ArrowUpRight className="card-arrow" size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span>
                  <span className="card-title">MOTOS</span>
                  <span className="card-phrase">Fila e status das motos.</span>
                </span>
                <span className="card-metric">
                  <strong>{openOrders.length}</strong>
                  <span>na oficina{readyCount ? ` · ${readyCount} pronta${readyCount > 1 ? 's' : ''} pra retirar` : ''}</span>
                </span>
              </button>

              <button type="button" className="big-card card-nova" onClick={() => go('nova')}>
                <span className="card-head">
                  <span className="card-icon-box"><Plus size={22} strokeWidth={1.75} aria-hidden="true" /></span>
                  <ArrowUpRight className="card-arrow" size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span>
                  <span className="card-title">NOVA OS</span>
                  <span className="card-phrase">Só o nome já abre.</span>
                </span>
                <span className="card-metric"><span>Começar agora</span></span>
              </button>

              <button type="button" className="big-card card-estoque" onClick={() => go('estoque')}>
                <span className="card-head">
                  <span className="card-icon-box"><Boxes size={22} strokeWidth={1.75} aria-hidden="true" /></span>
                  <ArrowUpRight className="card-arrow" size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span>
                  <span className="card-title">ESTOQUE</span>
                  <span className="card-phrase">Essencial do dia a dia.</span>
                </span>
                <span className="card-metric">
                  <strong>{realStock.length}</strong>
                  <span>{realStock.length === 1 ? 'item' : 'itens'}{lowStock ? ` · ${lowStock} pra repor` : ' · nada em falta'}</span>
                </span>
              </button>

              <button type="button" className="big-card card-caixa" onClick={() => go('caixa')}>
                <span className="card-head">
                  <span className="card-icon-box"><Banknote size={22} strokeWidth={1.75} aria-hidden="true" /></span>
                  <ArrowUpRight className="card-arrow" size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span>
                  <span className="card-title">CAIXA E FIDELIDADE</span>
                  <span className="card-phrase">Recebido, a receber e carimbos.</span>
                </span>
                <span className="card-metric">
                  <strong>{formatBRL(state.cashTodayCents)}</strong>
                  <span>hoje{receivable > 0 ? ` · a receber ${formatBRL(receivable)}` : ''}{redeemReady ? ` · ${redeemReady} resgate${redeemReady > 1 ? 's' : ''} pronto${redeemReady > 1 ? 's' : ''}` : ''}</span>
                </span>
              </button>

            </div>
          </section>
        )}

        {view === 'motos' && <MotosView ctx={ctx} />}
        {view === 'nova' && <NovaOsView ctx={ctx} />}
        {view === 'estoque' && <EstoqueView ctx={ctx} />}
        {view === 'caixa' && <CaixaView ctx={ctx} />}
        {view === 'ajustes' && <AjustesView ctx={ctx} />}
        {view === 'avisos' && <AvisosView ctx={ctx} alerts={alerts} />}
      </main>


      {toastState && (
        <div className="toast" role="status">
          <span>{toastState.message}</span>
          {toastState.undo && (
            <button type="button" onClick={() => {
              toastState.undo?.();
              setToastState(null);
            }}>
              Desfazer
            </button>
          )}
        </div>
      )}
    </>
  );
}

function AvisosView({ ctx, alerts }: { ctx: PanelCtx; alerts: WorkshopAlert[] }) {
  const [search, setSearch] = useState('');
  const [visible, setVisible] = useState(30);
  const filteredAlerts = useMemo(() => {
    const query = normalizeSearch(search);
    if (!query) return alerts;
    return alerts.filter((alert) =>
      normalizeSearch(`${alert.title} ${alert.detail} ${ALERT_GROUP_LABEL[alert.group]}`).includes(query));
  }, [alerts, search]);
  const groups = useMemo(() => {
    const map = new Map<WorkshopAlert['group'], WorkshopAlert[]>();
    for (const alert of filteredAlerts.slice(0, visible)) {
      const list = map.get(alert.group) || [];
      list.push(alert);
      map.set(alert.group, list);
    }
    return [...map.entries()];
  }, [filteredAlerts, visible]);

  return (
    <section>
      <BackHome go={ctx.go} />
      <h1 className="view-title">AVISOS</h1>
      <div className="search-row">
        <input className="input" type="search" enterKeyHint="search" autoComplete="off"
          autoCorrect="off" spellCheck={false} aria-label="Buscar aviso"
          placeholder="Buscar aviso…" value={search}
          onChange={(e) => { setSearch(e.target.value); setVisible(30); }} />
        {search && (
          <button type="button" className="btn" aria-label="Limpar busca"
            onClick={() => { setSearch(''); setVisible(30); }}>
            <X size={20} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="btn" onClick={() => speakSummary(ctx)}>
          <Volume2 size={20} aria-hidden="true" /> Ouvir
        </button>
      </div>
      {filteredAlerts.length === 0 && (
        <div className="empty">
          <strong>{search ? 'Nada com essa busca' : 'Tudo tranquilo'}</strong>
          {search ? 'Tente o nome do cliente ou da peça.' : 'Nenhuma ação pendente agora.'}
          {search && (
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn" onClick={() => { setSearch(''); setVisible(30); }}>
                Ver todos os avisos
              </button>
            </div>
          )}
        </div>
      )}
      {groups.map(([group, list]) => (
        <div className="alert-group" key={group}>
          <h3>{ALERT_GROUP_LABEL[group]}</h3>
          {list.map((alert) => (
            <button key={alert.id} type="button" className="alert-row"
              onClick={() => ctx.go(alert.view, alert.orderId)}>
              <Bell size={22} aria-hidden="true" style={{ flex: 'none', marginTop: 2 }} />
              <span className="grow">
                <span className="title" style={{ display: 'block' }}>{alert.title}</span>
                <span className="detail">{alert.detail}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
      {filteredAlerts.length > visible && (
        <button type="button" className="btn block load-more" onClick={() => setVisible((n) => n + 30)}>
          Mostrar mais avisos ({filteredAlerts.length - visible} restantes)
        </button>
      )}
    </section>
  );
}
