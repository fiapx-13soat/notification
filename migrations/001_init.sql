CREATE TABLE IF NOT EXISTS notifications (
    id          UUID PRIMARY KEY,
    -- TEXT, e não UUID: processing_jobs.id no fiapx-core é TEXT
    job_id      TEXT NOT NULL,
    event_type  VARCHAR(64) NOT NULL,
    channel     VARCHAR(32) NOT NULL DEFAULT 'email',
    recipient   VARCHAR(320) NOT NULL,
    status      VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    sent_at     TIMESTAMPTZ,
    attempts    INT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotência: apenas uma notificação SENT por jobId + eventType.
-- Índice parcial (e não UNIQUE na tabela) porque é o predicado que o
-- ON CONFLICT ... WHERE status = 'SENT' do repositório precisa inferir;
-- uma constraint UNIQUE simples não casa e o INSERT falha com 42P10.
-- Também deixa livre registrar tentativas não-SENT do mesmo par.
CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_sent
    ON notifications (job_id, event_type) WHERE status = 'SENT';

CREATE INDEX IF NOT EXISTS idx_notifications_job_id ON notifications (job_id);
CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications (status);
