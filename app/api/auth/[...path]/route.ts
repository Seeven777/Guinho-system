import { getAuth } from '@/lib/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ path: string[] }> };

// Lazy para o build não exigir env de auth (equivalente a exportar auth.handler()).
export async function GET(request: Request, ctx: Ctx) {
  return getAuth().handler().GET(request, ctx);
}

export async function POST(request: Request, ctx: Ctx) {
  return getAuth().handler().POST(request, ctx);
}
