import { RabbitMQService } from '../../../src/infra/messaging/rabbitmq.service';
import type { ConsumeMessage } from 'amqplib';
import * as amqplib from 'amqplib';

jest.mock('amqplib', () => ({ connect: jest.fn() }));

/**
 * Guarda dois contratos que não têm como falhar em runtime de forma visível:
 *
 * 1. Os argumentos das filas precisam ser idênticos aos do definitions.json do
 *    fiapx-infra. Divergir derruba o serviço no boot com 406 PRECONDITION_FAILED.
 * 2. As filas de retry precisam fazer dead-letter de volta para a fila principal.
 *    Antes elas apontavam para o exchange video.processing sem routing key, e a
 *    mensagem voltava com `retry.N` — que não tem binding. Toda mensagem que
 *    falhava uma vez era descartada em silêncio, sem erro em lugar nenhum.
 */
describe('RabbitMQService (topologia)', () => {
  const channel = {
    assertExchange: jest.fn().mockResolvedValue(undefined),
    assertQueue: jest.fn().mockResolvedValue(undefined),
    bindQueue: jest.fn().mockResolvedValue(undefined),
    prefetch: jest.fn().mockResolvedValue(undefined),
    consume: jest.fn().mockResolvedValue(undefined),
    publish: jest.fn(),
    ack: jest.fn(),
    nack: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
  const connection = {
    createChannel: jest.fn().mockResolvedValue(channel),
    on: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
  const config = { getOrThrow: () => 'amqp://localhost' } as any;

  let service: RabbitMQService;

  beforeEach(async () => {
    jest.clearAllMocks();
    (amqplib.connect as jest.Mock).mockResolvedValue(connection);
    service = new RabbitMQService(config);
    await service.onModuleInit();
  });

  const argsOf = (queue: string) =>
    channel.assertQueue.mock.calls.find(([name]) => name === queue)?.[1]?.arguments;

  it('declara a fila principal com DLQ pelo default exchange', () => {
    expect(argsOf('q.notification')).toEqual({
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': 'q.notification.dlq',
    });
  });

  it.each([
    ['q.notification.retry.0', 1000],
    ['q.notification.retry.1', 5000],
    ['q.notification.retry.2', 30000],
    ['q.notification.retry.3', 120000],
  ])('%s expira em %ims e devolve a mensagem para a fila principal', (queue, ttl) => {
    expect(argsOf(queue)).toEqual({
      'x-message-ttl': ttl,
      // o ponto do bug: sem estes dois exatos, a mensagem some ao expirar
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': 'q.notification',
    });
  });

  it('liga a fila principal só aos eventos que notificam o usuário', () => {
    const bindings = channel.bindQueue.mock.calls
      .filter(([q]) => q === 'q.notification')
      .map(([, , key]) => key);
    expect(bindings.sort()).toEqual(['job.completed', 'job.failed']);
  });

  it('serializa o consumo com prefetch(1)', async () => {
    await service.consume(jest.fn());
    expect(channel.prefetch).toHaveBeenCalledWith(1);
  });
});

describe('RabbitMQService (política de falha)', () => {
  const channel: any = {
    assertExchange: jest.fn().mockResolvedValue(undefined),
    assertQueue: jest.fn().mockResolvedValue(undefined),
    bindQueue: jest.fn().mockResolvedValue(undefined),
    prefetch: jest.fn().mockResolvedValue(undefined),
    consume: jest.fn(),
    publish: jest.fn(),
    ack: jest.fn(),
    nack: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
  const connection = {
    createChannel: jest.fn().mockResolvedValue(channel),
    on: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };

  const msg = (retryCount?: number): ConsumeMessage =>
    ({
      content: Buffer.from('{}'),
      fields: { routingKey: 'job.completed' },
      properties: { headers: retryCount === undefined ? {} : { 'x-retry-count': retryCount } },
    }) as any;

  let service: RabbitMQService;
  let handler: (m: ConsumeMessage) => Promise<void>;

  beforeEach(async () => {
    jest.clearAllMocks();
    (amqplib.connect as jest.Mock).mockResolvedValue(connection);
    channel.consume.mockImplementation(async (_q: string, cb: any) => {
      handler = cb;
    });
    service = new RabbitMQService({ getOrThrow: () => 'amqp://localhost' } as any);
    await service.onModuleInit();
    await service.consume(async () => {
      throw new Error('falha do handler');
    });
  });

  it('manda para a fila de retry da tentativa corrente e acka a original', async () => {
    await handler(msg(1));

    expect(channel.publish).toHaveBeenCalledWith(
      'video.processing.notification.retry',
      'retry.1',
      expect.any(Buffer),
      expect.objectContaining({ headers: expect.objectContaining({ 'x-retry-count': 2 }) }),
    );
    expect(channel.ack).toHaveBeenCalled();
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it('manda para a DLQ quando esgotam as tentativas, sem requeue', async () => {
    await handler(msg(4));

    expect(channel.publish).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(expect.any(Object), false, false);
  });
});
