import { NotificationStatus } from './notification-status.enum';

export interface Notification {
  id: string;
  jobId: string;
  eventType: string;
  channel: string;
  recipient: string;
  status: NotificationStatus;
  sentAt: Date | null;
  attempts: number;
  createdAt: Date;
}
