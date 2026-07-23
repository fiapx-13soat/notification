import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';
import { NotificationRepository } from '../../../src/infra/database/notification.repository';
import { NotificationStatus } from '../../../src/domain';

/**
 * Integração contra Postgres real. O ON CONFLICT ... WHERE status = 'SENT' e o
 * índice único parcial só se verificam num banco de verdade — pg-mem e mocks não
 * reproduzem inferência de índice parcial, que é justamente o que estava em jogo
 * no bug de idempotência. Mesmo idioma do fiapx-workers (Testcontainers).
 */
describe('NotificationRepository (integração)', () => {
  jest.setTimeout(120_000);

  let container: StartedPostgreSqlContainer;
  let repo: NotificationRepository;
  let pool: Pool;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();

    // Aplica a migration versionada — o mesmo SQL que o compose roda no init.
    const migration = readFileSync(
      join(__dirname, '../../../migrations/001_init.sql'),
      'utf8',
    );
    const admin = new Pool({ connectionString: container.getConnectionUri() });
    await admin.query(migration);
    await admin.end();

    repo = new NotificationRepository({
      getOrThrow: () => container.getConnectionUri(),
    } as any);
    repo.onModuleInit();
    // acesso direto para inspecionar linhas
    pool = (repo as any).pool as Pool;
  });

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  afterEach(async () => {
    await pool.query('TRUNCATE notifications');
  });

  const sent = (over: Partial<{ jobId: string; eventType: string }> = {}) =>
    repo.insertSent({
      jobId: over.jobId ?? 'job-1',
      eventType: over.eventType ?? 'ProcessingCompleted',
      channel: 'email',
      recipient: 'u@test.com',
    });

  it('grava a notificação SENT e a devolve mapeada', async () => {
    const n = await sent();
    expect(n.status).toBe(NotificationStatus.SENT);
    expect(n.jobId).toBe('job-1');

    const { rows } = await pool.query('SELECT count(*)::int AS c FROM notifications');
    expect(rows[0].c).toBe(1);
  });

  it('é idempotente: o segundo SENT do mesmo par não insere linha nova', async () => {
    await sent();
    await sent(); // não deve lançar nem duplicar
    const { rows } = await pool.query('SELECT count(*)::int AS c FROM notifications');
    expect(rows[0].c).toBe(1);
  });

  it('existsSent enxerga só o par (jobId, eventType) já enviado', async () => {
    await sent({ jobId: 'job-A', eventType: 'ProcessingCompleted' });
    expect(await repo.existsSent('job-A', 'ProcessingCompleted')).toBe(true);
    expect(await repo.existsSent('job-A', 'ProcessingFailed')).toBe(false);
    expect(await repo.existsSent('job-B', 'ProcessingCompleted')).toBe(false);
  });

  it('aceita jobId não-UUID (job_id é TEXT, casando com o core)', async () => {
    const n = await sent({ jobId: 'nao-e-uuid-123' });
    expect(n.jobId).toBe('nao-e-uuid-123');
  });

  it('o índice parcial não impede outra combinação (completed e failed do mesmo job)', async () => {
    await sent({ jobId: 'job-1', eventType: 'ProcessingCompleted' });
    await sent({ jobId: 'job-1', eventType: 'ProcessingFailed' });
    const { rows } = await pool.query('SELECT count(*)::int AS c FROM notifications');
    expect(rows[0].c).toBe(2);
  });
});
