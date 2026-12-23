// Rate-limit simples em memória (por instância) para o endpoint público. Não substitui proteção de borda, mas segura abuso
// óbvio de força bruta em token/código.
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimited(
  request: Request,
  bucket: string,
  limit = 30,
  windowMs = 60_000,
): boolean {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'desconhecido';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 5000) buckets.clear();
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}
