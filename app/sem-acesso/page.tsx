'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { authClient } from '@/lib/auth/client';

export default function SemAcessoPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/me', { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.profile) {
          router.replace('/');
          return;
        }
        setEmail(j.email || null);
      })
      .catch(() => undefined);
  }, [router]);

  return (
    <AuthShell
      title="Acesso ainda não liberado"
      description={
        email
          ? `Você entrou como ${email}, mas este e-mail ainda não tem acesso ao Guinho System. Peça um convite ao admin da oficina.`
          : 'Este e-mail ainda não tem acesso ao Guinho System. Peça um convite ao admin da oficina.'
      }
    >
      <div className="btn-row">
        <button
          className="btn primary"
          type="button"
          onClick={async () => {
            try {
              localStorage.removeItem('guinho-order-links');
              sessionStorage.removeItem('guinho-order-links');
            } catch { /* sem storage */ }
            await authClient.signOut().catch(() => undefined);
            router.replace('/login');
          }}
        >
          Sair e trocar de conta
        </button>
        <Link className="btn ghost" href="/cliente">Sou cliente, acompanhar moto</Link>
      </div>
    </AuthShell>
  );
}
