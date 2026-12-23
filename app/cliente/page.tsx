import type { Metadata } from 'next';
import { Bike } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Processo da sua moto — Guinho Moto Peças',
  robots: { index: false, follow: false },
};

/**
 * Sem busca por código genérico: o cliente entra só pelo link/QR da OS dele,
 * enviado pela oficina. Esta página apenas orienta quem caiu aqui sem link.
 */
export default function ClientePage() {
  return (
    <div className="auth-wrap">
      <header className="topbar">
        <span className="brand">
          Guinho System
          <small>Processo da sua moto</small>
        </span>
      </header>
      <main className="auth-main">
        <Bike size={40} strokeWidth={1.5} color="#f5c518" aria-hidden="true" />
        <h1>Use o link da sua moto</h1>
        <p className="muted">
          Abra o link que a oficina mandou no WhatsApp ou aponte a câmera
          para o QR Code do atendimento. Ele abre só o processo da sua moto.
        </p>
        <p className="muted">
          Perdeu o link? Peça um novo para a oficina pelo WhatsApp.
        </p>
      </main>
    </div>
  );
}
