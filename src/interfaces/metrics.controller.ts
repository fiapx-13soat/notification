import { Controller, Get, Header } from '@nestjs/common';
import * as client from 'prom-client';

// Registra métricas default (CPU, memória, GC, event loop)
const register = new client.Registry();
client.collectDefaultMetrics({ register });

// Métricas de negócio
export const notificationsSentCounter = new client.Counter({
  name: 'notifications_sent_total',
  help: 'Total de notificações enviadas com sucesso',
  labelNames: ['event_type'] as const,
  registers: [register],
});

export const notificationsFailedCounter = new client.Counter({
  name: 'notifications_failed_total',
  help: 'Total de falhas de envio de notificação',
  labelNames: ['event_type'] as const,
  registers: [register],
});

export const notificationDuration = new client.Histogram({
  name: 'notification_duration_seconds',
  help: 'Tempo de processamento de uma notificação (end-to-end)',
  buckets: [0.1, 0.5, 1, 2, 5, 10],
  registers: [register],
});

@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async metrics(): Promise<string> {
    return register.metrics();
  }
}
