// Identidade persistente do cliente, só interna (fidelidade/carimbos).
// Ela NÃO é porta de acesso público: o link do cliente é por OS
// (lib/order-link.ts). WhatsApp do cliente nunca sai para o público.
import { db } from '@/lib/db';

export type CustomerRow = {
  id: string;
  name: string;
  whatsapp: string | null;
};

function toCustomer(raw: Record<string, unknown>): CustomerRow {
  return {
    id: String(raw.id),
    name: String(raw.name),
    whatsapp: (raw.whatsapp as string) || null,
  };
}

/**
 * Cliente interno da OS: reutiliza pelo WhatsApp normalizado quando houver
 * (mesmos carimbos entre OS); sem WhatsApp, cria identidade própria.
 * Nunca funde clientes só pelo nome. Não gera link público: o link é da OS.
 */
export async function resolveOrCreateCustomer(input: {
  name: string;
  whatsapp: string | null;
}): Promise<CustomerRow> {
  const rows = input.whatsapp
    ? await db().query(
        `insert into customers (name, whatsapp) values ($1, $2)
         on conflict (whatsapp) where whatsapp is not null
         do update set name = excluded.name, updated_at = now()
         returning id, name, whatsapp`,
        [input.name, input.whatsapp],
      )
    : await db().query(
        `insert into customers (name) values ($1) returning id, name, whatsapp`,
        [input.name],
      );
  return toCustomer(rows[0] as Record<string, unknown>);
}

