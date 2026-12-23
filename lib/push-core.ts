// Núcleo puro das notificações do cliente (Web Push por OS).
// Sem banco, sem rede: validação, evento e conteúdo seguro testáveis.
import { vehicleLabel, type OrderStatus } from './pure.ts';

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
];
const PUSH_HOST_SUFFIXES = ['.notify.windows.com', '.push.apple.com'];

function validKey(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string'
    && value.length >= min && value.length <= max
    && /^[A-Za-z0-9_-]+={0,2}$/.test(value);
}

/** Aceita só endpoints HTTPS dos serviços de push conhecidos. */
export function validatePushSubscription(input: unknown): PushSubscriptionInput | null {
  if (!input || typeof input !== 'object') return null;
  const sub = input as Record<string, unknown>;
  if (typeof sub.endpoint !== 'string' || sub.endpoint.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(sub.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const known = PUSH_HOSTS.includes(host)
    || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!known) return null;
  const keys = sub.keys as Record<string, unknown> | undefined;
  if (!keys || !validKey(keys.p256dh, 40, 200) || !validKey(keys.auth, 10, 100)) {
    return null;
  }
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  };
}

export type PushEventKind =
  | 'budget_pending'
  | 'waiting_client_part'
  | 'ready'
  | 'in_service'
  | 'waiting_approval';

/** Só mudanças importantes viram push; o resto fica na tela do link. */
export function pushEventForStatus(
  status: OrderStatus,
  opts: { pendingItems?: number; clientPart?: boolean } = {},
): PushEventKind | null {
  if (status === 'pronta') return 'ready';
  if (status === 'aguardando_peca' && opts.clientPart) return 'waiting_client_part';
  if (status === 'aguardando_aprovacao' || (opts.pendingItems || 0) > 0) {
    return 'waiting_approval';
  }
  if (status === 'em_servico') return 'in_service';
  return null;
}

export function pushTagForOrder(orderId: string): string {
  return `guinho-order-${orderId}`;
}

export type PushPayload = {
  title: string;
  body: string;
  tag: string;
  url: string;
};

/**
 * Conteúdo mínimo: oficina, moto já visível ao cliente e próximo passo.
 * Nunca telefone, Pix, valor ou dado de outra OS.
 */
export function buildPushPayload(input: {
  workshopName: string;
  orderId: string;
  model: string | null;
  vehicleUnspecified: boolean;
  plate: string | null;
  event: PushEventKind;
}): PushPayload {
  const vehicle = vehicleLabel({
    model: input.model,
    vehicle_unspecified: input.vehicleUnspecified,
  });
  const moto = input.plate ? `${vehicle} · ${input.plate}` : vehicle;
  const messages: Record<PushEventKind, string> = {
    budget_pending: 'tem orçamento aguardando sua aprovação.',
    waiting_approval: 'tem orçamento aguardando sua aprovação.',
    waiting_client_part: 'está aguardando a peça que você comprou.',
    ready: 'está pronta para retirada.',
    in_service: 'entrou em serviço.',
  };
  return {
    title: input.workshopName || 'Guinho Moto Peças',
    body: `Sua moto (${moto}) ${messages[input.event]} Toque para acompanhar.`,
    tag: pushTagForOrder(input.orderId),
    // O service worker troca pelo link exato daquela OS, guardado no aparelho
    // ao ativar; o servidor nunca precisa guardar o token puro.
    url: '/cliente',
  };
}

export function isExpiredPushStatus(status: number | undefined): boolean {
  return status === 404 || status === 410;
}
