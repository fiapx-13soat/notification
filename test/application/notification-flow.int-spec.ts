import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RabbitMQContainer, StartedRabbitMQContainer } from '@testcontainers/rabbitmq';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';
import * as amqplib from 'amqplib';
import { NotificationHandler } from '../../src/application/notification.handler';
import { NotificationRepository } from '../../src/infra/database/notification.repository';
import { RabbitMQService } from '../../src/infra/messaging/rabbitmq.service';

const EXCHANGE = 'video.processing';

/**
 * Consumo real ponta a ponta contra RabbitMQ + Postgres (Testcontainers): o workers publica no
 * exchange, o notification consome, resolve destinatário (core stub), envia (email fake) e grava
 * SENT. Cobre CA-N01 (envio + registro), CA-N03 (idempotência) e CA-N04 (DLQ após esgotar retries).
 */
describe('Notification (integração RabbitMQ + Postgres)', () => {
  jest.setTimeout(180_000);

  let pg: StartedPostgreSqlContainer;
  let mq: StartedRabbitMQContainer;
  let repo: NotificationRepository;
  let rabbit: RabbitMQService;
  let pool: Pool;
  let pub: amqplib.Channel;
  let pubConn: amqplib.ChannelModel;

  // test doubles
  const coreClient = { getNotificationInfo: jest.fn() };
  const emailService = { send: jest.fn() };

  const cfg = (over: Record<string, string>) =>
    ({
      get: (k: string, fb?: unknown) => over[k] ?? fb,
      getOrThrow: (k: string) => over[k],
    }) as any;

  const publishCompleted = (jobId: string, headers: Record<string, unknown> = {}) => {
    const envelope = {
      eventType: 'ProcessingCompleted',
      schemaVersion: 1,
      eventId: 'e',
      occurredAt: new Date().toISOString(),
      correlationId: 'corr',
      payload: { jobId, frameCount: 3 },
    };
    pub.publish(EXCHANGE, 'job.completed', Buffer.from(JSON.stringify(envelope)), {
      persistent: true,
      headers,
    });
  };

  const countSent = async (jobId: string): Promise<number> =>
    (
      await pool.query(
        "select count(*)::int c from notifications where job_id = $1 and status = 'SENT'",
        [jobId],
      )
    ).rows[0].c;

  const waitFor = async (fn: () => Promise<boolean>, tries = 60): Promise<boolean> => {
    for (let i = 0; i < tries; i++) {
      if (await fn()) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  };

  beforeAll(async () => {
    [pg, mq] = await Promise.all([
      new PostgreSqlContainer('postgres:16-alpine').start(),
      new RabbitMQContainer('rabbitmq:3.13-alpine').start(),
    ]);

    const migration = readFileSync(join(__dirname, '../../migrations/001_init.sql'), 'utf8');
    const admin = new Pool({ connectionString: pg.getConnectionUri() });
    await admin.query(migration);
    await admin.end();

    const amqpUrl = mq.getAmqpUrl();
    const config = cfg({
      'app.databaseUrl': pg.getConnectionUri(),
      'app.amqpUrl': amqpUrl,
      'app.platformUrl': 'http://x',
    });

    repo = new NotificationRepository(config);
    repo.onModuleInit();
    pool = (repo as any).pool as Pool;

    rabbit = new RabbitMQService(config);
    await rabbit.onModuleInit(); // declara a topologia (exchange, q.notification, retry, dlq)

    const handler = new NotificationHandler(
      repo,
      coreClient as any,
      emailService as any,
      rabbit,
      config,
    );
    await handler.onModuleInit(); // começa a consumir

    pubConn = await amqplib.connect(amqpUrl);
    pub = await pubConn.createChannel();
  });

  afterAll(async () => {
    await pub?.close();
    await pubConn?.close();
    await rabbit?.onModuleDestroy();
    await pool?.end();
    await Promise.all([pg?.stop(), mq?.stop()]);
  });

  beforeEach(() => {
    coreClient.getNotificationInfo.mockResolvedValue({
      ownerEmail: 'user@test.com',
      videoFilename: 'v.mp4',
    });
    emailService.send.mockReset();
    emailService.send.mockResolvedValue(undefined);
  });

  it('CA-N01: consome ProcessingCompleted, envia e grava SENT', async () => {
    publishCompleted('job-ok');

    expect(await waitFor(async () => (await countSent('job-ok')) === 1)).toBe(true);
    expect(emailService.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@test.com' }),
    );
  });

  it('CA-N03: evento duplicado gera um único e-mail (idempotência)', async () => {
    publishCompleted('job-dup');
    expect(await waitFor(async () => (await countSent('job-dup')) === 1)).toBe(true);
    const sendsAfterFirst = emailService.send.mock.calls.length;

    publishCompleted('job-dup'); // redelivery
    await new Promise((r) => setTimeout(r, 2000));

    expect(await countSent('job-dup')).toBe(1); // continua 1
    expect(emailService.send.mock.calls.length).toBe(sendsAfterFirst); // não enviou de novo
  });

  it('CA-N04: envio falhando com tentativas esgotadas vai para a DLQ', async () => {
    emailService.send.mockRejectedValue(new Error('SMTP down'));
    // x-retry-count=4 (= MAX_RETRIES): o consumer manda direto para a DLQ, sem novo retry
    publishCompleted('job-dlq', { 'x-retry-count': 4 });

    const inDlq = await waitFor(async () => {
      const m = await pub.get('q.notification.dlq', { noAck: true });
      return m !== false;
    });
    expect(inDlq).toBe(true);
    expect(await countSent('job-dlq')).toBe(0); // nada gravado como SENT
  });
});
