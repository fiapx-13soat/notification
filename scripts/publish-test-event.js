/**
 * Publica um evento de teste no RabbitMQ para simular o Worker.
 *
 * Uso:
 *   node scripts/publish-test-event.js completed
 *   node scripts/publish-test-event.js failed
 */
const amqplib = require('amqplib');
const crypto = require('crypto');

const AMQP_URL = process.env.AMQP_URL || 'amqp://notification:notification@localhost:5672';
const EXCHANGE = 'video.processing';

async function main() {
  const type = process.argv[2] || 'completed';
  const jobId = crypto.randomUUID();
  const correlationId = crypto.randomUUID();

  let eventType, routingKey, payload;

  if (type === 'failed') {
    eventType = 'ProcessingFailed';
    routingKey = 'job.failed';
    payload = {
      jobId,
      errorCode: 'DECODE_ERROR',
      errorMessage: 'Formato de video nao suportado. Tente converter para MP4.',
      transient: false,
    };
  } else {
    eventType = 'ProcessingCompleted';
    routingKey = 'job.completed';
    payload = {
      jobId,
      frameCount: 120,
    };
  }

  const envelope = {
    eventType,
    schemaVersion: 1,
    eventId: crypto.randomUUID(),
    occurredAt: new Date().toISOString(),
    correlationId,
    payload,
  };

  const conn = await amqplib.connect(AMQP_URL);
  const ch = await conn.createChannel();

  await ch.assertExchange(EXCHANGE, 'topic', { durable: true });

  ch.publish(
    EXCHANGE,
    routingKey,
    Buffer.from(JSON.stringify(envelope)),
    { persistent: true, contentType: 'application/json' },
  );

  console.log(`Evento publicado:`);
  console.log(`  eventType:     ${eventType}`);
  console.log(`  routingKey:    ${routingKey}`);
  console.log(`  jobId:         ${jobId}`);
  console.log(`  correlationId: ${correlationId}`);

  await ch.close();
  await conn.close();
}

main().catch(console.error);
