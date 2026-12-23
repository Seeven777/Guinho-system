import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { resolveOrCreateCustomer } from '@/lib/customers';
import { db, audit } from '@/lib/db';
import { buildOrderLink, dueDateOnlyInSaoPaulo, normalizeVehicle, normalizeWhatsapp } from '@/lib/pure';
import { generatePublicToken, hashToken } from '@/lib/public-token';
import { badRequest, noStore, optionalStr, readJson, str, validDueAt, validDueDate } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Nova OS rápida: só o nome é obrigatório. Nasce com o link público DESTA
 * OS (QR/WhatsApp mostram só o processo desta moto) e ligada à identidade
 * interna do cliente (carimbos). O token puro volta só nesta resposta;
 * o banco guarda apenas o hash.
 */
export async function POST(request: Request) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  const customerName = str(data.customer_name, 120);
  if (!customerName) return badRequest('Informe o nome do cliente.');

  const whatsappRaw = optionalStr(data.whatsapp, 30);
  const whatsapp = whatsappRaw ? normalizeWhatsapp(whatsappRaw) : null;
  if (whatsappRaw && !whatsapp) return badRequest('WhatsApp inválido. Confira DDD e número.');

  const dueAt = validDueAt(data.due_at);
  if (dueAt === undefined) return badRequest('Prazo inválido. Confira data e hora.');
  const legacyDueDate = validDueDate(data.due_date);
  if (legacyDueDate === undefined) return badRequest('Prazo inválido.');
  const dueDate = dueDateOnlyInSaoPaulo(dueAt, legacyDueDate);

  try {
    const customer = await resolveOrCreateCustomer({
      name: customerName,
      whatsapp,
    });
    const vehicle = normalizeVehicle(data);
    const publicToken = generatePublicToken();
    const rows = await db().query(
      `insert into service_orders
         (customer_id, customer_name, whatsapp, plate, model, vehicle_unspecified,
          complaint, notes, due_date, due_at, public_token_hash, token_created_at, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),$12)
       returning id`,
      [
        customer.id,
        customerName,
        whatsapp,
        optionalStr(data.plate, 12)?.toUpperCase() ?? null,
        vehicle.model,
        vehicle.vehicle_unspecified,
        optionalStr(data.complaint, 1000),
        optionalStr(data.notes, 1000),
        dueDate,
        dueAt,
        hashToken(publicToken),
        access.profile.id,
      ],
    );
    await audit(access.profile.id, 'order.created', {
      order_id: rows[0].id,
      customer_id: customer.id,
    });
    const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || new URL(request.url).origin;
    return NextResponse.json(
      {
        id: rows[0].id,
        customer_id: customer.id,
        vehicle_unspecified: vehicle.vehicle_unspecified,
        public_token: publicToken,
        public_link: buildOrderLink(origin, publicToken),
        public_link_fingerprint: hashToken(publicToken).slice(0, 16),
        has_public_link: true,
      },
      { status: 201, headers: noStore },
    );
  } catch (e) {
    console.error('[orders] create erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível criar a OS.' }, { status: 500 });
  }
}
