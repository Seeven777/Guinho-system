'use client';
import { authClient } from '@/lib/auth/client';
import { authErrorMessage } from '@/lib/auth/errors';

/**
 * Neon Auth (better_auth) com require_email_verification=true e método OTP:
 * após signUp NÃO há sessão imediata — é preciso confirmar o código enviado
 * ao e-mail (emailOtp.verifyEmail) e só então entrar (signIn.email).
 */
type OtpError = { code?: string; message?: string; status?: number };
type OtpClient = {
  emailOtp: {
    sendVerificationOtp: (args: { email: string; type: 'email-verification' }) => Promise<{ error?: OtpError | null }>;
    verifyEmail: (args: { email: string; otp: string }) => Promise<{ error?: OtpError | null }>;
  };
};

const otp = () => (authClient as unknown as OtpClient).emailOtp;

export async function sendEmailOtp(email: string): Promise<void> {
  const result = await otp().sendVerificationOtp({ email, type: 'email-verification' });
  if (result.error) throw new Error(authErrorMessage(result.error, 'Não foi possível enviar o código. Tente de novo em instantes.'));
}

export async function verifyEmailOtp(email: string, code: string): Promise<void> {
  const result = await otp().verifyEmail({ email, otp: code.trim() });
  if (result.error) throw new Error(authErrorMessage(result.error, 'Código inválido ou expirado. Confira o e-mail e tente de novo.'));
}

export function looksLikeUnverified(message: string | undefined): boolean {
  return /verif|not verified|email.*confirm/i.test(message || '');
}
