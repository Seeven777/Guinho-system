import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/access';
import { db, audit } from '@/lib/db';
import { normalizeWhatsapp } from '@/lib/pure';
import { badRequest, intInRange, noStore, optionalStr, readJson, str } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Ajustes da oficina — só admin altera. */
export async function PATCH(request: Request) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');

  const sets: string[] = ['updated_at = now()'];
  const params: unknown[] = [];
  const push = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  const tooLong = (value: unknown, max: number) =>
    typeof value === 'string' && value.trim().length > max;
  if ('workshop_name' in data) {
    if (tooLong(data.workshop_name, 120)) return badRequest('Nome da oficina muito longo.');
    const name = str(data.workshop_name, 120);
    if (!name) return badRequest('Informe o nome da oficina.');
    push('workshop_name', name);
  }
  if ('whatsapp' in data) {
    const raw = optionalStr(data.whatsapp, 30);
    const whatsapp = raw ? normalizeWhatsapp(raw) : null;
    if (raw && !whatsapp) return badRequest('WhatsApp da oficina inválido.');
    push('whatsapp', whatsapp);
  }
  if ('pix_key' in data) {
    if (tooLong(data.pix_key, 200)) return badRequest('Chave Pix muito longa. Confira e tente de novo.');
    push('pix_key', optionalStr(data.pix_key, 200));
  }
  if ('pix_receiver_name' in data) {
    if (tooLong(data.pix_receiver_name, 120)) return badRequest('Nome do recebedor muito longo.');
    push('pix_receiver_name', optionalStr(data.pix_receiver_name, 120));
  }
  if ('address' in data) {
    if (tooLong(data.address, 300)) return badRequest('Endereço muito longo.');
    const address = str(data.address, 300);
    if (!address) return badRequest('Informe o endereço.');
    push('address', address);
  }
  if ('maps_url' in data) {
    if (tooLong(data.maps_url, 500)) return badRequest('Link do Maps muito longo.');
    const url = str(data.maps_url, 500);
    if (url && !/^https:\/\//.test(url)) return badRequest('Link do Maps precisa começar com https://');
    push('maps_url', url);
  }
  if ('hours_text' in data) push('hours_text', str(data.hours_text, 200));
  if ('loyalty_goal' in data) {
    const goal = intInRange(data.loyalty_goal, 2, 50);
    if (goal === null) return badRequest('Meta de carimbos entre 2 e 50.');
    push('loyalty_goal', goal);
  }
  if ('loyalty_reward' in data) {
    const reward = str(data.loyalty_reward, 120);
    if (!reward) return badRequest('Informe a recompensa da fidelidade.');
    push('loyalty_reward', reward);
  }
  if ('loyalty_stamp_on' in data) {
    if (data.loyalty_stamp_on !== 'paid' && data.loyalty_stamp_on !== 'ready') {
      return badRequest('Regra de carimbo inválida.');
    }
    push('loyalty_stamp_on', data.loyalty_stamp_on);
  }
  if ('alerts_enabled' in data) {
    if (typeof data.alerts_enabled !== 'boolean') return badRequest('Avisos: valor inválido.');
    push('alerts_enabled', data.alerts_enabled);
  }
  if ('default_stock_minimum' in data) {
    const min = intInRange(data.default_stock_minimum, 0, 999_999);
    if (min === null) return badRequest('Estoque mínimo inválido.');
    push('default_stock_minimum', min);
  }
  params.push(access.profile.id);
  sets.push(`updated_by = $${params.length}`);

  try {
    await db().query(`update workshop_settings set ${sets.join(', ')} where id = 1`, params);
    await audit(access.profile.id, 'settings.updated', { fields: Object.keys(data) });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error('[settings] erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível salvar os ajustes.' }, { status: 500 });
  }
}
