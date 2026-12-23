'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Check, Share, SquarePlus } from 'lucide-react';

type PushState =
  | 'checking'
  | 'unsupported'
  | 'ios-install'
  | 'not-configured'
  | 'default'
  | 'denied'
  | 'subscribed'
  | 'dismissed';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function tokenFingerprint(token: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(token),
    );
    return [...new Uint8Array(digest)]
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return 'local';
  }
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as { standalone?: boolean }).standalone === true;
}

/**
 * Avisos desta moto, sem login: permissão só depois do toque.
 * iPhone em aba do Safari não tem Web Push: mostra o passo da Tela de
 * Início sem fingir que ativou. Negar não bloqueia o acompanhamento.
 */
export function PushCard({
  token,
  vapidPublicKey,
  pushTag,
  delivered,
}: {
  token: string;
  vapidPublicKey: string | null;
  pushTag: string;
  delivered: boolean;
}) {
  const [state, setState] = useState<PushState>('checking');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [marker, setMarker] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const fp = await tokenFingerprint(token);
      if (cancelled) return;
      setMarker(fp);
      if (delivered) {
        localStorage.removeItem(`guinho-push:${fp}`);
        setState('unsupported');
        return;
      }
      const supported = 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window;
      if (!supported) {
        setState(isIos() && !isStandalone() ? 'ios-install' : 'unsupported');
        return;
      }
      if (!vapidPublicKey) {
        setState('not-configured');
        return;
      }
      if (localStorage.getItem(`guinho-push:${fp}`) === 'on'
        && Notification.permission === 'granted') {
        setState('subscribed');
        return;
      }
      if (Notification.permission === 'denied') {
        setState('denied');
        return;
      }
      if (localStorage.getItem(`guinho-push-dismissed:${fp}`)) {
        setState('dismissed');
        return;
      }
      setState('default');
    })();
    return () => { cancelled = true; };
  }, [token, vapidPublicKey, delivered]);

  const tellServiceWorker = useCallback(async (path: string | null) => {
    try {
      const registration = await navigator.serviceWorker.ready;
      const target = registration.active || navigator.serviceWorker.controller;
      target?.postMessage({ type: 'guinho-push-target', tag: pushTag, path });
    } catch {
      // Sem SW ativo o toque na notificação cai na página orientativa.
    }
  }, [pushTag]);

  async function enable() {
    setBusy(true);
    setError('');
    try {
      if (!vapidPublicKey) throw new Error('Notificações ainda não configuradas.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState('denied');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
        });
      }
      const res = await fetch('/api/public/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          action: 'subscribe',
          subscription: subscription.toJSON(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível ativar.');
      await tellServiceWorker(window.location.pathname);
      if (marker) {
        localStorage.setItem(`guinho-push:${marker}`, 'on');
        localStorage.removeItem(`guinho-push-dismissed:${marker}`);
      }
      setState('subscribed');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível ativar agora.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError('');
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch('/api/public/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token,
            action: 'unsubscribe',
            endpoint: subscription.endpoint,
          }),
        }).catch(() => undefined);
      }
      await tellServiceWorker(null);
      if (marker) localStorage.removeItem(`guinho-push:${marker}`);
      setState('default');
    } finally {
      setBusy(false);
    }
  }

  function dismiss() {
    if (marker) localStorage.setItem(`guinho-push-dismissed:${marker}`, '1');
    setState('dismissed');
  }

  if (delivered || state === 'checking' || state === 'unsupported'
    || state === 'not-configured') {
    return null;
  }

  if (state === 'dismissed') {
    return (
      <div className="push-discreet">
        <button type="button" className="btn small-btn ghost" disabled={busy}
          onClick={() => void enable()}>
          <Bell size={17} aria-hidden="true" /> Ativar avisos desta moto
        </button>
        {error && <p className="message error" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <section className="panel push-card" aria-label="Receber avisos desta moto">
      <div className="push-head">
        <span className="push-icon" aria-hidden="true">
          {state === 'subscribed'
            ? <Check size={22} />
            : state === 'denied' ? <BellOff size={22} /> : <Bell size={22} />}
        </span>
        <div>
          <h2>Receber avisos desta moto</h2>
          <p className="muted small">
            Avisamos quando tiver orçamento para aprovar, mudança importante
            de status e quando estiver pronta.
          </p>
        </div>
      </div>

      {state === 'subscribed' && (
        <>
          <p className="message success" role="status">
            Avisos ativados neste aparelho para esta moto.
          </p>
          <button type="button" className="btn ghost" disabled={busy}
            onClick={() => void disable()}>
            {busy ? 'Desativando…' : 'Desativar avisos'}
          </button>
        </>
      )}

      {state === 'ios-install' && (
        <>
          <ol className="push-steps">
            <li><Share size={16} aria-hidden="true" /> Toque em <strong>Compartilhar</strong> no Safari</li>
            <li><SquarePlus size={16} aria-hidden="true" /> Toque em <strong>Adicionar à Tela de Início</strong></li>
            <li><Bell size={16} aria-hidden="true" /> Abra o ícone criado e toque em <strong>Ativar notificações</strong></li>
          </ol>
          <p className="hint">
            No iPhone, aviso só funciona pelo ícone na Tela de Início.
            Sem isso, você continua acompanhando por este link normalmente.
          </p>
        </>
      )}

      {state === 'denied' && (
        <>
          <p className="message" role="status">
            As notificações estão bloqueadas neste aparelho. Para ativar,
            libere nas configurações do navegador e toque de novo.
            O acompanhamento por este link continua normal.
          </p>
          <button type="button" className="btn block" disabled={busy}
            onClick={() => void enable()}>
            {busy ? 'Verificando…' : 'Tentar ativar de novo'}
          </button>
        </>
      )}

      {state === 'default' && (
        <>
          <button type="button" className="btn primary block" disabled={busy}
            onClick={() => void enable()}>
            <Bell size={19} aria-hidden="true" />
            {busy ? 'Ativando…' : 'Ativar notificações'}
          </button>
          <button type="button" className="btn ghost block" disabled={busy}
            onClick={dismiss}>
            Agora não
          </button>
        </>
      )}
      {error && <p className="message error" role="alert">{error}</p>}
    </section>
  );
}
