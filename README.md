# fiapx-notification (NestJS)

Servico de notificacao do FIAP X. Consome eventos de conclusao/falha de processamento de video e envia e-mail ao usuario dono do job.

## Arquitetura aplicada

Mesma estrutura do Core (Clean Architecture pragmatica):

- `src/domain`: entidades e tipos de evento puros
- `src/application`: handler de notificacao (orquestra idempotencia, envio, persistencia)
- `src/infra`: adapters (PostgreSQL, RabbitMQ, SMTP, cliente HTTP do Core)
- `src/interfaces`: controllers HTTP (health, ready, metrics)
- `src/common`: utilitarios (mascaramento de e-mail, logger estruturado)

## O que esta implementado

- Consumo de `ProcessingCompleted` e `ProcessingFailed` da fila `q.notification`
- Resolucao do destinatario via `GET /internal/jobs/{jobId}/notification-info` no Core
- Envio de e-mail via SMTP (Nodemailer) com templates de sucesso e falha
- Idempotencia por `jobId + eventType` (CA-N03)
- Retry com backoff (1s, 5s, 30s, 2min) ate 4 tentativas, depois DLQ (CA-N04)
- Timeout explicito por envio (CA-N06)
- Persistencia em `notifications` com historico de envios
- Publicacao de `NotificationSent` no broker (CA-N05)
- Logs JSON estruturados com `correlationId` e e-mail mascarado (LGPD)
- `GET /health`, `GET /ready`, `GET /metrics`

## Variaveis de ambiente

| Variavel | Obrigatoria | Default | Descricao |
|---|---|---|---|
| `PORT` | Nao | `8080` | Porta HTTP |
| `DATABASE_URL` | Sim | - | Connection string PostgreSQL |
| `AMQP_URL` | Sim | - | URL do RabbitMQ |
| `SMTP_HOST` | Sim | - | Host do servidor SMTP |
| `SMTP_PORT` | Nao | `587` | Porta SMTP |
| `SMTP_SECURE` | Nao | `false` | TLS direto (true para porta 465) |
| `SMTP_USER` | Nao | - | Autenticacao SMTP |
| `SMTP_PASS` | Nao | - | Senha SMTP |
| `SMTP_FROM` | Nao | `noreply@fiapx.com` | Remetente |
| `CORE_INTERNAL_URL` | Sim | - | URL base do Core (ex: `http://core:8080`) |
| `CORE_CLIENT_TIMEOUT` | Nao | `5000` | Timeout da chamada ao Core (ms) |
| `SEND_TIMEOUT` | Nao | `10000` | Timeout de envio SMTP (ms) |
| `PLATFORM_URL` | Nao | `https://fiapx.com` | URL da plataforma para CTA no e-mail |

## Banco de dados

A migracao esta em `migrations/001_init.sql`.

```bash
psql $DATABASE_URL -f migrations/001_init.sql
```

## Rodar local

O sistema completo (Core, Workers, RabbitMQ, Postgres, e-mail) sobe pela bancada única do
**fiapx-infra** — `make up-dev`. É onde este serviço é integrado e testado ponta a ponta; não há
compose próprio aqui de propósito.

Para mexer só neste serviço:

```bash
cp .env.example .env    # ajuste se precisar
npm ci
npm run build
npm test                # unitários
npm run test:int        # integração (sobe Postgres via Testcontainers; requer Docker)
npm run start:dev
```

E-mail local é Mailpit (o mesmo do infra): `docker run -d -p 1025:1025 -p 8025:8025 axllent/mailpit`,
UI em http://localhost:8025.

## Docker

```bash
docker build -t fiapx-notification .
docker run --rm -p 8080:8080 --env-file .env fiapx-notification
```

## CI/CD

Workflow em `.github/workflows/ci.yml`:

1. Build + testes Node.
2. Push de imagem para ECR (`fiapx-notification`) no `main` usando OIDC.
