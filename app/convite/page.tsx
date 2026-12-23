'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell, OtpForm, PasswordField } from '@/components/auth-shell';
import { authClient } from '@/lib/auth/client';
import { looksLikeUnverified, sendEmailOtp } from '@/lib/auth/otp';
import { authErrorMessage } from '@/lib/auth/errors';

type Invitation = { email: string; full_name: string; role: string; expires_at: string };
type Step = 'loading' | 'form' | 'otp' | 'done' | 'invalid';

export default function ConvitePage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [step, setStep] = useState<Step>('loading');
  const [existing, setExisting] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Token vem da URL (sistema externo) e é validado na API.
    const value = new URLSearchParams(window.location.search).get('token') || '';
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(value);
    if (!value) {
      setStep('invalid');
      setError('Link de convite inválido.');
      return;
    }
    fetch(`/api/invitations/redeem?token=${encodeURIComponent(value)}`, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Convite inválido.');
        return j.invitation as Invitation;
      })
      .then((inv) => {
        setInvite(inv);
        setStep('form');
      })
      .catch((e) => {
        setStep('invalid');
        setError(e instanceof Error ? e.message : 'Convite inválido.');
      });
  }, []);

  async function activate() {
    const res = await fetch('/api/invitations/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Não foi possível ativar o acesso.');
    setStep('done');
    router.replace('/');
    router.refresh();
  }

  async function signInAndActivate() {
    if (!invite) return;
    const result = await authClient.signIn.email({ email: invite.email, password });
    if (result.error) {
      if (looksLikeUnverified(result.error.message)) {
        await sendEmailOtp(invite.email).catch(() => undefined);
        setStep('otp');
        return;
      }
      throw new Error(authErrorMessage(result.error, 'E-mail ou senha inválidos.'));
    }
    await activate();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!invite) return;
    setBusy(true);
    setError('');
    try {
      if (!existing) {
        if (password.length < 10) throw new Error('A senha precisa ter pelo menos 10 caracteres.');
        if (password !== confirm) throw new Error('As senhas não coincidem.');
        const result = await authClient.signUp.email({
          name: invite.full_name,
          email: invite.email,
          password,
        });
        if (result.error) {
          if (/exist|already/i.test(result.error.message || '')) {
            await sendEmailOtp(invite.email).catch(() => undefined);
            setStep('otp');
            return;
          }
          throw new Error(authErrorMessage(result.error, 'Não foi possível criar a conta. Se já tiver conta, use “Já tenho conta”.'));
        }
        // Verificação por código antes de qualquer sessão/ativação.
        setStep('otp');
      } else {
        await signInAndActivate();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível ativar.');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'loading') {
    return <AuthShell title="Validando convite…" description="Um instante.">{null}</AuthShell>;
  }
  if (step === 'invalid' || !invite) {
    return (
      <AuthShell title="Convite indisponível" description={error || 'Solicite um novo convite à oficina.'}>
        <Link className="btn primary block" href="/login">Ir para o login</Link>
      </AuthShell>
    );
  }
  if (step === 'otp') {
    return (
      <AuthShell title="Confirme seu e-mail" description={`Olá, ${invite.full_name}! Falta confirmar o código para ativar seu acesso.`}>
        <OtpForm email={invite.email} onVerified={signInAndActivate} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={`Bem-vindo, ${invite.full_name.split(' ')[0]}!`}
      description={`Convite para ${invite.email}. ${existing ? 'Entre com sua senha para ativar.' : 'Crie sua própria senha — ninguém mais sabe ela.'}`}
    >
      <form onSubmit={submit} aria-busy={busy}>
        <div className="field">
          <label htmlFor="invite-email">Seu e-mail</label>
          <input id="invite-email" className="input" value={invite.email} readOnly autoComplete="email" />
        </div>
        <PasswordField
          id="invite-password"
          label={existing ? 'Sua senha' : 'Crie sua senha'}
          value={password}
          onChange={setPassword}
          autoComplete={existing ? 'current-password' : 'new-password'}
          minLength={existing ? undefined : 10}
          placeholder={existing ? 'Sua senha' : 'Pelo menos 10 caracteres'}
        />
        {!existing && (
          <PasswordField
            id="invite-confirm"
            label="Repita a senha"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            minLength={10}
          />
        )}
        {error && <p className="message error" role="alert">{error}</p>}
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Aguarde…' : existing ? 'Entrar e ativar acesso' : 'Criar conta e receber código'}
        </button>
      </form>
      <div className="btn-row">
        <button className="btn ghost" type="button" disabled={busy}
          onClick={() => { setExisting(!existing); setPassword(''); setConfirm(''); setError(''); }}>
          {existing ? 'Ainda não tenho conta' : 'Já tenho conta'}
        </button>
      </div>
    </AuthShell>
  );
}
