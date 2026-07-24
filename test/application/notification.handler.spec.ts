import { NotificationHandler } from '../../src/application/notification.handler';
import { NotificationRepository } from '../../src/infra/database/notification.repository';
import { CoreClientService } from '../../src/infra/core-client/core-client.service';
import { EmailService } from '../../src/infra/email/email.service';
import { RabbitMQService } from '../../src/infra/messaging/rabbitmq.service';
import { ConfigService } from '@nestjs/config';
import type { ConsumeMessage } from 'amqplib';
import {
  notificationsSentCounter,
  notificationsFailedCounter,
} from '../../src/interfaces/metrics.controller';

function makeMsg(eventType: string, payload: Record<string, unknown>): ConsumeMessage {
  const envelope = {
    eventType,
    schemaVersion: 1,
    eventId: 'evt-1',
    occurredAt: new Date().toISOString(),
    correlationId: 'corr-1',
    payload,
  };
  return {
    content: Buffer.from(JSON.stringify(envelope)),
    fields: { routingKey: 'job.completed' } as any,
    properties: { headers: {} } as any,
  } as ConsumeMessage;
}

describe('NotificationHandler', () => {
  let handler: NotificationHandler;
  let repo: jest.Mocked<NotificationRepository>;
  let coreClient: jest.Mocked<CoreClientService>;
  let emailService: jest.Mocked<EmailService>;
  let rabbitMQ: jest.Mocked<RabbitMQService>;

  beforeEach(() => {
    repo = {
      existsSent: jest.fn().mockResolvedValue(false),
      insertSent: jest.fn().mockResolvedValue({}),
    } as any;

    coreClient = {
      getNotificationInfo: jest.fn().mockResolvedValue({
        ownerEmail: 'user@test.com',
        videoFilename: 'video.mp4',
      }),
    } as any;

    emailService = {
      send: jest.fn().mockResolvedValue(undefined),
    } as any;

    rabbitMQ = {
      consume: jest.fn(),
      publishNotificationSent: jest.fn().mockResolvedValue(undefined),
    } as any;

    const config = {
      get: jest.fn().mockReturnValue('https://fiapx.com'),
      getOrThrow: jest.fn().mockReturnValue('https://fiapx.com'),
    } as unknown as ConfigService;

    handler = new NotificationHandler(repo, coreClient, emailService, rabbitMQ, config);
  });

  it('should send success email for ProcessingCompleted', async () => {
    const msg = makeMsg('ProcessingCompleted', { jobId: 'job-1', frameCount: 30 });

    // Access private method via prototype
    await (handler as any).handleMessage(msg);

    expect(coreClient.getNotificationInfo).toHaveBeenCalledWith('job-1', 'corr-1');
    expect(emailService.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@test.com' }),
    );
    expect(repo.insertSent).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 'job-1',
        eventType: 'ProcessingCompleted',
        channel: 'email',
      }),
    );
    expect(rabbitMQ.publishNotificationSent).toHaveBeenCalled();
  });

  it('should send failure email for ProcessingFailed with friendly message', async () => {
    const msg = makeMsg('ProcessingFailed', {
      jobId: 'job-2',
      errorCode: 'DECODE_ERROR',
      errorMessage: 'Formato de video nao suportado',
      transient: false,
    });

    await (handler as any).handleMessage(msg);

    expect(emailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@test.com',
        html: expect.stringContaining('Formato de video nao suportado'),
      }),
    );
  });

  it('CA-N03: should skip duplicate event (idempotency)', async () => {
    repo.existsSent.mockResolvedValue(true);

    const msg = makeMsg('ProcessingCompleted', { jobId: 'job-1', frameCount: 30 });
    await (handler as any).handleMessage(msg);

    expect(emailService.send).not.toHaveBeenCalled();
    expect(repo.insertSent).not.toHaveBeenCalled();
  });

  it('should discard message without jobId', async () => {
    const msg = makeMsg('ProcessingCompleted', {});
    await (handler as any).handleMessage(msg);

    expect(coreClient.getNotificationInfo).not.toHaveBeenCalled();
    expect(emailService.send).not.toHaveBeenCalled();
  });

  it('should propagate error when email fails (for retry)', async () => {
    emailService.send.mockRejectedValue(new Error('SMTP timeout'));

    const msg = makeMsg('ProcessingCompleted', { jobId: 'job-3', frameCount: 10 });

    await expect((handler as any).handleMessage(msg)).rejects.toThrow('SMTP timeout');
    expect(repo.insertSent).not.toHaveBeenCalled();
  });

  describe('métricas de negócio', () => {
    // lê o valor corrente do counter para o label event_type (contador é singleton de módulo)
    const counterValue = async (
      counter: {
        get(): Promise<{ values: Array<{ value: number; labels: Record<string, unknown> }> }>;
      },
      eventType: string,
    ): Promise<number> =>
      (await counter.get()).values.find((v) => v.labels.event_type === eventType)?.value ?? 0;

    it('incrementa notifications_sent_total no sucesso', async () => {
      const before = await counterValue(notificationsSentCounter, 'ProcessingCompleted');
      await (handler as any).handleMessage(
        makeMsg('ProcessingCompleted', { jobId: 'm-1', frameCount: 3 }),
      );
      const after = await counterValue(notificationsSentCounter, 'ProcessingCompleted');
      expect(after).toBe(before + 1);
    });

    it('incrementa notifications_failed_total na falha, não o de sucesso', async () => {
      emailService.send.mockRejectedValue(new Error('SMTP timeout'));
      const beforeFail = await counterValue(notificationsFailedCounter, 'ProcessingCompleted');
      const beforeSent = await counterValue(notificationsSentCounter, 'ProcessingCompleted');

      await expect(
        (handler as any).handleMessage(
          makeMsg('ProcessingCompleted', { jobId: 'm-2', frameCount: 3 }),
        ),
      ).rejects.toThrow('SMTP timeout');

      expect(await counterValue(notificationsFailedCounter, 'ProcessingCompleted')).toBe(
        beforeFail + 1,
      );
      expect(await counterValue(notificationsSentCounter, 'ProcessingCompleted')).toBe(beforeSent);
    });
  });
});
