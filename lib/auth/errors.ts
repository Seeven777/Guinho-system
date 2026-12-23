type AuthErrorLike = {
  code?: string;
  message?: string;
  status?: number;
} | null | undefined;

/**
 * Traduz erros conhecidos do Neon Auth/Better Auth sem esconder a causa.
 * Erros desconhecidos viram uma mensagem genérica em português; o detalhe
 * técnico continua disponível no console/rede para diagnóstico.
 */
export function authErrorMessage(error: AuthErrorLike, fallback: string): string {
  const code = (error?.code || '').toUpperCase();
  const message = (error?.message || '').toLowerCase();
  const haystack = `${code} ${message}`;

  if (/INVALID_ORIGIN|MISSING_OR_NULL_ORIGIN|MISSING_ORIGIN|invalid origin|missing origin/.test(haystack)) {
    return 'Este endereço ainda não está autorizado para entrar. Avise o responsável pelo sistema.';
  }
  if (/INVALID_EMAIL_OR_PASSWORD|invalid email or password|invalid credentials|user not found|password.*incorrect/.test(haystack)) {
    return 'E-mail ou senha inválidos.';
  }
  if (/USER_ALREADY_EXISTS|already exists|already registered|email.*in use/.test(haystack)) {
    return 'Já existe uma conta com este e-mail. Use “Já tenho conta”.';
  }
  if (/EMAIL_NOT_VERIFIED|not verified|verify your email|email.*confirm/.test(haystack)) {
    return 'Confirme o código enviado ao seu e-mail para continuar.';
  }
  if (/PASSWORD_TOO_SHORT|password.*at least|password.*too short/.test(haystack)) {
    return 'A senha precisa ter pelo menos 10 caracteres.';
  }
  if (/PASSWORD_TOO_WEAK|password.*weak|password.*stronger/.test(haystack)) {
    return 'Escolha uma senha mais forte, com pelo menos 10 caracteres.';
  }
  if (/INVALID_OTP|invalid otp|invalid code|otp.*expired|code.*expired|too many attempts/.test(haystack)) {
    return 'Código inválido ou expirado. Confira o e-mail e tente de novo.';
  }
  if (/INVALID_TOKEN|invalid token|token.*expired|expired token/.test(haystack)) {
    return 'Link inválido ou expirado. Solicite um novo no login.';
  }
  if (/RATE_LIMIT|too many requests|rate limit/.test(haystack) || error?.status === 429) {
    return 'Muitas tentativas em pouco tempo. Aguarde um pouco e tente de novo.';
  }
  if (/SIGN_UP_DISABLED|sign up.*disabled|signup.*disabled/.test(haystack)) {
    return 'A criação de contas está desativada no momento.';
  }
  if (/INVALID_EMAIL|invalid email/.test(haystack)) {
    return 'Informe um e-mail válido.';
  }
  if (/failed to fetch|network|networkerror|load failed/.test(haystack)) {
    return 'Não foi possível conectar agora. Confira sua internet e tente de novo.';
  }

  return fallback;
}
