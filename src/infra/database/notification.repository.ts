import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { Notification, NotificationStatus } from '../../domain';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class NotificationRepository implements OnModuleInit {
  private pool!: Pool;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.pool = new Pool({
      connectionString: this.config.getOrThrow<string>('app.databaseUrl'),
    });
  }

  /**
   * Verifica idempotência por jobId + eventType.
   * Retorna true se já existe notificação SENT para essa combinação.
   */
  async existsSent(jobId: string, eventType: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT 1 FROM notifications WHERE job_id = $1 AND event_type = $2 AND status = $3 LIMIT 1`,
      [jobId, eventType, NotificationStatus.SENT],
    );
    return rows.length > 0;
  }

  /**
   * Insere notificação com status SENT.
   */
  async insertSent(params: {
    jobId: string;
    eventType: string;
    channel: string;
    recipient: string;
  }): Promise<Notification> {
    const id = uuidv4();
    const now = new Date();
    const { rows } = await this.pool.query(
      `INSERT INTO notifications (id, job_id, event_type, channel, recipient, status, sent_at, attempts, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (job_id, event_type) WHERE status = 'SENT' DO NOTHING
       RETURNING *`,
      [
        id,
        params.jobId,
        params.eventType,
        params.channel,
        params.recipient,
        NotificationStatus.SENT,
        now,
        1,
        now,
      ],
    );

    if (rows.length === 0) {
      // conflito → já enviado (idempotência)
      return {
        id,
        jobId: params.jobId,
        eventType: params.eventType,
        channel: params.channel,
        recipient: params.recipient,
        status: NotificationStatus.SENT,
        sentAt: now,
        attempts: 1,
        createdAt: now,
      };
    }

    return this.mapRow(rows[0]);
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private mapRow(row: Record<string, unknown>): Notification {
    return {
      id: row.id as string,
      jobId: row.job_id as string,
      eventType: row.event_type as string,
      channel: row.channel as string,
      recipient: row.recipient as string,
      status: row.status as NotificationStatus,
      sentAt: row.sent_at ? new Date(row.sent_at as string) : null,
      attempts: row.attempts as number,
      createdAt: new Date(row.created_at as string),
    };
  }
}
