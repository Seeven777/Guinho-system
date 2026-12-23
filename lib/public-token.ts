// Token longo e aleatório do link público de UMA OS.
// O texto puro só aparece ao gerar/rotacionar e fica no aparelho da oficina;
// o banco guarda apenas o hash SHA-256.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 bytes aleatórios em base64url (43 caracteres, ~256 bits). */
export function generatePublicToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Compara um token puro com o hash guardado, em tempo constante. */
export function tokenMatchesHash(token: string, expectedHash: string | null | undefined): boolean {
  if (!token || !expectedHash) return false;
  const actual = Buffer.from(hashToken(token), 'utf8');
  const expected = Buffer.from(expectedHash, 'utf8');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
