import { EmailService } from '../../../src/infra/email/email.service';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

jest.mock('nodemailer');

/**
 * O EmailService envolve o nodemailer. O valor de teste está em: (1) o transporter
 * ser montado com timeouts explícitos — sem eles um SMTP mudo penduraria o consumo;
 * (2) o auth só ser passado quando há usuário e senha; (3) a falha de envio
 * propagar (o handler conta com isso para não marcar SENT indevidamente).
 */
describe('EmailService', () => {
  const sendMail = jest.fn();
  const verify = jest.fn();

  const build = (over: Record<string, string> = {}): EmailService => {
    (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail, verify });
    const config = {
      get: (key: string, fallback?: string) => over[key] ?? fallback,
      getOrThrow: (key: string) => over[key] ?? 'mailpit',
    } as any as ConfigService;
    const svc = new EmailService(config);
    svc.onModuleInit();
    return svc;
  };

  beforeEach(() => jest.clearAllMocks());

  it('configura o transporter com timeouts explícitos', () => {
    build({ SMTP_HOST: 'mailpit', SMTP_PORT: '1025', SEND_TIMEOUT: '10000' });
    const opts = (nodemailer.createTransport as jest.Mock).mock.calls[0][0];
    expect(opts.host).toBe('mailpit');
    expect(opts.port).toBe(1025);
    expect(opts.connectionTimeout).toBe(10000);
    expect(opts.socketTimeout).toBe(10000);
    expect(opts.greetingTimeout).toBe(10000);
  });

  it('omite auth quando não há usuário/senha (Mailpit local)', () => {
    build({ SMTP_HOST: 'mailpit' });
    expect((nodemailer.createTransport as jest.Mock).mock.calls[0][0].auth).toBeUndefined();
  });

  it('passa auth quando usuário e senha existem (SES na AWS)', () => {
    build({ SMTP_HOST: 'email-smtp.amazonaws.com', SMTP_USER: 'AKIA', SMTP_PASS: 'secret' });
    expect((nodemailer.createTransport as jest.Mock).mock.calls[0][0].auth).toEqual({
      user: 'AKIA',
      pass: 'secret',
    });
  });

  it('envia do endereço configurado', async () => {
    sendMail.mockResolvedValue(undefined);
    const svc = build({ SMTP_HOST: 'mailpit', SMTP_FROM: 'noreply@fiapx.local' });
    await svc.send({ to: 'u@test.com', subject: 'S', html: '<b>x</b>' });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'noreply@fiapx.local', to: 'u@test.com', subject: 'S' }),
    );
  });

  it('propaga a falha de envio em vez de engolir', async () => {
    sendMail.mockRejectedValue(new Error('SMTP 550'));
    const svc = build({ SMTP_HOST: 'mailpit' });
    await expect(svc.send({ to: 'u@test.com', subject: 'S', html: 'x' })).rejects.toThrow('SMTP 550');
  });

  it('isHealthy reflete o verify do transporter', async () => {
    const svc = build({ SMTP_HOST: 'mailpit' });
    verify.mockResolvedValueOnce(true);
    await expect(svc.isHealthy()).resolves.toBe(true);
    verify.mockRejectedValueOnce(new Error('down'));
    await expect(svc.isHealthy()).resolves.toBe(false);
  });
});
