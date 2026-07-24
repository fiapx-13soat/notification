/**
 * Mascara e-mail para log (LGPD).
 * "joao@gmail.com" → "j***@gmail.com"
 *
 * O log estruturado em si é o StructuredLogger (common/structured-logger.ts), igual ao fiapx-core:
 * JSON com correlationId propagado por AsyncLocalStorage.
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.length > 0 ? local[0] : '';
  return `${visible}***@${domain}`;
}
