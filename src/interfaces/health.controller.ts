import { Controller, Get, HttpCode, ServiceUnavailableException } from '@nestjs/common';
import { NotificationRepository } from '../infra/database/notification.repository';
import { RabbitMQService } from '../infra/messaging/rabbitmq.service';
import { EmailService } from '../infra/email/email.service';

@Controller()
export class HealthController {
  constructor(
    private readonly db: NotificationRepository,
    private readonly rabbit: RabbitMQService,
    private readonly email: EmailService,
  ) {}

  /** Liveness — o processo está vivo. */
  @Get('health')
  @HttpCode(200)
  health(): { status: string } {
    return { status: 'ok' };
  }

  /** Readiness — todas as dependências acessíveis. */
  @Get('ready')
  async ready(): Promise<{ status: string; checks: Record<string, boolean> }> {
    const [dbOk, rabbitOk] = await Promise.all([
      this.db.isHealthy(),
      this.rabbit.isHealthy(),
    ]);

    const checks = { database: dbOk, rabbitmq: rabbitOk };
    const allOk = dbOk && rabbitOk;

    if (!allOk) {
      throw new ServiceUnavailableException({ status: 'unavailable', checks });
    }

    return { status: 'ok', checks };
  }
}
