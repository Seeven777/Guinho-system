import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

let sql: NeonQueryFunction<false, false> | null = null;

export function db() {
  if (!sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL não configurada');
    sql = neon(url);
  }
  return sql;
}

export async function audit(actorId: string | null, action: string, details: Record<string, unknown> = {}) {
  try {
    await db().query('insert into audit_logs(actor_id, action, details) values ($1,$2,$3::jsonb)', [
      actorId,
      action,
      JSON.stringify(details),
    ]);
  } catch {
    // Auditoria nunca derruba a operação principal.
  }
}
