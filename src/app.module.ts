import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import configuration from './config/configuration';
import { validateEnv } from './config/env.validation';
import { NotificationRepository } from './infra/database/notification.repository';
import { MigrationsService } from './infra/migrations.service';
import { RabbitMQService } from './infra/messaging/rabbitmq.service';
import { EmailService } from './infra/email/email.service';
import { CoreClientService } from './infra/core-client/core-client.service';

import { NotificationHandler } from './application/notification.handler';

import { HealthController } from './interfaces/health.controller';
import { MetricsController } from './interfaces/metrics.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, load: [configuration], validate: validateEnv })],
  controllers: [HealthController, MetricsController],
  providers: [
    MigrationsService,
    NotificationRepository,
    RabbitMQService,
    EmailService,
    CoreClientService,
    NotificationHandler,
  ],
})
export class AppModule {}
