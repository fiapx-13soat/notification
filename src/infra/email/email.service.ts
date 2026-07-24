import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
}

@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);
  private transporter!: Transporter;
  private readonly fromAddress: string;
  private readonly sendTimeout: number;

  constructor(private readonly config: ConfigService) {
    this.fromAddress = config.get<string>('app.smtpFrom', 'noreply@fiapx.com');
    this.sendTimeout = config.get<number>('app.sendTimeoutMs', 10000);
  }

  onModuleInit(): void {
    this.transporter = nodemailer.createTransport({
      host: this.config.getOrThrow<string>('app.smtpHost'),
      port: this.config.get<number>('app.smtpPort', 587),
      secure: this.config.get<boolean>('app.smtpSecure', false),
      auth: this.getAuth(),
      connectionTimeout: this.sendTimeout,
      greetingTimeout: this.sendTimeout,
      socketTimeout: this.sendTimeout,
    });
  }

  async send(params: SendEmailParams): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.sendTimeout);

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: params.to,
        subject: params.subject,
        html: params.html,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(
        JSON.stringify({ message: 'Email send failed', to: params.to, error: msg }),
      );
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.transporter.verify();
      return true;
    } catch {
      return false;
    }
  }

  private getAuth(): { user: string; pass: string } | undefined {
    const user = this.config.get<string>('app.smtpUser');
    const pass = this.config.get<string>('app.smtpPass');
    if (user && pass) return { user, pass };
    return undefined;
  }
}
