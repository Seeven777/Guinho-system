import type { Metadata, Viewport } from 'next';
import { SwRegister } from '@/components/sw-register';
import './globals.css';

export const metadata: Metadata = {
  title: 'Guinho System',
  description: 'Gestão da oficina Guinho Moto Peças: motos, orçamento, estoque, caixa e fidelidade.',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }], apple: [{ url: '/icon.svg' }] },
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Guinho System' },
};

export const viewport: Viewport = {
  themeColor: '#0c0d0e', width: 'device-width', initialScale: 1,
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
