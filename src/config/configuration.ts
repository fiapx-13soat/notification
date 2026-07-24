import { registerAs } from '@nestjs/config';

/**
 * Namespace `app` — centraliza as env vars (12-factor). Mesmas chaves/defaults de antes;
 * as obrigatórias são exigidas no boot por env.validation.ts.
 */
export default registerAs('app', () => ({
  port: Number(process.env.PORT ?? '8080'),
  databaseUrl: process.env.DATABASE_URL ?? '',
  amqpUrl: process.env.AMQP_URL ?? '',
  smtpHost: process.env.SMTP_HOST ?? '',
  smtpPort: Number(process.env.SMTP_PORT ?? '587'),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER ?? '',
  smtpPass: process.env.SMTP_PASS ?? '',
  smtpFrom: process.env.SMTP_FROM ?? 'noreply@fiapx.com',
  sendTimeoutMs: Number(process.env.SEND_TIMEOUT ?? '10000'),
  coreInternalUrl: process.env.CORE_INTERNAL_URL ?? '',
  coreClientTimeoutMs: Number(process.env.CORE_CLIENT_TIMEOUT ?? '5000'),
  platformUrl: process.env.PLATFORM_URL ?? 'https://fiapx.com',
}));
