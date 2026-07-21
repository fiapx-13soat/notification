import { Logger } from '@nestjs/common';

/**
 * Mascara e-mail para log (LGPD).
 * "joao@gmail.com" → "j***@gmail.com"
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.length > 0 ? local[0] : '';
  return `${visible}***@${domain}`;
}

export function createStructuredLog(
  logger: Logger,
  level: 'log' | 'warn' | 'error',
  message: string,
  meta: Record<string, unknown>,
): void {
  const entry = { message, ...meta, timestamp: new Date().toISOString() };
  logger[level](JSON.stringify(entry));
}
