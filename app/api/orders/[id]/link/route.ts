import { NextResponse } from 'next/server';
import { requireProfile } from '@/lib/access';
import { audit } from '@/lib/db';
import {
  getOrderLinkState, revokeOrderToken, rotateOrderToken, tokenFingerprint,
} from '@/lib/order-link';
import { buildOrderLink } from '@/lib/pure';
import { badRequest, isUuid, noStore, readJson } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST { action: 'rotate' | 'revoke' } — link público DESTA OS.
 * rotate: gera link novo desta moto (o anterior para de funcionar na hora)
 * e retorna o token puro uma única vez, para o QR/WhatsApp neste aparelho.
 * revoke: desliga o link desta OS sem gerar outro. Outras OS do mesmo
 * cliente não são afetadas.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await requireProfile();
  if ('error' in access) return access.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return badRequest('OS inválida.');
  const data = await readJson(request);
  if (!data || (data.action !== 'rotate' && data.action !== 'revoke')) {
    return badRequest('Ação inválida.');
  }

  try {
    const state = await getOrderLinkState(id);
    if (!state) {
      return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
    }
    if (data.action === 'revoke') {
      await revokeOrderToken(id);
      await audit(access.profile.id, 'order.link_revoked', { order_id: id });
      return NextResponse.json({ ok: true, has_public_link: false }, { headers: noStore });
    }
    const token = await rotateOrderToken(id);
    if (!token) {
      return NextResponse.json({ error: 'OS não encontrada.' }, { status: 404 });
    }
    await audit(access.profile.id, 'order.link_rotated', { order_id: id });
    const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || new URL(request.url).origin;
    return NextResponse.json(
      {
        ok: true,
        has_public_link: true,
        public_token: token,
        public_link: buildOrderLink(origin, token),
        public_link_fingerprint: tokenFingerprint(token),
      },
      { headers: noStore },
    );
  } catch (e) {
    console.error('[orders/link] erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível atualizar o link.' }, { status: 500 });
  }
}
