'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bike, Check, Copy, MapPin, MessageCircle, RefreshCw, X } from 'lucide-react';
import {
  STATUS_LABEL, STATUSES, clientCanChangeDecision, formatBRL, formatDueLabel, isValidPublicToken,
  whatsappLink, type OrderStatus,
} from '@/lib/pure';
import { copyToClipboard } from './ui';
import { PushCard } from './push-card';

export type PublicData = {
  workshop: {
    name: string; address: string; hours_text: string; maps_url: string;
    whatsapp: string | null; pix_key: string | null; pix_receiver_name: string | null;
  };
  order: {
    customer_name: string; plate: string | null; model: string | null;
    vehicle_unspecified: boolean; vehicle_label: string;
    complaint: string | null; status: OrderStatus; due_date: string | null; due_at: string | null;
    created_at: string; status_changed_at: string; next_step: string;
  };
  items: {
    id: string; kind: 'servico' | 'peca'; description: string;
    origin: 'oficina' | 'cliente_online' | 'cliente_loja';
    quantity: number; unit_price_cents: number;
    approval: 'pendente' | 'aprovado' | 'recusado';
    decided_by: 'cliente' | 'oficina' | null;
  }[];
  push?: { vapid_public_key: string | null; push_tag: string };
  totals: {
    approved_cents: number; pending_cents: number; paid_cents: number;
    balance_cents: number; pending_count: number;
  };
};

const ORIGIN_LABEL = {
  oficina: 'da oficina',
  cliente_online: 'você comprou online',
  cliente_loja: 'você comprou na loja',
} as const;

/**
 * Processo de UMA moto, aberto pelo link/QR daquela OS.
 * Sem login, sem busca, sem lista e sem navegação: só esta moto, o próximo
 * passo, o orçamento dela, o Pix dela e o contato da oficina.
 */
export function ClientTracking({ token }: { token: string }) {
  const [data, setData] = useState<PublicData | null>(null);
  const [busy, setBusy] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const hasDataRef = useRef(false);

  const lookup = useCallback(async (silent = false) => {
    if (!isValidPublicToken(token)) {
      setError('Link não encontrado. Peça um link novo para a oficina.');
      return;
    }
    if (!silent) setBusy(true);
    try {
      const res = await fetch('/api/public/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Link não encontrado.');
      hasDataRef.current = true;
      setData(body as PublicData);
      if (!silent) setError('');
    } catch (e) {
      if (!hasDataRef.current) setData(null);
      if (!silent) setError(e instanceof Error ? e.message : 'Não foi possível consultar.');
    } finally {
      if (!silent) setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    // Consulta inicial a partir do link da OS.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void lookup();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void lookup(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [lookup]);

  async function decide(itemId: string, decision: 'aprovado' | 'recusado') {
    setDecidingId(itemId);
    setError('');
    try {
      const res = await fetch('/api/public/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action: 'decide', item_id: itemId, decision }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível registrar.');
      setData(body as PublicData);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível registrar.');
      void lookup(true);
    } finally {
      setDecidingId(null);
    }
  }

  async function copyPix() {
    if (!data?.workshop.pix_key) return;
    if (await copyToClipboard(data.workshop.pix_key)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else {
      setError('Não consegui copiar. Segure a chave para copiar manualmente.');
    }
  }

  const order = data?.order;
  const statusIndex = order ? STATUSES.indexOf(order.status) : -1;
  const pendingItems = data?.items.filter((i) => i.approval === 'pendente') || [];
  const decidedItems = data?.items.filter((i) => i.approval !== 'pendente') || [];

  const renderDecidedItem = (item: PublicData['items'][number]) => {
    const canChange = order
      ? clientCanChangeDecision({
          status: order.status, approval: item.approval, decidedBy: item.decided_by,
        })
      : false;
    const opposite = item.approval === 'aprovado' ? 'recusado' : 'aprovado';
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
          {' · '}
          <span className={`chip ${item.approval === 'aprovado' ? 'ok' : 'danger'}`}>
            {item.approval === 'aprovado' ? 'Aprovado' : 'Recusado'}
          </span>
        </div>
        {canChange && (
          <div className="btn-row">
            <button
              className="btn small-btn ghost"
              type="button"
              disabled={decidingId !== null}
              onClick={() => void decide(item.id, opposite)}
            >
              {decidingId === item.id
                ? 'Registrando…'
                : opposite === 'aprovado' ? 'Mudar para aprovar' : 'Mudar para recusar'}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="auth-wrap">
      <header className="topbar">
        <span className="brand">
          Guinho System
          <small>{data ? data.workshop.name : 'Processo da sua moto'}</small>
        </span>
        <span className="spacer" />
        {data && (
          <button type="button" className="btn small-btn ghost" disabled={busy} onClick={() => void lookup()}>
            <RefreshCw size={18} aria-hidden="true" /> Atualizar
          </button>
        )}
      </header>

      <main className="auth-main client-main">
        {!data && !error && (
          <div aria-busy="true">
            <Bike size={40} strokeWidth={1.5} color="#f5c518" aria-hidden="true" />
            <h1>Abrindo o processo da sua moto…</h1>
            <p className="muted">Um instante.</p>
            <div className="skeleton" aria-hidden="true" />
            <div className="skeleton short" aria-hidden="true" />
          </div>
        )}

        {!data && error && (
          <>
            <Bike size={40} strokeWidth={1.5} color="#f5c518" aria-hidden="true" />
            <h1>Não encontramos este link</h1>
            <p className="muted">
              Ele pode ter sido trocado ou desligado pela oficina.
              Peça o link novo no WhatsApp da oficina — é ele que abre
              o processo da sua moto.
            </p>
            <button type="button" className="btn primary block" disabled={busy} onClick={() => void lookup()}>
              Tentar de novo
            </button>
          </>
        )}

        {data && order && (
          <>
            <p className="client-eyebrow">Processo da sua moto</p>
            <h1>{order.vehicle_label}{order.plate ? ` · ${order.plate}` : ''}</h1>
            <p className="muted">
              Olá, {order.customer_name.split(' ')[0]}!
              {order.complaint ? ` Você pediu: ${order.complaint}.` : ''}
              {(order.due_at || order.due_date) && order.status !== 'entregue_paga'
                ? ` Prazo combinado: ${formatDueLabel(order.due_at, order.due_date)}.`
                : ''}
            </p>

            <section className="panel process-panel" aria-label="Em que pé está">
              <span className={`chip ${order.status}`}>{STATUS_LABEL[order.status]}</span>
              <h2 className="next-step">{order.next_step}</h2>
              <div className="progress-track" aria-hidden="true">
                <span style={{ width: `${((statusIndex + 1) / STATUSES.length) * 100}%` }} />
              </div>
              <div className="progress-label">Etapa {statusIndex + 1} de {STATUSES.length}</div>
              <details className="more-options">
                <summary>Ver etapas</summary>
                <ol className="process-steps" aria-label="Etapas do serviço">
                  {STATUSES.map((s, i) => (
                    <li key={s} className={i === statusIndex ? 'current' : i < statusIndex ? 'done' : ''}
                      aria-current={i === statusIndex ? 'step' : undefined}>
                      <span className="process-dot" aria-hidden="true">
                        {i < statusIndex ? <Check size={13} /> : null}
                      </span>
                      <span>{STATUS_LABEL[s]}</span>
                    </li>
                  ))}
                </ol>
              </details>
              {order.status === 'pronta' && (
                <p className="message success" role="status">
                  Pode passar para retirar{data.totals.balance_cents > 0
                    ? ` — falta acertar ${formatBRL(data.totals.balance_cents)}`
                    : ' — está tudo pago'}.
                </p>
              )}
            </section>

            <PushCard
              token={token}
              vapidPublicKey={data.push?.vapid_public_key || null}
              pushTag={data.push?.push_tag || ''}
              delivered={order.status === 'entregue_paga'}
            />

            {pendingItems.length > 0 && (
              <section className="panel attention-panel" aria-label="Precisa da sua decisão">
                <h2>Precisa da sua decisão</h2>
                <p className="muted" style={{ marginTop: 0 }}>O que recusar, a oficina não faz nem cobra.</p>
                {pendingItems.map((item) => (
                  <div className="item-row" key={item.id}>
                    <div className="item-top">
                      <span className="item-desc">
                        {item.quantity > 1 ? `${item.quantity}× ` : ''}{item.description}
                      </span>
                      <strong>{formatBRL(item.quantity * item.unit_price_cents)}</strong>
                    </div>
                    <div className="item-meta">
                      {item.kind === 'peca' ? 'Peça' : 'Serviço'} · {ORIGIN_LABEL[item.origin]}
                    </div>
                    <div className="decide-row">
                      <button className="btn primary" type="button" disabled={decidingId !== null}
                        onClick={() => void decide(item.id, 'aprovado')}>
                        <Check size={20} aria-hidden="true" />
                        {decidingId === item.id ? 'Registrando…' : 'Aprovar'}
                      </button>
                      <button className="btn danger" type="button" disabled={decidingId !== null}
                        onClick={() => void decide(item.id, 'recusado')}>
                        <X size={20} aria-hidden="true" /> Recusar
                      </button>
                    </div>
                  </div>
                ))}
                {error && <p className="message error" role="alert">{error}</p>}
              </section>
            )}

            <section className="panel" aria-label="Orçamento desta moto">
              <h2>Orçamento desta moto</h2>
              {data.items.length === 0 && (
                <p className="muted">A oficina ainda vai montar o orçamento. Ele aparece aqui.</p>
              )}
              {pendingItems.length > 0 && decidedItems.length > 0 ? (
                <details className="more-options">
                  <summary>Itens já decididos ({decidedItems.length})</summary>
                  {decidedItems.map(renderDecidedItem)}
                </details>
              ) : decidedItems.map(renderDecidedItem)}
              {data.items.length > 0 && (
                <div className="totals">
                  {data.totals.pending_cents > 0 && (
                    <div className="line"><span>Aguardando sua decisão</span><span>{formatBRL(data.totals.pending_cents)}</span></div>
                  )}
                  <div className="line"><span>Já pago</span><span>{formatBRL(data.totals.paid_cents)}</span></div>
                  <div className="line strong"><span>Falta pagar</span><span>{formatBRL(data.totals.balance_cents)}</span></div>
                </div>
              )}
              {error && pendingItems.length === 0 && (
                <p className="message error" role="alert">{error}</p>
              )}
            </section>

            {data.workshop.pix_key && data.totals.balance_cents > 0 && (
              <section className="panel" aria-label="Pagar com Pix">
                <h2>Pagar com Pix · {formatBRL(data.totals.balance_cents)}</h2>
                <p className="muted" style={{ marginTop: 0 }}>
                  Chave Pix{data.workshop.pix_receiver_name ? ` de ${data.workshop.pix_receiver_name}` : ''}:
                </p>
                <div className="code-box pix-key">{data.workshop.pix_key}</div>
                <button className="btn primary block" type="button" onClick={() => void copyPix()}>
                  <Copy size={18} aria-hidden="true" /> {copied ? 'Chave copiada!' : 'Copiar chave Pix'}
                </button>
                <p className="muted small">Depois de pagar, avise a oficina para confirmar o recebimento.</p>
              </section>
            )}

            <section className="panel" aria-label="Oficina">
              <h2>{data.workshop.name}</h2>
              {(data.workshop.address || data.workshop.hours_text) && (
                <div className="kv">
                  {data.workshop.address && (
                    <div className="line"><span>Endereço</span><span style={{ textAlign: 'right' }}>{data.workshop.address}</span></div>
                  )}
                  {data.workshop.hours_text && (
                    <div className="line"><span>Horário</span><span>{data.workshop.hours_text}</span></div>
                  )}
                </div>
              )}
              {(data.workshop.whatsapp || data.workshop.maps_url) && (
                <div className="btn-row">
                  {data.workshop.whatsapp && (
                    <a className="btn primary" target="_blank" rel="noreferrer"
                      href={whatsappLink(
                        data.workshop.whatsapp,
                        `Olá! Sou ${order.customer_name}. Quero falar sobre o processo da minha moto${order.plate ? ` (${order.plate})` : ''}, que está em: ${STATUS_LABEL[order.status]}.`,
                      )}>
                      <MessageCircle size={18} aria-hidden="true" /> Falar com a oficina
                    </a>
                  )}
                  {data.workshop.maps_url && (
                    <a className="btn" href={data.workshop.maps_url} target="_blank" rel="noreferrer">
                      <MapPin size={18} aria-hidden="true" /> Como chegar
                    </a>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
