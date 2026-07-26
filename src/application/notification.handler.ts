import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ConsumeMessage } from 'amqplib';
import { v4 as uuidv4 } from 'uuid';

import { EventEnvelope, ProcessingFailedPayload } from '../domain';
import { NotificationRepository } from '../infra/database/notification.repository';
import { CoreClientService } from '../infra/core-client/core-client.service';
import { EmailService } from '../infra/email/email.service';
import { RabbitMQService } from '../infra/messaging/rabbitmq.service';
import { buildSuccessEmail, buildFailureEmail } from '../infra/email/templates';
import { maskEmail } from '../common/logger';
import { runWithCorrelation, addEventFields } from '../common/correlation-context';
import { emitCanonicalEvent } from '../common/canonical-event';
import {
  notificationsSentCounter,
  notificationsFailedCounter,
  notificationDuration,
} from '../interfaces/metrics.controller';

@Injectable()
export class NotificationHandler implements OnModuleInit {
  private readonly logger = new Logger(NotificationHandler.name);
  private readonly platformUrl: string;

  constructor(
    private readonly repository: NotificationRepository,
    private readonly coreClient: CoreClientService,
    private readonly emailService: EmailService,
    private readonly rabbitMQ: RabbitMQService,
    config: ConfigService,
  ) {
    this.platformUrl = config.get<string>('app.platformUrl', 'https://fiapx.com');
  }

  async onModuleInit(): Promise<void> {
    await this.rabbitMQ.waitUntilReady();
    await this.rabbitMQ.consume((msg) => this.handleMessage(msg));
  }

  private async handleMessage(msg: ConsumeMessage): Promise<void> {
    const content = JSON.parse(msg.content.toString()) as EventEnvelope;
    const { correlationId } = content;
    // roda no escopo do correlationId da mensagem: os logs (via StructuredLogger) o carregam
    // automaticamente pelo ALS, como no fiapx-core
    await runWithCorrelation(correlationId, async () => {
      const start = Date.now();
      const attempt = Number(msg.properties.headers?.['x-retry-count'] ?? 0);
      addEventFields({
        eventType: content.eventType,
        jobId: (content.payload as { jobId?: string })?.jobId,
      });
      let outcome: 'ok' | 'error' = 'ok';
      try {
        await this.process(content);
      } catch (err) {
        outcome = 'error';
        throw err; // deixa o consumer decidir retry/DLQ
      } finally {
        // um evento canônico por consumo, com o contexto de negócio acumulado
        emitCanonicalEvent({
          event: 'notification_consumed',
          attempt,
          outcome,
          durationMs: Date.now() - start,
        });
      }
    });
  }

  private async process(content: EventEnvelope): Promise<void> {
    const { eventType, correlationId, payload } = content;

    const jobId = (payload as { jobId?: string }).jobId;
    if (!jobId) {
      this.logger.warn({ message: 'Message without jobId, discarding', eventType });
      return;
    }

    // CA-N03: Idempotência por jobId + eventType
    const alreadySent = await this.repository.existsSent(jobId, eventType);
    if (alreadySent) {
      this.logger.log({ message: 'Duplicate event, skipping', jobId, eventType });
      return;
    }

    // e-mail não circula no broker (LGPD): resolve o destinatário via Core
    const info = await this.coreClient.getNotificationInfo(jobId, correlationId);

    let emailContent: { subject: string; html: string };

    if (eventType === 'ProcessingCompleted') {
      emailContent = buildSuccessEmail(info.videoFilename, this.platformUrl, info.downloadUrl);
    } else if (eventType === 'ProcessingFailed') {
      const failPayload = payload as ProcessingFailedPayload;
      // CA-N02: motivo amigável, nunca stack trace
      const reason = failPayload.errorMessage || 'Ocorreu um erro durante o processamento.';
      emailContent = buildFailureEmail(info.videoFilename, reason);
    } else {
      this.logger.warn({ message: 'Unknown event type, discarding', eventType });
      return;
    }

    const endTimer = notificationDuration.startTimer();
    try {
      // CA-N06: timeout explícito por envio (no EmailService)
      await this.emailService.send({
        to: info.ownerEmail,
        subject: emailContent.subject,
        html: emailContent.html,
      });

      await this.repository.insertSent({
        jobId,
        eventType,
        channel: 'email',
        recipient: info.ownerEmail,
      });

      // CA-N05: publicar/logar NotificationSent
      await this.rabbitMQ.publishNotificationSent({
        eventId: uuidv4(),
        jobId,
        correlationId,
        recipient: maskEmail(info.ownerEmail),
      });

      notificationsSentCounter.inc({ event_type: eventType });
      endTimer();

      this.logger.log({
        message: 'Notification sent',
        jobId,
        eventType,
        recipient: maskEmail(info.ownerEmail),
      });
    } catch (err) {
      // re-lança para o consumer decidir retry/DLQ; a contagem de falha é aqui
      notificationsFailedCounter.inc({ event_type: eventType });
      throw err;
    }
  }
}
