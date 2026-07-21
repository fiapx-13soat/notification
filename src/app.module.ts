import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { NotificationRepository } from './infra/database/notification.repository';
import { RabbitMQService } from './infra/messaging/rabbitmq.service';
import { EmailService } from './infra/email/email.service';
import { CoreClientService } from './infra/core-client/core-client.service';

import { NotificationHandler } from './application/notification.handler';

import { HealthController } from './interfaces/health.controller';
import { MetricsController } from './interfaces/metrics.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
  ],
  controllers: [HealthController, MetricsController],
  providers: [
    NotificationRepository,
    RabbitMQService,
    EmailService,
    CoreClientService,
    NotificationHandler,
  ],
})
export class AppModule {}
