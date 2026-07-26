# fiapx-notification

**A voz do FIAP X para o usuário.** Serviço em NestJS/TypeScript que escuta os eventos de conclusão
e falha de processamento e envia o e-mail ao dono do job — com idempotência, retry e histórico.
Fecha o ciclo: o usuário enviou um vídeo e é avisado, com sucesso ou com o motivo da falha.

> Faz parte do sistema **FIAP X**. O ambiente completo (core, workers, RabbitMQ, Postgres, e-mail)
> sobe pela bancada única do **[fiapx-infra](https://github.com/fiapx-13soat/infra)** — `make
> up-dev`. Não há compose próprio aqui, de propósito.

## O fluxo

```
q.notification ──▶ [notification] ──▶ resolve destinatário (core) ──▶ e-mail (SMTP) ──▶ registra
ProcessingCompleted                                                                    NotificationSent
ProcessingFailed
```

Cada e-mail é enviado **uma vez** por `jobId + eventType` (idempotência). Se o envio falha, entra
no retry com backoff (1s, 5s, 30s, 2min) até 4 tentativas; depois, **DLQ**. O e-mail vai mascarado
nos logs (LGPD).

## Rodar só este serviço

```bash
cp .env.example .env    # ajuste se precisar
npm ci
npm run start:dev
```

```bash
npm test                # unitários
npm run test:int        # integração (RabbitMQ + Postgres via Testcontainers; requer Docker)
npm run lint            # ESLint + Prettier
```

E-mail local é o Mailpit (o mesmo do infra): `docker run -d -p 1025:1025 -p 8025:8025
axllent/mailpit`, UI em http://localhost:8025.

## Arquitetura

Mesma estrutura do core — Clean Architecture pragmática:

```
src/
├── domain/        entidades e tipos de evento puros
├── application/   handler: orquestra idempotência, envio e persistência
├── infra/         adapters: Postgres, RabbitMQ, SMTP, cliente HTTP do core
├── interfaces/    controllers HTTP (health, ready, metrics)
└── common/        mascaramento de e-mail, logger estruturado, correlationId
```

## Variáveis de ambiente

Obrigatórias (o boot falha sem elas): `DATABASE_URL`, `AMQP_URL`, `SMTP_HOST`, `CORE_INTERNAL_URL`.

| Opcional | Default | Para quê |
|---|---|---|
| `PORT` | `8080` | Porta HTTP |
| `SMTP_PORT` | `587` | Porta SMTP |
| `SMTP_SECURE` | `false` | TLS direto (`true` para a porta 465) |
| `SMTP_USER` / `SMTP_PASS` | — | Autenticação SMTP |
| `SMTP_FROM` | `noreply@fiapx.com` | Remetente |
| `CORE_CLIENT_TIMEOUT` | `5000` | Timeout da chamada ao core (ms) |
| `SEND_TIMEOUT` | `10000` | Timeout de envio SMTP (ms) |
| `PLATFORM_URL` | `https://fiapx.com` | URL da plataforma no CTA do e-mail |

O schema está em [`migrations/`](migrations/) e é **aplicado no próprio boot** (self-migration,
idempotente) — o serviço é dono das suas tabelas. O infra só provisiona o banco vazio e a role.

## Docker

```bash
docker build -t fiapx-notification .
docker run --rm -p 8080:8080 --env-file .env fiapx-notification
```

## CI/CD

[`.github/workflows/ci.yml`](.github/workflows/ci.yml): a cada PR, **lint + build + testes**
(unitários e integração). No merge para `main`, builda e publica a imagem no **ECR**
(`fiapx-notification`, tags `sha` e `latest`). Autenticação por credencial de sessão do AWS Academy
Learner Lab — fluxo de deploy no
[runbook do infra](https://github.com/fiapx-13soat/infra/blob/main/terraform/README.md).
