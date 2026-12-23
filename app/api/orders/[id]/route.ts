import { NextResponse } from 'next/server';
import { requireAdmin, requireProfile } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { dueDateOnlyInSaoPaulo, isStatus, normalizeVehicle, normalizeWhatsapp } from '@/lib/pure';
import { resolveOrCreateCustomer } from '@/lib/customers';
import { syncLoyaltyStamp } from '@/lib/server-data';
import { notifyOrderStatus } from '@/lib/push';
import { badRequest, isUuid, noStore, optionalStr, readJson, str, validDueAt, validDueDate } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH: edita campos ou avança/volta status (1 toque).
 * Link público é em /api/orders/[id]/link (rotação/revogação por OS).
 */
export async function PATCH(request: Request, ctx: Ctx) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('OS inválida.');
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  try {
    const sets: string[] = ['updated_at = now()'];
    const params: unknown[] = [id];
    const push = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    let requestedStatus: string | null = null;
    if ('status' in data) {
      if (!isStatus(data.status)) return badRequest('Status inválido.');
      requestedStatus = data.status;
    }
    if ('customer_name' in data) {
      const name = str(data.customer_name, 120);
      if (!name) return badRequest('Informe o nome do cliente.');
      push('customer_name', name);
    }
    if ('whatsapp' in data) {
      const raw = optionalStr(data.whatsapp, 30);
      const whatsapp = raw ? normalizeWhatsapp(raw) : null;
      if (raw && !whatsapp) return badRequest('WhatsApp inválido. Confira DDD e número.');
      push('whatsapp', whatsapp);
    }
    if ('plate' in data) push('plate', optionalStr(data.plate, 12)?.toUpperCase() ?? null);
    if ('model' in data || 'vehicle_unspecified' in data) {
      const vehicle = normalizeVehicle(data);
      push('model', vehicle.model);
      push('vehicle_unspecified', vehicle.vehicle_unspecified);
    }
    if ('complaint' in data) push('complaint', optionalStr(data.complaint, 1000));
    if ('notes' in data) push('notes', optionalStr(data.notes, 1000));
    if ('due_at' in data || 'due_date' in data) {
      const dueAt = validDueAt(data.due_at);
      if (dueAt === undefined) return badRequest('Prazo inválido. Confira data e hora.');
      const legacyDueDate = validDueDate(data.due_date);
      if (legacyDueDate === undefined) return badRequest('Prazo inválido.');
      push('due_at', dueAt);
      push('due_date', dueDateOnlyInSaoPaulo(dueAt, legacyDueDate));
    }

    if (requestedStatus) {
      const current = await db().query('select status from service_orders where id = $1', [id]);
      if (!current.length) return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
      if (current[0].status !== requestedStatus) {
        push('status', requestedStatus);
        sets.push('status_changed_at = now()');
        sets.push(requestedStatus === 'entregue_paga' ? 'delivered_at = now()' : 'delivered_at = null');
      }
    }
    const rows = await db().query(
      `update service_orders set ${sets.join(', ')} where id = $1
       returning id, status, customer_id, customer_name, whatsapp`,
      params,
    );
    const statusChanged = Boolean(requestedStatus && rows[0].status === requestedStatus && sets.some((s) => s.startsWith('status =')));
    if (!rows.length) return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
    let customerId = (rows[0].customer_id as string) || null;

    // Edição de nome/WhatsApp mantém a identidade do cliente coerente:
    // WhatsApp novo de outro cliente reassocia a OS a ele (mesmos carimbos);
    // senão, atualiza nome/telefone do cliente atual.
    if ('customer_name' in data || 'whatsapp' in data) {
      const orderWhatsapp = (rows[0].whatsapp as string) || null;
      if (orderWhatsapp) {
        const resolved = await resolveOrCreateCustomer({
          name: String(rows[0].customer_name),
          whatsapp: orderWhatsapp,
        });
        if (resolved.id !== customerId) {
          await db().query('update service_orders set customer_id = $2 where id = $1', [
            id,
            resolved.id,
          ]);
          customerId = resolved.id;
        }
      } else if (customerId) {
        // Sem WhatsApp nesta OS: mantém a identidade e o telefone já
        // conhecidos do cliente; apagar aqui afetaria outras OS/carimbos.
        await db().query(
          'update customers set name = $2, updated_at = now() where id = $1',
          [customerId, String(rows[0].customer_name)],
        );
      } else {
        const resolved = await resolveOrCreateCustomer({
          name: String(rows[0].customer_name),
          whatsapp: null,
        });
        await db().query('update service_orders set customer_id = $2 where id = $1', [
          id,
          resolved.id,
        ]);
        customerId = resolved.id;
      }
    }

    if (statusChanged) {
      await syncLoyaltyStamp(id, access.profile.id);
      await notifyOrderStatus(id);
      await audit(access.profile.id, 'order.status_changed', { order_id: id, status: rows[0].status });
    }
    return NextResponse.json({ ok: true, status: rows[0].status }, { headers: noStore });
  } catch (e) {
    console.error('[orders] patch erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar a OS.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('OS inválida.');
  try {
    const rows = await db().query(
      `with stamp as (
         select id, account_id from loyalty_events
          where order_id = $1 and type = 'stamp'
       ), adjusted as (
         update loyalty_accounts a
            set stamps = greatest(0, a.stamps - 1), updated_at = now()
           from stamp s
          where a.id = s.account_id
         returning a.id
       ), removed_event as (
         delete from loyalty_events e using stamp s where e.id = s.id returning e.id
       )
       delete from service_orders where id = $1 returning id`,
      [id],
    );
    if (!rows.length) return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
    await audit(access.profile.id, 'order.deleted', { order_id: id });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[orders] delete erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível excluir a OS.' }, { status: 500 });
  }
}
