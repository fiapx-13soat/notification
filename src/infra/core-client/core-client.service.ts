import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationInfoResponse } from '../../domain';

@Injectable()
export class CoreClientService {
  private readonly logger = new Logger(CoreClientService.name);
  private readonly baseUrl: string;
  private readonly timeout: number;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>('CORE_INTERNAL_URL');
    this.timeout = parseInt(config.get('CORE_CLIENT_TIMEOUT', '5000'), 10);
  }

  /**
   * Busca informações do job no Core para montar o e-mail.
   * GET /internal/jobs/{jobId}/notification-info → { ownerEmail, videoFilename }
   */
  async getNotificationInfo(
    jobId: string,
    correlationId: string,
  ): Promise<NotificationInfoResponse> {
    const url = `${this.baseUrl}/internal/jobs/${jobId}/notification-info`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'X-Correlation-Id': correlationId,
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Core responded with ${response.status} for job ${jobId}`);
      }

      return (await response.json()) as NotificationInfoResponse;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(
        JSON.stringify({
          message: 'Failed to fetch notification-info from Core',
          jobId,
          correlationId,
          error: msg,
        }),
      );
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
