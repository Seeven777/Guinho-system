'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { PanelState } from '@/lib/types';

export type View = 'home' | 'motos' | 'nova' | 'estoque' | 'caixa' | 'ajustes' | 'avisos';

export type ToastState = { message: string; undo?: () => void } | null;

export type PanelCtx = {
  state: PanelState;
  reload: () => Promise<void>;
  go: (view: View, orderId?: string) => void;
  toast: (message: string, undo?: () => void) => void;
  selectedOrderId: string | null;
  setSelectedOrderId: (id: string | null) => void;
};

export async function api<T = Record<string, unknown>>(
  url: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const res = await fetch(url, {
    method: init?.method || 'GET',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.error || 'Algo deu errado. Tente de novo.'));
  return data as T;
}

export function BackHome({ go }: { go: (view: View) => void }) {
  return (
    <button type="button" className="back-home" onClick={() => go('home')}>
      <ChevronLeft size={26} aria-hidden="true" /> Início
    </button>
  );
}

export function ConfirmDialog({
  title, description, confirmLabel, onConfirm, onCancel, busy,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Tab') {
        const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])];
        if (!buttons.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus?.();
    };
  }, [onCancel]);

  return (
    <div className="menu-backdrop" role="presentation" onClick={onCancel}>
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="panel"
        style={{
          position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)',
          width: 'min(92vw, 440px)', zIndex: 52, margin: 0,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>
        <p className="muted">{description}</p>
        <div className="btn-row">
          <button type="button" className="btn danger" disabled={busy} onClick={onConfirm}>
            {busy ? 'Aguarde…' : confirmLabel}
          </button>
          <button ref={cancelRef} type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function useBusyAction() {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  async function run(fn: () => Promise<void>, key = 'default') {
    if (busyKey) return;
    setBusyKey(key);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Algo deu errado.');
    } finally {
      setBusyKey(null);
    }
  }
  return { busy: busyKey !== null, busyKey, error, setError, run };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }
}

export function appOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : '';
}
