# Debales Async Webhook Automation Engine

A NestJS + BullMQ + Redis + MongoDB implementation of a reliable, multi-tenant webhook automation engine.

The system receives signed webhooks, acknowledges them quickly, deduplicates external redelivery, processes automation rules asynchronously, records every run/action result, and exposes a small UI so reviewers can observe completed jobs, failures, and replays without using a REST client for everything.

## Features

- NestJS backend
- BullMQ queue backed by Redis
- MongoDB persistence through Mongoose
- Multi-tenant data model and tenant-scoped read APIs
- HMAC webhook signature verification before database writes
- Durable webhook deduplication using a MongoDB unique index
- Async worker for rule evaluation and action dispatch
- Rule conditions with `equals`, `gt`, and `contains`
- Action types: `notify_sales`, `crm_update`, and `fail_intentionally`
- Visible event, run, and action status
- Failed run replay endpoint and UI button
- Minimal static UI served at `/`
- Docker Compose for MongoDB, Redis, and the app

## Requirements

- Node.js 22+
- npm
- Docker Desktop, for MongoDB and Redis

## Environment

Copy the example env file:

```powershell
copy .env.example .env
```

`.env.example`:

```env
PORT=3000
MONGO_URI=mongodb://localhost:27017/debales-webhooks
REDIS_HOST=localhost
REDIS_PORT=6379
```

## Set Up and Run From Scratch

Install dependencies:

```powershell
npm install
```

Start MongoDB and Redis:

```powershell
docker compose up -d mongodb redis
```

Start the NestJS app and worker:

```powershell
npm.cmd run start:dev
```

Open the UI:

```text
http://localhost:3000
```

Seed demo tenants and rules from the UI by clicking **Seed Demo**, or from the terminal:

```powershell
curl.exe -X POST "http://localhost:3000/api/seed"
```

You can also run the full app stack in Docker:

```powershell
docker compose up --build
```

## Verification Commands

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test -- --runInBand
```

## Demo Tenants

The seed endpoint creates these tenants:

| Tenant | Header value | Webhook secret |
| --- | --- | --- |
| Acme Retail | `tenant_acme` | `acme_secret` |
| Globex Wholesale | `tenant_globex` | `globex_secret` |

Tenant identity is passed with `x-tenant-id`. Read APIs always apply this tenant id on the server side; the UI is not trusted as the isolation boundary.

## Data Model

### Tenant

Stores the tenant id, display name, and webhook secret.

Why: the webhook secret is tenant-specific, so spoof protection and data isolation both start by resolving the tenant before accepting a webhook.

### AutomationRule

Stores tenant-owned automation rules:

- `tenantId`
- `source`, for example `shopify` or `stripe`
- `eventType`, for example `order.created`
- `enabled`
- `conditions`
- `actions`

Conditions support:

- `equals`
- `gt`
- `contains`

Condition paths can be nested, for example `customer.email`.

Why: rules are queried by `{ tenantId, source, eventType, enabled }`, which keeps evaluation scoped to the relevant tenant and event type before in-process condition checks run.

### WebhookEvent

The durable ingestion ledger. It stores:

- `tenantId`
- `source`
- `externalEventId`
- `eventType`
- `payload`
- `status`
- `attempts`
- `lastError`

There is a unique index on:

```text
{ tenantId, source, externalEventId }
```

Why: external platforms frequently redeliver webhooks. This unique index is the durable exactly-once ingestion guard. If the same event arrives again, the API returns `202` with `duplicate: true` and does not enqueue duplicate processing.

### AutomationRun

Represents one rule execution for one event. It stores:

- `tenantId`
- `eventId`
- `ruleId`
- `ruleName`
- `status`
- `attempt`
- `error`
- `result`

Why: tenants need visibility into what ran, what failed, and why. This collection is what the UI and replay endpoint use.

### ActionExecution

Represents each action inside a run. It stores:

- `tenantId`
- `runId`
- `actionIndex`
- `type`
- `status`
- `output`
- `error`

There is a unique index on:

```text
{ runId, actionIndex }
```

Why: if a worker crashes or BullMQ retries a job after one action completed, the worker can see already completed action executions and avoid running that same action again for the same run.

## Queue Design

Incoming webhooks do not execute automation rules inside the HTTP request. The request path does only:

1. Resolve tenant.
2. Verify HMAC signature against the raw request body.
3. Validate the payload shape.
4. Insert the `WebhookEvent` ledger row.
5. Add a BullMQ job.
6. Return `202 Accepted`.

The BullMQ job payload is deliberately small:

```json
{
  "eventId": "mongodb-object-id",
  "tenantId": "tenant_acme"
}
```

The job id is deterministic:

```text
tenantId:source:externalEventId
```

Example:

```text
tenant_acme:shopify:order-1001
```

Jobs use:

- `attempts: 3`
- exponential backoff
- bounded completed-job retention in Redis
- failed-job retention for debugging

MongoDB remains the source of truth for event and run history. Redis/BullMQ is the work scheduler, not the long-term audit log.

## What Happens on Failure

If an action throws:

1. The `ActionExecution` is marked `failed` with the error message.
2. The `AutomationRun` is marked `failed` with the same error.
3. The `WebhookEvent` is marked `failed` with `lastError`.
4. BullMQ retries according to the job retry policy.
5. The failed run remains visible in the UI and can be replayed.

On automatic retry, the worker reuses unfinished failed/running runs for the same event/rule and skips completed action executions inside that run.

On explicit replay, the system queues a replay job for the failed run. The UI shows replayed attempts, and failures remain visible instead of being swallowed.

## Simulate an Incoming Webhook

First seed demo data:

```powershell
curl.exe -X POST "http://localhost:3000/api/seed"
```

Create a payload file. This avoids PowerShell JSON quoting issues and guarantees the HMAC signs the exact bytes that curl sends:

```powershell
Set-Content -NoNewline -Encoding ascii payload.json '{"eventType":"order.created","payload":{"total":750,"customer":{"email":"buyer@example.com"}}}'
```

Create the HMAC signature using Acme's webhook secret:

```powershell
$sig = node -e "const fs=require('fs'),crypto=require('crypto'); const body=fs.readFileSync('payload.json'); console.log('sha256='+crypto.createHmac('sha256','acme_secret').update(body).digest('hex'))"
```

Send the webhook:

```powershell
curl.exe -X POST "http://localhost:3000/webhooks/shopify" `
  -H "content-type: application/json" `
  -H "x-tenant-id: tenant_acme" `
  -H "x-event-id: order-1001" `
  -H "x-signature: $sig" `
  --data-binary "@payload.json"
```

Expected first response:

```json
{
  "accepted": true,
  "duplicate": false,
  "eventId": "..."
}
```

Send the exact same command again with the same `x-event-id`.

Expected duplicate response:

```json
{
  "accepted": true,
  "duplicate": true,
  "eventId": "..."
}
```

Check events:

```powershell
curl.exe "http://localhost:3000/api/events" -H "x-tenant-id: tenant_acme"
```

Check runs:

```powershell
curl.exe "http://localhost:3000/api/runs" -H "x-tenant-id: tenant_acme"
```

Or use the UI at:

```text
http://localhost:3000
```

## Reject a Spoofed Webhook

Use the same payload but a bad signature:

```powershell
curl.exe -X POST "http://localhost:3000/webhooks/shopify" `
  -H "content-type: application/json" `
  -H "x-tenant-id: tenant_acme" `
  -H "x-event-id: spoofed-1001" `
  -H "x-signature: sha256=bad" `
  --data-binary "@payload.json"
```

Expected response:

```json
{
  "statusCode": 401,
  "message": "Invalid webhook signature",
  "error": "Unauthorized"
}
```

Because signature validation happens before event insertion, this request does not touch the webhook event ledger.

## Trigger a Failure and Replay It

The seeded Acme rules include a failure demo. Any Shopify `order.created` event where `customer.email` contains `fail` runs an intentional failure action.

Create a failing payload:

```powershell
Set-Content -NoNewline -Encoding ascii fail-payload.json '{"eventType":"order.created","payload":{"total":800,"customer":{"email":"fail@example.com"}}}'
```

Sign it:

```powershell
$failSig = node -e "const fs=require('fs'),crypto=require('crypto'); const body=fs.readFileSync('fail-payload.json'); console.log('sha256='+crypto.createHmac('sha256','acme_secret').update(body).digest('hex'))"
```

Send it:

```powershell
curl.exe -X POST "http://localhost:3000/webhooks/shopify" `
  -H "content-type: application/json" `
  -H "x-tenant-id: tenant_acme" `
  -H "x-event-id: order-fail-1001" `
  -H "x-signature: $failSig" `
  --data-binary "@fail-payload.json"
```

Open the UI and look for the failed run. The error should be:

```text
Demo downstream outage
```

Replay from the UI by clicking **Replay**, or use the API:

```powershell
curl.exe -X POST "http://localhost:3000/api/runs/<run-id>/replay" -H "x-tenant-id: tenant_acme"
```

The seeded failure action is deterministic, so it will fail again until the rule/action is changed. That is intentional for the demo: the important behavior is that the failure is visible and replayable.

## Tenant Isolation Check

After sending an Acme webhook, compare Acme and Globex event lists:

```powershell
curl.exe "http://localhost:3000/api/events" -H "x-tenant-id: tenant_acme"
curl.exe "http://localhost:3000/api/events" -H "x-tenant-id: tenant_globex"
```

Expected: Acme events do not appear under Globex.

## Crash/Restart Recovery Demo

For the Loom recording:

1. Start MongoDB, Redis, and the app.
2. Send a valid webhook.
3. Stop the Nest process with `Ctrl+C`.
4. Restart it:

```powershell
npm.cmd run start:dev
```

5. Refresh the UI.

Expected: events and runs are still present because MongoDB is the durable source of truth. BullMQ also recovers stalled jobs after worker restart, and the worker checks event/action status before continuing so completed work is not silently duplicated.

## API Summary

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/seed` | Create demo tenants and rules |
| `GET` | `/api/tenants` | List tenants without secrets |
| `POST` | `/webhooks/:source` | Ingest a signed webhook |
| `GET` | `/api/events` | List tenant events, requires `x-tenant-id` |
| `GET` | `/api/runs` | List tenant runs, requires `x-tenant-id` |
| `POST` | `/api/runs/:id/replay` | Replay a failed tenant run |
| `GET` | `/api/rules` | List tenant rules, requires `x-tenant-id` |

## Scaling Question

The prompt says a large enterprise tenant processes 500,000 Shopify orders per day and every order triggers three webhooks. That is 1,500,000 webhook events per day, not 1,500. The average rate is about 17 events per second, but flash sales can spike 10x to roughly 170 events per second for one tenant.

The current design handles modest volume because the ingestion path is intentionally short: HMAC verification, one MongoDB insert with a unique idempotency index, one Redis enqueue, and a fast `202` response. Rule evaluation and actions happen outside the request in BullMQ workers. That separation is the right first reliability boundary.

The first bottleneck I expect is MongoDB write and index pressure on the webhook event ledger. Every webhook writes a `WebhookEvent`, checks the unique `{ tenantId, source, externalEventId }` index, and later updates status/attempt/error fields. I would measure MongoDB insert latency, update latency, index size, disk IOPS, CPU, lock/queue metrics, duplicate-key conflict rate, and API p95/p99 response time. If API latency rises while Redis enqueue latency remains low, MongoDB is the bottleneck. The first changes would be to enforce payload size limits, keep payloads compact, tune indexes around actual queries, move MongoDB to a properly sized replica set with fast storage, and define retention/archival for old completed payloads.

The second bottleneck is worker throughput, especially downstream action latency. Adding workers helps only if BullMQ waiting time is high and MongoDB, Redis, and downstream systems still have headroom. I would measure BullMQ waiting count, active count, stalled count, completion rate, failure rate, per-action latency, worker CPU, and event lag by tenant. Then I would scale workers horizontally with explicit tenant fairness. Without fairness, this enterprise tenant can dominate the shared queue and delay smaller tenants. I would consider separate queues by tenant tier/source, or a dispatcher that schedules by tenant weight and per-tenant concurrency.

The third bottleneck is Redis memory and queue metadata churn. At 1.5 million events per day, Redis should not be the long-term audit store. This implementation already keeps durable event/run history in MongoDB and bounds completed BullMQ job retention. In production, I would monitor Redis memory, command latency, evictions, blocked clients, and stalled jobs. If one tenant dominates queue traffic, I would partition queues by tenant tier or source so operational pressure is isolated.

Deduplication also needs a retention strategy. MongoDB is the right durable dedupe source for correctness, but the unique event index grows forever if we never archive. I would choose a dedupe retention window based on provider redelivery guarantees and business audit requirements. Completed old events can be archived or compacted, while recent idempotency keys remain hot enough to reject redelivery safely.

Rule evaluation is another scaling point. The current design loads candidate rules by `{ tenantId, source, eventType, enabled }` and evaluates conditions in application code. That is fine for a small to moderate number of rules. It breaks if a tenant has thousands of rules for the same event type. I would measure candidate rules per event and rule evaluation time. If it becomes meaningful, I would cache enabled rules by tenant/source/eventType, invalidate on rule updates, precompile conditions, and add more selective rule metadata so fewer rules need full payload evaluation.

The order I would make changes:

1. Add production telemetry for API latency, MongoDB latency, Redis enqueue latency, BullMQ lag, worker throughput, action latency, failures, and per-tenant volume.
2. Add strict request payload limits, tenant/source rate limits, and edge timeouts.
3. Scale and tune MongoDB because the event ledger is the reliability core.
4. Scale workers only after BullMQ wait time proves workers are the bottleneck.
5. Add per-tenant fairness through tenant-tier queues, source queues, or weighted scheduling.
6. Add rule caching/precompilation when rule evaluation becomes measurable.
7. Add provider-specific idempotent action clients, retry policies, and circuit breakers for real downstream actions.

The design is intentionally compact for the assignment, but the important production control points are present: durable ingestion ledger, idempotent queue handoff, tenant-scoped data access, visible run/action history, loud failures, and replay.

## Loom Checklist

Show these items in a 5 to 10 minute recording:

1. Seed demo data.
2. Send a valid webhook and show fast `202` acknowledgment.
3. Show the event and run completing in the UI.
4. Send the same webhook again and show `duplicate: true`.
5. Send a bad-signature webhook and show `401`.
6. Send the failure payload and show the failed run/error in the UI.
7. Click replay on the failed run.
8. Stop and restart the worker/app and show persisted job history.
9. Briefly explain one design decision: the MongoDB unique idempotency index plus BullMQ job id is a good one to discuss.
