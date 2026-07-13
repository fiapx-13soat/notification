# ASSIGNMENT — `fiapx-notification`

> Documentos de referência na org: `FIAP_X_Documentacao_Arquitetura.docx` e `ESPECIFICACAO_TECNICA_DEVS.md`.

## 1. Contexto (2 minutos de leitura)

O sistema tem 3 microsserviços: **Core** (API síncrona), **Workers** (processa vídeo) e **Notification** (este repo). Quando um Job termina (sucesso ou falha), os Workers publicam `ProcessingCompleted`/`ProcessingFailed` no RabbitMQ. **Este serviço consome esses eventos e envia e-mail ao dono do vídeo** — requisito explícito do desafio: "em caso de erro, o usuário deve ser notificado". Ele existe separado porque depende de um provedor externo (SES/SMTP) que pode ficar lento ou fora: isolado, uma falha de terceiro nunca afeta upload nem processamento.

## 2. Escopo deste repo

1. Consumir `ProcessingCompleted` e `ProcessingFailed` da fila `q.notification`.
2. Resolver o destinatário: chamar `GET /internal/jobs/{jobId}/notification-info` no Core → `{ownerEmail, videoFilename}` (o e-mail **não** circula no broker — LGPD/minimização de dados).
3. Enviar e-mail via **SES** (Floci emula localmente): template de sucesso (com CTA para a plataforma) e de falha (com o motivo **amigável** do payload — nunca stack trace).
4. Registrar cada envio na tabela `notifications` (histórico p/ reenvio e auditoria).
5. Publicar/logar `NotificationSent` após envio aceito pelo provedor.

**Sem API pública** — apenas `/health`, `/ready`, `/metrics`.

**Fora de escopo:** decidir o status do Job (Core), processar vídeo (Workers), outros canais além de e-mail (fica no roadmap; deixe o `channel` na tabela para extensão).

## 3. Contratos de integração

### Eventos (exchange `video.processing`, topic, RabbitMQ)

| Direção | Evento | Routing key | Ação |
|---|---|---|---|
| **Consome** (`q.notification`) | `ProcessingCompleted` | `job.completed` | E-mail de sucesso |
| **Consome** | `ProcessingFailed` | `job.failed` | E-mail de falha com `errorMessage` amigável |
| **Publica/loga** | `NotificationSent` | `notification.sent` | Após aceite do provedor (`jobId`, `correlationId`) |

Envelope padrão: `{eventType, schemaVersion, eventId, occurredAt, correlationId, payload}`.

### Endpoint interno do Core (você é o consumidor — combine o contrato)
`GET /internal/jobs/{jobId}/notification-info` → `200 {ownerEmail, videoFilename}` | `404`. Timeout explícito (ex.: 5s) + retry curto; indisponibilidade do Core = falha transitória (vai para retry da mensagem, não perde a notificação).

### Configuração (12-factor — só env vars)
`AMQP_URL`, `DATABASE_URL` (Postgres próprio, tabela `notifications`), `AWS_ENDPOINT_URL` (vazio = AWS real; local = Floci p/ SES), `AWS_REGION`, `SES_FROM_ADDRESS`, `CORE_INTERNAL_URL`, `SEND_TIMEOUT` (default 10s).

### Banco
`notifications (id, job_id, channel, recipient, status, sent_at, attempts)` — simples, deste serviço apenas.

## 4. Convenções obrigatórias (valem para os 3 serviços)

- **Idempotência por `jobId + eventType`**: evento duplicado (redelivery) → **um** e-mail só.
- **Retry/DLQ**: provedor fora → backoff 1s/5s/30s/2min, máx. 4 tentativas → `q.notification.dlq`. O status do Job no Core **nunca** é afetado por falha de e-mail.
- **Timeout explícito por envio** (`SEND_TIMEOUT`): nenhum consumidor travado indefinidamente por lentidão do provedor.
- Logs JSON com `correlationId`, `jobId`, destinatário **mascarado** (ex.: `j***@gmail.com`).
- `/health`, `/ready`, `/metrics`.

## 5. Critérios de aceitação

- [ ] **CA-N01** — `ProcessingCompleted` → e-mail de sucesso enviado ao dono + registro `status=SENT` em `notifications`.
- [ ] **CA-N02** — `ProcessingFailed` → e-mail contém o motivo **amigável**; nunca stack trace ou detalhe interno.
- [ ] **CA-N03** — Mesmo evento entregue 2x → **apenas um** e-mail (idempotência `jobId + eventType`).
- [ ] **CA-N04** — Provedor indisponível → retry com backoff até 4x; esgotou → DLQ; status do Job intacto.
- [ ] **CA-N05** — Envio ok → `NotificationSent` publicado/logado com `jobId` e `correlationId`.
- [ ] **CA-N06** — Provedor lento → timeout por envio respeitado; consumidor não trava.

## 6. Definition of Done

- [ ] Testes unitários (templates, idempotência, mascaramento) + integração (Testcontainers: RabbitMQ + Postgres; SES via Floci ou mock SMTP).
- [ ] Dockerfile multi-stage; imagem sobe só com as env vars da seção 3.
- [ ] GitHub Actions: build → testes → push da imagem no **ECR** (`fiapx-notification`) via **OIDC**.
- [ ] Roda no ambiente local do `fiapx-infra` (`make up-dev SERVICE=notification`) e o e-mail aparece no SES do Floci durante o `make smoke`.
- [ ] README: como rodar local, env vars, como visualizar o e-mail no ambiente local.

## 7. Dependências / com quem falar

- **fiapx-core**: contrato do endpoint interno `notification-info` (você define a necessidade, ele implementa — alinhem cedo, é o único acoplamento síncrono do sistema).
- **fiapx-workers**: schema de `ProcessingCompleted`/`ProcessingFailed` (payload `errorMessage` amigável vem de lá).
- **fiapx-infra**: fila `q.notification` + DLQ no `definitions.json`, identidade SES (local e AWS).
