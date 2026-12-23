'use client';

import { Suspense, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthShell, OtpForm, PasswordField } from '@/components/auth-shell';
import { authClient } from '@/lib/auth/client';
import { looksLikeUnverified, sendEmailOtp } from '@/lib/auth/otp';
import { authErrorMessage } from '@/lib/auth/errors';

type Mode = 'login' | 'first' | 'recover' | 'otp';

function LoginInner() {
  const router = useRouter();
  const search = useSearchParams();
  const [mode, setMode] = useState<Mode>(search.get('primeiro') ? 'first' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const cleanEmail = email.trim().toLowerCase();

  async function goToPanel() {
    const me = await fetch('/api/me', { cache: 'no-store' });
    if (me.ok) {
      router.replace('/');
      router.refresh();
    } else {
      router.replace('/sem-acesso');
      router.refresh();
    }
  }

  async function signIn() {
    const result = await authClient.signIn.email({ email: cleanEmail, password });
    if (result.error) {
      if (looksLikeUnverified(result.error.message)) {
        // E-mail ainda não verificado: manda OTP e pede o código.
        await sendEmailOtp(cleanEmail).catch(() => undefined);
        setMode('otp');
        setNotice('');
        return;
      }
      throw new Error(authErrorMessage(result.error, 'E-mail ou senha inválidos.'));
    }
    await goToPanel();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'recover') {
        const result = await authClient.requestPasswordReset({
          email: cleanEmail,
          redirectTo: `${window.location.origin}/redefinir-senha`,
        });
        if (result.error) throw new Error(authErrorMessage(result.error, 'Não foi possível solicitar a recuperação agora.'));
        setNotice('Se a conta existir, você receberá as instruções no e-mail.');
      } else if (mode === 'first') {
        if (name.trim().length < 2) throw new Error('Informe seu nome.');
        if (password.length < 10) throw new Error('A senha precisa ter pelo menos 10 caracteres.');
        if (password !== confirm) throw new Error('As senhas não coincidem.');
        const result = await authClient.signUp.email({ name: name.trim(), email: cleanEmail, password });
        if (result.error) {
          if (/exist|already/i.test(result.error.message || '')) {
            // Conta já existe mas talvez sem verificar: tenta OTP.
            await sendEmailOtp(cleanEmail).catch(() => undefined);
            setMode('otp');
            return;
          }
          throw new Error(authErrorMessage(result.error, 'Não foi possível criar a conta.'));
        }
        // Neon Auth exige verificação por código: sem sessão imediata.
        setMode('otp');
      } else {
        await signIn();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'otp') {
    return (
      <AuthShell title="Confirme seu e-mail" description="Falta só confirmar o código para liberar o acesso.">
        <OtpForm
          email={cleanEmail}
          onVerified={async () => {
            // E-mail verificado: agora sim entra e o servidor faz o bootstrap/redeem.
            if (password) {
              await signIn();
            } else {
              setMode('login');
              setNotice('E-mail confirmado. Agora entre com sua senha.');
            }
          }}
        />
        <div className="btn-row">
          <button className="btn ghost" type="button" onClick={() => setMode('login')}>
            Voltar ao login
          </button>
        </div>
      </AuthShell>
    );
  }

  const titles = {
    login: ['Entrar', 'Entre com seu e-mail e senha da oficina.'],
    first: ['Primeiro acesso', 'Para o e-mail autorizado como admin: crie sua própria senha e confirme o código enviado ao e-mail.'],
    recover: ['Recuperar senha', 'Informe seu e-mail para receber as instruções.'],
  } as const;

  return (
    <AuthShell title={titles[mode][0]} description={titles[mode][1]}>
      <form onSubmit={submit} aria-busy={busy}>
        {mode === 'first' && (
          <div className="field">
            <label htmlFor="name">Seu nome</label>
            <input id="name" className="input" autoComplete="name" autoCapitalize="words" enterKeyHint="next" required value={name}
              onChange={(e) => setName(e.target.value)} placeholder="Como você quer ser chamado" />
          </div>
        )}
        <div className="field">
          <label htmlFor="email">E-mail</label>
          <input id="email" className="input" type="email" inputMode="email" autoComplete="email"
            autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" required value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="seuemail@exemplo.com" />
        </div>
        {mode !== 'recover' && (
          <PasswordField
            id="password"
            label={mode === 'first' ? 'Crie sua senha' : 'Senha'}
            value={password}
            onChange={setPassword}
            autoComplete={mode === 'first' ? 'new-password' : 'current-password'}
            minLength={mode === 'first' ? 10 : undefined}
            placeholder={mode === 'first' ? 'Pelo menos 10 caracteres' : 'Sua senha'}
          />
        )}
        {mode === 'first' && (
          <PasswordField
            id="confirm"
            label="Repita a senha"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            minLength={10}
          />
        )}
        {error && <p className="message error" role="alert">{error}</p>}
        {notice && <p className="message success" role="status">{notice}</p>}
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Aguarde…' : mode === 'login' ? 'Entrar' : mode === 'first' ? 'Criar conta e receber código' : 'Enviar instruções'}
        </button>
      </form>
      <div className="btn-row">
        {mode !== 'login' && (
          <button className="btn ghost" type="button" disabled={busy} onClick={() => { setMode('login'); setError(''); }}>
            Já tenho conta
          </button>
        )}
        {mode === 'login' && (
          <>
            <button className="btn ghost" type="button" disabled={busy} onClick={() => { setMode('first'); setError(''); }}>
              Primeiro acesso (admin)
            </button>
            <button className="btn ghost" type="button" disabled={busy} onClick={() => { setMode('recover'); setError(''); }}>
              Esqueci minha senha
            </button>
          </>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 18 }}>
        Recebeu convite da oficina? Abra o link do convite para criar sua senha.
        Cliente acompanhando a moto? Abra o link da sua moto enviado pela oficina no WhatsApp.
      </p>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}
