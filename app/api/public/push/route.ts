import { NextResponse } from 'next/server';
import { db, audit } from '@/lib/db';
import { handlePublicPush } from '@/lib/push-public';
import { vapidPublicKey } from '@/lib/push';
import { rateLimited } from '@/lib/rate-limit';
import { noStore, readJson } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Assinatura de avisos só da OS do token. Sem login do cliente. */
export async function POST(request: Request) {
  if (rateLimited(request, 'public-push', 20)) {
    return NextResponse.json(
      { error: 'Muitas tentativas. Aguarde um minuto.' },
      { status: 429, headers: noStore },
    );
  }
  const data = await readJson(request);
  if (!data) {
    return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400, headers: noStore });
  }
  try {
    const result = await handlePublicPush({
      query: (sql, params) => db().query(sql, params as never[]),
      data,
      vapidPublicKey: vapidPublicKey(),
      userAgent: request.headers.get('user-agent'),
    });
    if (result.ok && (data.action === 'subscribe' || data.action === 'unsubscribe')) {
      await audit(null, `public.push_${String(data.action)}`, {});
    }
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (e) {
    console.error('[public/push] erro', e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: 'Não foi possível atualizar as notificações.' },
      { status: 500, headers: noStore },
    );
  }
}
