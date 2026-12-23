import type { Metadata } from 'next';
import { ClientTracking } from '@/components/client-tracking';

export const dynamic = 'force-dynamic';

// Link do processo desta moto: fora de buscadores e sem cache.
export const metadata: Metadata = {
  title: 'Acompanhar minha moto — Guinho Moto Peças',
  robots: { index: false, follow: false },
};

export default async function CustomerLinkPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ClientTracking token={token} />;
}
