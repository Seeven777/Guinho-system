'use client';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Bike, ShieldCheck } from 'lucide-react';
import { sendEmailOtp, verifyEmailOtp } from '@/lib/auth/otp';

export function PasswordField({
  id, label, value, onChange, autoComplete, minLength, placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  minLength?: number;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-row">
        <input
          id={id}
          className="input"
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          minLength={minLength}
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        <button type="button" className="password-toggle" aria-pressed={visible}
          aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
          onClick={() => setVisible(!visible)}>
          {visible ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
    </div>
  );
}

export function AuthShell({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="auth-wrap">
      <header className="topbar">
        <span className="brand" aria-label="Guinho System">
          Guinho System
          <small>Guinho Moto Peças</small>
        </span>
      </header>
      <main className="auth-main">
        <Bike size={40} strokeWidth={1.5} color="#f5c518" aria-hidden="true" />
        <h1>{title}</h1>
        <p className="muted">{description}</p>
        {children}
        <p className="muted small" style={{ marginTop: 28 }}>
          <ShieldCheck size={15} aria-hidden="true" /> Acesso só para a equipe autorizada da oficina.
        </p>
      </main>
    </div>
  );
}

/** Confirmação do código OTP enviado ao e-mail (Neon Auth). */
export function OtpForm({ email, onVerified }: { email: string; onVerified: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await verifyEmailOtp(email, code);
      await onVerified();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível confirmar o código.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await sendEmailOtp(email);
      setNotice('Código reenviado. Confira sua caixa de entrada e o spam.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível reenviar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-busy={busy}>
      <p className="message info" role="status">
        Enviamos um código de confirmação para <strong>{email}</strong>. Digite o código para continuar.
      </p>
      <div className="field">
        <label htmlFor="otp-code">Código do e-mail</label>
        <input
          id="otp-code"
          className="input otp-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="done"
          pattern="[0-9]*"
          maxLength={8}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          placeholder="••••••"
        />
      </div>
      {error && <p className="message error" role="alert">{error}</p>}
      {notice && <p className="message success" role="status">{notice}</p>}
      <button className="btn primary block" type="submit" disabled={busy || code.length < 4}>
        {busy ? 'Confirmando…' : 'Confirmar código e entrar'}
      </button>
      <div className="btn-row">
        <button className="btn ghost" type="button" disabled={busy} onClick={resend}>
          Reenviar código
        </button>
      </div>
    </form>
  );
}
