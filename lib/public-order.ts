// Processo público de UMA OS, acessado só pelo token daquela OS.
// Serviço com query injetável para testes com banco fake (sem Neon real).
// Regras de escopo:
// - token resolve exatamente uma OS (hash, não revogado, não exemplo);
// - qualquer order_id enviado pelo cliente precisa ser o da OS do token,
//   senão a resposta é o mesmo erro genérico de link inválido;
// - aprovar/recusar só altera item da OS do token (where order_id = token);
// - a resposta não traz fidelidade, telefone, notas internas,
//   nem qualquer dado de outra OS/cliente.
import {
  isValidPublicToken, nextStepForClient, orderTotals, vehicleLabel, type OrderStatus,
} from './pure.ts';
import { hashToken } from './public-token.ts';
import { pushTagForOrder } from './push-core.ts';

export type QueryFn = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export const GENERIC_PUBLIC_ERROR = 'Link não encontrado. Peça um link novo para a oficina.';

export type PublicOrderResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; body: { error: string } };

type SettingsLike = {
  workshop_name: string;
  address: string;
  hours_text: string;
  maps_url: string | null;
  whatsapp: string | null;
  pix_key: string | null;
  pix_receiver_name: string | null;
};

function generic(): PublicOrderResult {
  return { ok: false, status: 404, body: { error: GENERIC_PUBLIC_ERROR } };
}

async function findOrderByToken(query: QueryFn, token: string) {
  const rows = await query(
    `select id, customer_name, plate, model, vehicle_unspecified, complaint, status,
            due_date, due_at, created_at, status_changed_at, delivered_at
       from service_orders
      where public_token_hash = $1 and token_revoked_at is null and is_example = false
      limit 1`,
    [hashToken(token)],
  );
  return rows[0];
}

async function buildView(
  query: QueryFn,
  settings: SettingsLike,
  order: Record<string, unknown>,
  vapidPublicKey: string | null = null,
): Promise<Record<string, unknown>> {
  const [itemRows, paymentRows] = await Promise.all([
    query(
      `select id, kind, description, origin, quantity, unit_price_cents, approval, decided_at, decided_by
         from order_items where order_id = $1 order by sort_order, created_at`,
      [order.id],
    ),
    query(
      'select coalesce(sum(amount_cents),0)::int as paid from payments where order_id = $1',
      [order.id],
    ),
  ]);
  const items = itemRows.map((r) => ({
    id: String(r.id),
    kind: r.kind,
    description: String(r.description),
    origin: r.origin,
    quantity: Number(r.quantity),
    unit_price_cents: Number(r.unit_price_cents),
    approval: r.approval,
    decided_at: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null,
    decided_by: r.decided_by || null,
  }));
  const paid = Number(paymentRows[0]?.paid || 0);
  const totals = orderTotals(
    items as { quantity: number; unit_price_cents: number; approval: 'pendente' | 'aprovado' | 'recusado' }[],
    paid,
  );
  const status = order.status as OrderStatus;
  const model = (order.model as string) || null;
  const vehicleUnspecified = Boolean(order.vehicle_unspecified);
  return {
    workshop: {
      name: settings.workshop_name,
      address: settings.address,
      hours_text: settings.hours_text,
      maps_url: settings.maps_url || null,
      whatsapp: settings.whatsapp,
      // Pix só quando há saldo nesta OS: nada além do necessário.
      pix_key: totals.balanceCents > 0 ? settings.pix_key : null,
      pix_receiver_name: totals.balanceCents > 0 ? settings.pix_receiver_name : null,
    },
    order: {
      customer_name: String(order.customer_name),
      plate: (order.plate as string) || null,
      model,
      vehicle_unspecified: vehicleUnspecified,
      vehicle_label: vehicleLabel({ model, vehicle_unspecified: vehicleUnspecified }),
      complaint: (order.complaint as string) || null,
      status,
      due_at: order.due_at
        ? (order.due_at instanceof Date ? order.due_at.toISOString() : String(order.due_at))
        : null,
      due_date: order.due_date
        ? order.due_date instanceof Date
          ? order.due_date.toISOString().slice(0, 10)
          : String(order.due_date).slice(0, 10)
        : null,
      created_at: new Date(String(order.created_at)).toISOString(),
      status_changed_at: new Date(String(order.status_changed_at)).toISOString(),
      next_step: nextStepForClient({
        status,
        pendingItems: totals.pendingCount,
        balanceCents: totals.balanceCents,
      }),
    },
    items,
    push: {
      vapid_public_key: vapidPublicKey,
      push_tag: pushTagForOrder(String(order.id)),
    },
    totals: {
      approved_cents: totals.approvedCents,
      pending_cents: totals.pendingCents,
      paid_cents: totals.paidCents,
      balance_cents: totals.balanceCents,
      pending_count: totals.pendingCount,
    },
  };
}

export async function handlePublicOrder(input: {
  query: QueryFn;
  settings: SettingsLike;
  data: Record<string, unknown>;
  vapidPublicKey?: string | null;
  audit?: (action: string, meta: Record<string, unknown>) => Promise<void>;
}): Promise<PublicOrderResult> {
  const { query, settings, data } = input;
  const token = typeof data.token === 'string' ? data.token : '';
  // Sem código genérico: só o link da OS abre o processo.
  if (!isValidPublicToken(token)) return generic();

  const order = await findOrderByToken(query, token);
  if (!order) return generic();

  // Trocar o ID na requisição não muda o escopo: ou é a OS do token, ou nada.
  if (data.order_id !== undefined && String(data.order_id) !== String(order.id)) {
    return generic();
  }

  if (data.action === 'decide') {
    const itemId = typeof data.item_id === 'string' ? data.item_id : '';
    const decision = data.decision;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(itemId) || (decision !== 'aprovado' && decision !== 'recusado')) {
      return { ok: false, status: 400, body: { error: 'Decisão inválida.' } };
    }
    if (order.status === 'entregue_paga' || order.status === 'pronta') {
      return {
        ok: false,
        status: 409,
        body: { error: 'Esta moto já está pronta ou foi entregue. Fale com a oficina.' },
      };
    }
    const rows = await query(
      `update order_items
          set approval = $3, decided_at = now(), decided_by = 'cliente', updated_at = now()
        where id = $1 and order_id = $2
          and (approval = 'pendente' or decided_by = 'cliente')
        returning id`,
      [itemId, order.id, decision],
    );
    if (!rows.length) {
      // Item de outra OS, já decidido ou inexistente: mesma resposta, sem vazar.
      return {
        ok: false,
        status: 409,
        body: { error: 'Este item não pode ser alterado pelo link. Fale com a oficina.' },
      };
    }
    await query(
      `update service_orders
          set status = case
                when exists (
                  select 1 from order_items
                   where order_id = $1 and approval = 'aprovado'
                ) then 'em_servico'
                else 'diagnosticando'
              end,
              status_changed_at = case
                when status = (case
                  when exists (
                    select 1 from order_items
                     where order_id = $1 and approval = 'aprovado'
                  ) then 'em_servico' else 'diagnosticando' end)
                then status_changed_at else now() end,
              updated_at = now()
        where id = $1
          and status in ('aguardando_aprovacao', 'diagnosticando', 'em_servico')
          and not exists (select 1 from order_items where order_id = $1 and approval = 'pendente')
        returning id`,
      [order.id],
    );
    await input.audit?.('public.item_decided', {
      order_id: order.id, item_id: itemId, decision,
    });
    const fresh = await findOrderByToken(query, token);
    if (!fresh) return generic();
    return { ok: true, status: 200, body: await buildView(query, settings, fresh, input.vapidPublicKey || null) };
  }

  if (data.action !== undefined) {
    return { ok: false, status: 400, body: { error: 'Ação inválida.' } };
  }
  return { ok: true, status: 200, body: await buildView(query, settings, order, input.vapidPublicKey || null) };
}
