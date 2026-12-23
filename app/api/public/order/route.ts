import { NextResponse } from 'next/server';
import { db, audit } from '@/lib/db';
import { GENERIC_PUBLIC_ERROR, handlePublicOrder } from '@/lib/public-order';
import { isValidPublicToken } from '@/lib/pure';
import { rateLimited } from '@/lib/rate-limit';
import { getSettings } from '@/lib/server-data';
import { vapidPublicKey } from '@/lib/push';
import { badRequest, noStore, readJson } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Processo público de UMA moto, sem login: só pelo token daquela OS
 * (QR/WhatsApp). Sem código genérico, sem lista, sem outras OS.
 * Erro genérico para token inválido/revogado/inexistente. Rate-limit por IP.
 */
export async function POST(request: Request) {
  if (rateLimited(request, 'public-order', 30)) {
    return NextResponse.json(
      { error: 'Muitas tentativas. Aguarde um minuto e tente de novo.' },
      { status: 429, headers: noStore },
    );
  }
  const data = await readJson(request);
  if (!data) return badRequest('Dados inválidos.');
  // Sem token de OS válido, nem toca no banco: código genérico não abre nada.
  if (!isValidPublicToken(data.token)) {
    return NextResponse.json({ error: GENERIC_PUBLIC_ERROR }, { status: 404, headers: noStore });
  }

  try {
    const settings = await getSettings();
    const result = await handlePublicOrder({
      query: (sql, params) =>
        db().query(sql, params) as Promise<Record<string, unknown>[]>,
      settings,
      data,
      vapidPublicKey: vapidPublicKey(),
      audit: (action, meta) => audit(null, action, meta),
    });
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (e) {
    console.error('[public/order] erro', e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: 'Não foi possível consultar agora. Tente de novo.' },
      { status: 500, headers: noStore },
    );
  }
}
