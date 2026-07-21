CREATE TABLE IF NOT EXISTS notifications (
    id          UUID PRIMARY KEY,
    job_id      UUID NOT NULL,
    event_type  VARCHAR(64) NOT NULL,
    channel     VARCHAR(32) NOT NULL DEFAULT 'email',
    recipient   VARCHAR(320) NOT NULL,
    status      VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    sent_at     TIMESTAMPTZ,
    attempts    INT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Idempotência: apenas uma notificação SENT por jobId + eventType
    CONSTRAINT uq_notification_sent UNIQUE (job_id, event_type)
);

CREATE INDEX idx_notifications_job_id ON notifications (job_id);
CREATE INDEX idx_notifications_status ON notifications (status);
