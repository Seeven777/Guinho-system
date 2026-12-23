// Link público escopado a UMA OS/veículo (QR e WhatsApp).
// O token puro só aparece ao gerar/rotacionar; o banco guarda o hash.
// Abrir o link mostra só o processo daquela moto — nunca lista, outras OS
// do mesmo cliente, caixa, estoque ou ajustes.
import { db } from '@/lib/db';
import { generatePublicToken, hashToken } from '@/lib/public-token';
import { clearOrderPush } from '@/lib/push';

export const tokenFingerprint = (token: string) => hashToken(token).slice(0, 16);

export type OrderLinkState = {
  id: string;
  customer_id: string | null;
  hasActiveToken: boolean;
  tokenRevoked: boolean;
};

/** Gera/rotaciona o token DESTA OS. Retorna o texto puro (única vez). */
export async function rotateOrderToken(orderId: string): Promise<string | null> {
  const token = generatePublicToken();
  const rows = await db().query(
    `update service_orders
        set public_token_hash = $2, token_created_at = now(),
            token_revoked_at = null, updated_at = now()
      where id = $1 and is_example = false
      returning id`,
    [orderId, hashToken(token)],
  );
  if (!rows.length) return null;
  // Link novo: assinaturas do link antigo não recebem mais nada.
  await clearOrderPush(orderId);
  return token;
}

export async function revokeOrderToken(orderId: string): Promise<boolean> {
  const rows = await db().query(
    `update service_orders set token_revoked_at = now(), updated_at = now()
      where id = $1 and public_token_hash is not null and token_revoked_at is null
      returning id`,
    [orderId],
  );
  if (rows.length) await clearOrderPush(orderId);
  return rows.length > 0;
}

export async function getOrderLinkState(orderId: string): Promise<OrderLinkState | null> {
  const rows = await db().query(
    `select id, customer_id, public_token_hash, token_revoked_at
       from service_orders where id = $1 and is_example = false limit 1`,
    [orderId],
  );
  const raw = rows[0] as Record<string, unknown> | undefined;
  if (!raw) return null;
  return {
    id: String(raw.id),
    customer_id: (raw.customer_id as string) || null,
    hasActiveToken: Boolean(raw.public_token_hash) && !raw.token_revoked_at,
    tokenRevoked: Boolean(raw.token_revoked_at),
  };
}
