/**
 * Envelope padrão de evento do broker (schema v1).
 */
export interface EventEnvelope<T = unknown> {
  eventType: string;
  schemaVersion: number;
  eventId: string;
  occurredAt: string;
  correlationId: string;
  payload: T;
}

export interface ProcessingCompletedPayload {
  jobId: string;
  frameCount: number;
}

export interface ProcessingFailedPayload {
  jobId: string;
  errorCode: string;
  errorMessage: string;
  transient: boolean;
}

export interface NotificationInfoResponse {
  ownerEmail: string;
  videoFilename: string;
  // link direto (pré-assinado) do ZIP, presente quando o job está concluído
  downloadUrl?: string;
}
