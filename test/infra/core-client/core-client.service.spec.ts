import { CoreClientService } from '../../../src/infra/core-client/core-client.service';
import { ConfigService } from '@nestjs/config';

/**
 * O core-client é a única dependência síncrona do handler: se ele pendura, o
 * consumo de notificações pendura junto. Por isso o que importa testar aqui é o
 * caminho de falha — status != 2xx e timeout — não o caminho feliz.
 */
describe('CoreClientService', () => {
  const config = (over: Record<string, unknown> = {}): ConfigService =>
    ({
      getOrThrow: () => 'http://core:8080',
      get: (key: string, fallback?: unknown) => over[key] ?? fallback,
    }) as any;

  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('resolve o payload e propaga o correlationId no header', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ownerEmail: 'u@test.com', videoFilename: 'v.mp4' }),
    });
    global.fetch = fetchMock as any;

    const svc = new CoreClientService(config());
    const info = await svc.getNotificationInfo('job-1', 'corr-1');

    expect(info).toEqual({ ownerEmail: 'u@test.com', videoFilename: 'v.mp4' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://core:8080/internal/jobs/job-1/notification-info');
    expect(init.headers['X-Correlation-Id']).toBe('corr-1');
  });

  it('lança quando o core responde erro, sem tratar como sucesso', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 }) as any;
    const svc = new CoreClientService(config());
    await expect(svc.getNotificationInfo('job-x', 'corr-1')).rejects.toThrow(/404/);
  });

  it('aborta o fetch quando estoura o timeout configurado', async () => {
    jest.useFakeTimers();
    // fetch que só rejeita se o AbortController disparar
    global.fetch = jest.fn(
      (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    ) as any;

    const svc = new CoreClientService(config({ 'app.coreClientTimeoutMs': 5000 }));
    const p = svc.getNotificationInfo('job-slow', 'corr-1');
    const assertion = expect(p).rejects.toThrow(/abort/i);

    jest.advanceTimersByTime(5000);
    await assertion;
    jest.useRealTimers();
  });
});
