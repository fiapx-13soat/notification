import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';
import type { ConsumeMessage } from 'amqplib';

const EXCHANGE = 'video.processing';
const QUEUE = 'q.notification';
const DLQ = 'q.notification.dlq';
const RETRY_EXCHANGE = 'video.processing.notification.retry';

// Backoff: 1s, 5s, 30s, 2min
const RETRY_DELAYS_MS = [1_000, 5_000, 30_000, 120_000];
const MAX_RETRIES = 4;

type AmqpConnection = Awaited<ReturnType<typeof amqplib.connect>>;
type AmqpChannel = Awaited<ReturnType<AmqpConnection['createChannel']>>;

@Injectable()
export class RabbitMQService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMQService.name);
  private connection!: AmqpConnection;
  private channel!: AmqpChannel;
  private publishChannel!: AmqpChannel;

  private readyResolve!: () => void;
  private readonly readyPromise = new Promise<void>((resolve) => {
    this.readyResolve = resolve;
  });

  constructor(private readonly config: ConfigService) {}

  /** Aguarda a conexão e topologia estarem prontas. */
  async waitUntilReady(): Promise<void> {
    return this.readyPromise;
  }

  async onModuleInit(): Promise<void> {
    const url = this.config.getOrThrow<string>('app.amqpUrl');
    this.connection = await amqplib.connect(url);

    this.connection.on('error', (err) => {
      this.logger.error(JSON.stringify({ message: 'AMQP connection error', error: String(err) }));
    });

    this.channel = await this.connection.createChannel();
    this.publishChannel = await this.connection.createChannel();

    await this.setupTopology();
    this.readyResolve();
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.channel?.close();
      await this.publishChannel?.close();
      await this.connection?.close();
    } catch {
      // shutdown best-effort
    }
  }

  /**
   * Registra o handler de mensagens. Prefetch=1 para processamento serializado.
   */
  async consume(
    handler: (msg: ConsumeMessage) => Promise<void>,
  ): Promise<void> {
    await this.channel.prefetch(1);

    await this.channel.consume(QUEUE, async (msg) => {
      if (!msg) return;

      try {
        await handler(msg);
        this.channel.ack(msg);
      } catch (error: unknown) {
        const retryCount = this.getRetryCount(msg);

        if (retryCount < MAX_RETRIES) {
          // O delay é o TTL da fila de retry escolhida, não uma propriedade da mensagem
          await this.publishToRetry(msg, retryCount + 1);
          this.channel.ack(msg); // ack da original, a cópia vai para retry queue
        } else {
          // Esgotou tentativas → DLQ
          this.logger.error(
            JSON.stringify({
              message: 'Max retries exceeded, sending to DLQ',
              retryCount,
              error: error instanceof Error ? error.message : String(error),
            }),
          );
          this.channel.nack(msg, false, false); // vai para DLQ via x-dead-letter-exchange
        }
      }
    });

    this.logger.log(`Consuming from ${QUEUE}`);
  }

  /**
   * Publica evento NotificationSent (ou loga).
   */
  async publishNotificationSent(payload: Record<string, unknown>): Promise<void> {
    const event = {
      eventType: 'NotificationSent',
      schemaVersion: 1,
      eventId: payload.eventId,
      occurredAt: new Date().toISOString(),
      correlationId: payload.correlationId,
      payload: {
        jobId: payload.jobId,
        recipient: payload.recipient,
      },
    };

    this.publishChannel.publish(
      EXCHANGE,
      'notification.sent',
      Buffer.from(JSON.stringify(event)),
      { persistent: true, contentType: 'application/json' },
    );
  }

  async isHealthy(): Promise<boolean> {
    try {
      return this.connection !== undefined && this.channel !== undefined;
    } catch {
      return false;
    }
  }

  /**
   * Declara a topologia consumida por este serviço. As mesmas filas vêm do
   * `definitions.json` do fiapx-infra, que é a fonte única do contrato: as
   * assertivas aqui são idempotentes enquanto os argumentos forem idênticos.
   * Mudou argumento de fila aqui? Abrir o PR pareado no fiapx-infra — divergir
   * derruba o serviço no boot com 406 PRECONDITION_FAILED.
   */
  private async setupTopology(): Promise<void> {
    await this.channel.assertExchange(EXCHANGE, 'topic', { durable: true });

    // DLQ
    await this.channel.assertQueue(DLQ, { durable: true });

    // Retry exchange + delay queues
    await this.channel.assertExchange(RETRY_EXCHANGE, 'direct', { durable: true });

    for (let i = 0; i < RETRY_DELAYS_MS.length; i++) {
      const delayQueue = `q.notification.retry.${i}`;
      await this.channel.assertQueue(delayQueue, {
        durable: true,
        arguments: {
          'x-message-ttl': RETRY_DELAYS_MS[i],
          // Expirado o TTL, volta direto para a fila principal pelo default
          // exchange. Dead-letter no EXCHANGE (topic) republicaria com a
          // routing key `retry.N`, que não tem binding — a mensagem sumiria.
          // O handler decide pelo eventType do corpo, não pela routing key.
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': QUEUE,
        },
      });
      await this.channel.bindQueue(delayQueue, RETRY_EXCHANGE, `retry.${i}`);
    }

    // Fila principal com DLQ configurada
    await this.channel.assertQueue(QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': DLQ,
      },
    });

    // Bind da fila principal ao exchange
    await this.channel.bindQueue(QUEUE, EXCHANGE, 'job.completed');
    await this.channel.bindQueue(QUEUE, EXCHANGE, 'job.failed');
  }

  private getRetryCount(msg: ConsumeMessage): number {
    const headers = msg.properties.headers ?? {};
    return typeof headers['x-retry-count'] === 'number' ? headers['x-retry-count'] : 0;
  }

  private async publishToRetry(
    original: ConsumeMessage,
    retryCount: number,
  ): Promise<void> {
    const index = Math.min(retryCount - 1, RETRY_DELAYS_MS.length - 1);

    this.publishChannel.publish(
      RETRY_EXCHANGE,
      `retry.${index}`,
      original.content,
      {
        persistent: true,
        contentType: 'application/json',
        headers: {
          ...original.properties.headers,
          'x-retry-count': retryCount,
        },
      },
    );
  }
}
