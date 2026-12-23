import { isValidDateOnly } from './pure.ts';

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > 65_536) return null;
    const text = await request.text();
    if (text.length > 65_536) return null;
    const data = JSON.parse(text) as unknown;
    return data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export function str(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function optionalStr(value: unknown, max = 500): string | null {
  const s = str(value, max);
  return s ? s : null;
}

export function intInRange(value: unknown, min: number, max: number): number | null {
  // JSON de verdade: "1", true e null não viram número por acidente.
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function validDueDate(value: unknown): string | null | undefined {
  if (value === null || value === '' || value === undefined) return null;
  // 2026-02-31 não existe: não deixar o Date "corrigir" para março.
  return isValidDateOnly(value) ? value : undefined;
}


/** Prazo real com hora (ISO). null = sem prazo; undefined = inválido. */
export function validDueAt(value: unknown): string | null | undefined {
  if (value === null || value === '' || value === undefined) return null;
  if (typeof value !== 'string' || value.length > 40) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const year = date.getUTCFullYear();
  if (year < 2020 || year > 2100) return undefined;
  return date.toISOString();
}
