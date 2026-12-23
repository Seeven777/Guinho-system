import { createNeonAuth } from '@neondatabase/auth/next/server';

// Lazy: o build não exige env de auth; em runtime, sem env, falha fechado.
type NeonAuth = ReturnType<typeof createNeonAuth>;
let instance: NeonAuth | null = null;

export function getAuth(): NeonAuth {
  if (!instance) {
    const baseUrl = process.env.DATABASE_NEON_AUTH_BASE_URL || process.env.NEON_AUTH_BASE_URL;
    const secret = process.env.NEON_AUTH_COOKIE_SECRET;
    if (!baseUrl) throw new Error('DATABASE_NEON_AUTH_BASE_URL não configurada');
    if (!secret) throw new Error('NEON_AUTH_COOKIE_SECRET não configurada');
    instance = createNeonAuth({ baseUrl, cookies: { secret } });
  }
  return instance;
}

export async function sessionUser(): Promise<{ id: string; email: string; name: string; emailVerified: boolean } | null> {
  try {
    // Timeout: auth lento/fora do ar não pode travar o painel.
    const { data } = await Promise.race([
      getAuth().getSession(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('auth timeout')), 8000),
      ),
    ]);
    const user = data?.user;
    if (!user?.id || !user.email) return null;
    return {
      id: user.id,
      email: user.email.trim().toLowerCase(),
      name: user.name || '',
      emailVerified: user.emailVerified === true,
    };
  } catch {
    return null;
  }
}
