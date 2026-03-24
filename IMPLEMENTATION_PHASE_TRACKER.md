# Workflow + Auth Engine Implementation Phase Tracker (Next.js)

This is the single execution tracker for building the Workflow Engine and Auth Engine inside a Next.js application.

Use this file as the source of truth for:
- phase planning,
- implementation progress,
- testing progress,
- KPI/SLO validation before release.

---

## Ground Rules

- Keep Workflow and Auth as separate modules with a stable integration contract.
- Keep code clean: pure policy logic, isolated repositories, deterministic behavior.
- Do not create additional planning docs unless strictly required.
- Fail closed for command paths when authorization is unavailable.
- Enforce UUID-only identifiers for users, roles, permissions, locations, templates, and workflow instances.

---

## Architecture Baseline (Target)

- Runtime: Next.js (App Router) + TypeScript.
- Persistence: PostgreSQL with Prisma.
- Cache/session/fast auth reads: Redis.
- Observability: OpenTelemetry spans + structured logs + metrics.
- Contract boundary:
  - `resolveEligibleActors(context)`
  - `isAuthorized(context)` / `canAct`
  - `batchCanAct([...])`

---

## Implementation Phases

Status legend: `[ ]` pending, `[-]` in progress, `[x]` done, `[!]` blocked

### Phase 0 - Foundation and Skeleton

**Goal:** Prepare the Next.js codebase structure for clean separation and safe iteration.

- [x] Create module boundaries:
  - `src/modules/workflow/*`
  - `src/modules/auth/*`
  - `src/modules/shared-contracts/*`
- [x] Add Prisma + PostgreSQL + Redis wiring.
- [x] Add base API route groups for command endpoints.
- [x] Add strict TypeScript config and lint/format checks.
- [x] Add request tracing and structured logging primitives.

**Exit criteria**
- [x] Local environment boots with DB and Redis.
- [x] App compiles with no type/lint blockers.
- [x] Module boundaries exist and are enforced by import conventions.

---

### Phase 1 - MVP Core Workflow + Auth Contract

**Goal:** Deliver submit/resolve/approve/decline with deterministic authorization checks.

- [x] Data model (MVP minimum):
  - [x] `WorkflowTemplate`
  - [x] `WorkflowStep`
  - [x] `WorkflowInstance`
  - [x] `WorkflowStepInstance`
  - [x] `IdempotencyRecord`
- [x] UUID-only permission requirement in schema + runtime validators.
- [x] Workflow commands:
  - [x] `submit`
  - [x] `resolve`
  - [x] `approve`
  - [x] `decline`
- [x] Approver strategy support:
  - [x] `manager`
  - [x] `role`
  - [x] `permission`
  - [x] `combined` (manager + role union for MVP)
- [x] Location scope support:
  - [x] `same`
  - [x] `all`
- [x] Auth integration:
  - [x] `canAct`
  - [x] `batchCanAct`
  - [x] reason-coded allow/deny responses
- [x] Atomic decision + transition transaction.
- [x] Idempotency for approve/decline.
- [x] Append-only audit trail.

**Testing gates**
- [x] Unit tests for policy engine (workflow + auth adapters).
- [x] Contract tests for `resolveEligibleActors` and `isAuthorized`.
- [x] Integration tests for idempotency and transition invariants.

**Exit criteria**
- [x] End-to-end path works for basic leave/timesheet flow.
- [x] No duplicate decision writes under retries.
- [x] Unauthorized action attempts are blocked 100%.

---

### Phase 2 - Variables + Conditional Routing

**Goal:** Enable typed step outputs and rule-driven transitions.

- [x] Implement `output_schema` validation for step outputs (initial type-safe validator scaffold).
- [x] Persist `WorkflowStepInstance.outputs` JSON snapshot.
- [x] Add constrained routing rule evaluator:
  - [x] numeric threshold checks
  - [x] equality checks
  - [x] boolean checks
- [x] Persist chosen route metadata:
  - [x] `evaluated_rule_ids`
  - [x] selected next-step path
- [x] Enforce immutable step outputs after completion.
- [x] Reject undefined variable writes.

**Testing gates**
- [x] Rule evaluation unit tests (happy + fail-closed cases).
- [x] Schema compatibility tests for running instance snapshots.
- [x] Integration tests for HR -> Finance threshold routing.

**Exit criteria**
- [x] HR writes `payable_amount`; Finance routes by threshold correctly.
- [x] Invalid/missing variables fail closed with structured error.

---

### Phase 3 - Performance, Reliability, and Hardening

**Goal:** Hit SLOs and production-readiness guardrails.

- [x] Query budget controls in resolver and command paths (request-scoped DB query counting).
- [x] Batch-first auth checks and candidate evaluation.
- [x] Redis cache keys + targeted invalidation (no broad scans).
- [x] Optimistic locking/version checks on workflow instance updates.
- [x] OpenTelemetry spans across workflow/auth boundary (route + service span scaffolding in place).
- [x] Metrics + dashboards:
  - [x] latency by strategy
  - [x] denial reason trends
  - [x] cache hit/miss impact
  - [x] query count distribution
- [x] Alerting for auth integration failures.

**Testing gates**
 - [x] Load tests for resolver and command paths.
- [x] Fault-injection tests for auth unavailability.
- [x] Concurrency tests for duplicate decision prevention.

**Exit criteria (from spec KPIs)**
- [ ] `resolveApprovers` p95 <= 150ms, p99 <= 300ms
- [ ] approve/decline p95 <= 250ms, p99 <= 500ms
- [ ] `canAct` p95 <= 30ms, p99 <= 80ms
- [ ] `batchCanAct` (100 candidates) p95 <= 120ms
- [ ] Cache hit ratio >= 85%
- [x] Unauthorized approvals = 0
- [x] Duplicate decision writes = 0

---

### Phase 4 - Deferred/Phase 2+ Features

**Goal:** Deliver non-MVP capabilities once MVP is stable in production.

- [ ] Docker/containerization setup for deployment packaging and runtime parity.
- [ ] `adjust` flows with complex reroute graph.
- [ ] Advanced location scopes (`parent`, `descendants`).
- [ ] Delegation descendants support.
- [ ] Escalation/SLA automation.
- [ ] Outbox replay tooling.
- [ ] SoD policy matrix.
- [ ] DSL/schema version migration tooling.

**Exit criteria**
- [ ] Feature flags and migration strategy verified.
- [ ] No regression to MVP command reliability.

---

## Working Sprint Board (Update Weekly)

### Sprint 1
- Focus: schema + core lifecycle + auth contract + UUID enforcement
- Status: [x]
- Notes:
  - Next.js scaffold completed in root project.
  - Prisma and Redis foundations added.
  - Workflow/Auth/shared-contract module boundaries created.
  - Workflow/Auth API command route groups scaffolded (`submit`, `resolve`, `approve`, `decline`, `authorize`, `batch-authorize`).
  - Request ID propagation is active via Next.js `proxy.ts`.
  - Baseline health route supports deep checks for database and Redis.
  - Local DB/Redis connectivity validated (non-Docker development mode).
  - Phase 1 command handlers are now live with request validation and shared API error mapping.
  - `submit`, `resolve`, `approve`, `decline` are wired through Prisma-backed workflow service.
  - `approve`/`decline` are transaction-wrapped and idempotent via `IdempotencyRecord`.
  - Auth remains fail-closed by default; temporary dev bypass via `DEV_AUTH_ALLOW_ALL=true`.
  - `resolve` now runs `batchCanAct` over resolver candidates and returns auth-filtered eligible actors.
  - Resolver strategy logic now supports manager/role/permission/combined with role filtering and manager union behavior.
  - Basic location scope enforcement (`same` vs `all`) is now applied during auth evaluation in resolve flow.
  - Append-only workflow audit events are now persisted on submit/approve/decline transitions.
  - Initial unit test coverage added (Vitest) with idempotency behavior validated for approve path.
  - Contract tests added for resolver batch filtering and auth location scope rules.
  - Transition tests added for approve→next, approve→terminal, and decline→terminal happy paths.

### Sprint 2
- Focus: variables + threshold routing + audit completion
- Status: [x]
- Notes:
  - Phase 1 exit criteria are now test-validated; Phase 2 can proceed fully.
  - Phase 2 kicked off with `output_schema` validator and approve-path enforcement.
  - Unit tests added for output schema validation edge cases.
  - Resolver now persists `evaluated_rule_ids` on current pending step instance.
  - Approve path now evaluates constrained routing rules and persists selected path metadata in audit events.
  - Routing evaluator tests added for numeric/equality/boolean rule behavior.
  - Phase 2 guards validated: immutable step outputs after completion and undefined-output rejection.
  - HR->Finance threshold integration test added and passing.
  - Schema snapshot compatibility validated for running instances (`outputSchemaSnapshot` behavior).

### Sprint 3
- Focus: performance tuning + load test + hardening
- Status: [x]
- Notes:
  - Added request-scoped AsyncLocalStorage context for `requestId`, `dbQueryCount`, `startedAtMs`.
  - Prisma middleware increments per-request DB query counters.
  - API routes initialize context and log latency + dbQueryCount per command.
  - Added OpenTelemetry span scaffolding for workflow route handlers and service methods.
  - Added lightweight metric emitters for command latency and reason-coded failure counters.
  - Added strategy-tagged resolve latency metrics and bucketed query-count distribution metrics across workflow commands.
  - Added auth decision cache lookup metrics (`hit/miss`) and cache lookup latency instrumentation.
  - Added fail-closed fault-injection tests for auth unavailability.
  - Added concurrency tests and idempotency reservation flow to prevent duplicate decision writes.
  - Added optimistic locking (workflow instance `version` checks) for approve/decline updates; updated mocks and ensured build + full test suite pass.
  - Added load-test scaffolding (query budget + latency percentile smoke) under `tests/perf/load-smoke.test.ts`, gated by `PERF_LOAD_TESTS=true`.
  - Implemented live auth command APIs (`authorize`, `batch-authorize`) with request context, tracing, metrics, and failure-alert counters.
  - Added Redis-backed auth decision cache keys with targeted invalidation by actor/permission/location and memory fallback.
  - Added a frontend simulator UI on `src/app/page.tsx` for multi-company, multi-role approval flow exercises (`submit`/`resolve`/`approve`/`decline` + auth endpoints) with live latency/error metric aggregation.
  - Executed perf gate with `PERF_LOAD_TESTS=true npm run test`; gated load suite passes locally.

---

## Definition of Done (Per Feature)

- [ ] Domain invariants preserved (append-only history, deterministic transitions).
- [ ] Unit tests added and passing.
- [ ] Integration/contract tests added and passing.
- [ ] Observability added (logs/metrics/traces) for new decision paths.
- [ ] Security checks included (authz, fail-closed behavior).
- [ ] Idempotency and retry behavior verified.
- [ ] Code reviewed for clean boundaries and maintainability.

---

## Change Log (Tracker Updates Only)

- 2026-03-24: Initial implementation/testing phase tracker created from workflow/auth engine spec.
- 2026-03-24: Phase 0 started with Next.js scaffold, Prisma/Redis setup, and module boundary skeletons.
- 2026-03-24: Checklist review completed; Phase 0 statuses updated from actual implementation state.
- 2026-03-24: Phase 0 completed (route groups, tracing/logging primitives, and local DB/Redis runtime verified).
- 2026-03-24: Docker removed from active development flow; containerization explicitly deferred to Phase 4.
- 2026-03-24: Phase 1 slice started with live command endpoints, transactional decision flow, and idempotency on approve/decline.
- 2026-03-24: Phase 1 updated with batch auth evaluation in resolve flow and tracker parity updates.
- 2026-03-24: Phase 1 updated with strategy-aware candidate resolution and location-scope enforcement in auth checks.
- 2026-03-24: Phase 1 updated with persisted append-only workflow audit events.
- 2026-03-24: Added test runner (Vitest) and initial idempotency test passing.
- 2026-03-24: Expanded transition and duplicate-retry tests; Phase 1 retry-safety exit criterion updated.
- 2026-03-24: Phase 2 started with output schema validation scaffold and tests.
- 2026-03-24: Corrected tracker status: Phase 1 testing gates remain partial; exit criteria not fully validated yet.
- 2026-03-24: Completed Phase 1 exit validation with E2E flow and unauthorized-blocking tests.
- 2026-03-24: Phase 2 progressed with evaluated-rule persistence, constrained routing evaluator, and selected-path metadata persistence.
- 2026-03-24: Phase 2 guardrails validated with immutability, fail-closed output checks, and HR->Finance threshold integration coverage.
- 2026-03-24: Phase 2 completed with schema snapshot compatibility coverage for running workflow instances.
- 2026-03-24: Phase 3 reliability gates advanced with auth fault-injection and concurrency duplicate-prevention validation.
- 2026-03-24: Phase 3 completed auth API runtime slice (`authorize`/`batch-authorize`), Redis-keyed decision cache invalidation hooks, and load-test scaffolding validation.
- 2026-03-24: Added frontend approval-flow simulator for real-time local metrics collection and ran perf gate (`PERF_LOAD_TESTS=true npm run test`) successfully.
- 2026-03-24: Migrated template model toward dynamic resource typing (removed template `staffTypeId`/`leaveTypeId` columns), added admin catalog endpoints (`resource-types`, `roles`, `locations`), and validated live create-template + submit/resolve/approve/decline flows against isolated `dynamic` schema.
- 2026-03-24: Revamped simulator template builder to structured step inputs (no raw JSON), added scenario bootstrap endpoint for multi-step HRH/TEMP leave and timesheet approval chains (`/api/admin/scenarios/bootstrap`), and validated 5-company end-to-end scenario runs with terminal approvals and persisted HR pay-review outputs.
- 2026-03-24: Added DB-backed workflow approver resolution with manager derivation from submitter, location-scope aware candidate caching, approver admin APIs (`/api/admin/approvers`, `/api/admin/approvers/[id]`), and browser-driven manager+scope proof flow creating users/roles/locations/templates and resolving/approving live.
