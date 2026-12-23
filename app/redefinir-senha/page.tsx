'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AuthShell, PasswordField } from '@/components/auth-shell';
import { authClient } from '@/lib/auth/client';
import { authErrorMessage } from '@/lib/auth/errors';

export default function RedefinirSenhaPage() {
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    // Token de recuperação vem da URL (sistema externo).
    const q = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(q.get('token') || hash.get('token'));
    setChecked(true);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      if (password.length < 10) throw new Error('A senha precisa ter pelo menos 10 caracteres.');
      if (password !== confirm) throw new Error('As senhas não coincidem.');
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) throw new Error(authErrorMessage(result.error, 'Link inválido ou expirado. Solicite um novo no login.'));
      setDone(true);
      window.history.replaceState(null, '', '/redefinir-senha');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível redefinir.');
    } finally {
      setBusy(false);
    }
  }

  if (!checked) return <AuthShell title="Verificando link…" description="Um instante.">{null}</AuthShell>;
  if (done) {
    return (
      <AuthShell title="Senha atualizada" description="Entre com a nova senha. As sessões antigas foram encerradas.">
        <Link className="btn primary block" href="/login">Ir para o login</Link>
      </AuthShell>
    );
  }
  if (!token) {
    return (
      <AuthShell title="Link inválido" description="Este link não tem token válido ou expirou. Solicite outro em “Esqueci minha senha”.">
        <Link className="btn primary block" href="/login">Voltar ao login</Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Crie sua nova senha" description="Escolha uma senha só sua, com pelo menos 10 caracteres.">
      <form onSubmit={submit} aria-busy={busy}>
        <PasswordField
          id="new-password"
          label="Nova senha"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={10}
        />
        <PasswordField
          id="confirm-password"
          label="Repita a nova senha"
          value={confirm}
          onChange={setConfirm}
          autoComplete="new-password"
          minLength={10}
        />
        {error && <p className="message error" role="alert">{error}</p>}
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar nova senha'}
        </button>
      </form>
    </AuthShell>
  );
}
