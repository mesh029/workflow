# Workflow Engine Spec (Standalone)

## Objective
Build a deterministic, fast, and scalable approval engine that resolves the right approvers for each step using RBAC, location scope, delegation, and strategy rules, while keeping behavior simple and explainable.

## Foundational stack decisions
- Keep **Prisma + PostgreSQL** as the primary persistence stack.
- Add **Redis** for caching, session handling, and fast auth lookups.
- Design around **UUID keys** everywhere and enforce strict **transactional writes** for workflow decisions/state transitions.

## Overall delivery strategy
- Build two independent engines:
  - **Workflow Engine** -> controls **STATE + FLOW**
  - **Auth Engine** -> controls **WHO can ACT**
- Integration contract is intentionally minimal and stable:
  - `resolveEligibleActors()`
  - `isAuthorized()`
- Keep both engines independently deployable, testable, and scalable.

### Integration-only API shape (recommended)
- `resolveEligibleActors(context)`:
  - input: `required_permission_id`, `location_id`, `strategy`, `required_roles`, `workflow_context`
  - output: candidate actor IDs + decision metadata
- `isAuthorized(context)`:
  - input: `actor_id`, `required_permission_id`, `location_id`, `action`, `workflow_context`
  - output: allow/deny + `reason_code` + `source`

## Engine boundary split (Workflow vs Auth)
### Workflow engine owns
- Template definition/versioning, step sequencing, routing, and state transitions.
- Step variable schema (`output_schema`) and validated step outputs.
- Approver candidate discovery by workflow strategy (`manager`, `role`, `permission`, `combined`).
- Decision orchestration (`submit`, `resolve`, `approve`, `decline`, `adjust`) and audit/event emission.

### Auth engine owns
- Identity lifecycle: login, token/session validation, user active/deleted status.
- RBAC computation: role-permission graph, permission grants, scope and delegation evaluation.
- Authorization decisions as a service/API:
  - `canAct(actor, permissionId, locationId, context)`
  - `batchCanAct([...])` for high-throughput workflow resolution.
- Auth cache invalidation and security policy enforcement (MFA/session controls/rate limits).

### Shared contract rules
- Workflow never re-implements auth logic; it calls Auth engine decisions.
- Auth never mutates workflow state; it returns deterministic allow/deny + reason.
- Both engines use UUID identities for users, permissions, roles, locations.

## Improvement ideas (next-level robustness)
### Workflow engine improvements
- Add workflow simulation mode (`dry_run`) to validate routes before activation.
- Add policy linting for templates (unreachable steps, conflicting rules, dead-end routes).
- Add deterministic replay endpoint from step history for incident analysis.
- Add per-step execution budgets (latency/query caps) with alerting on regression.

### Auth engine improvements
- Add precomputed grant snapshots per user+location segment for ultra-fast reads.
- Add risk-aware auth hooks (step-up checks for high-value payroll transitions).
- Add scoped deny policies (temporary explicit deny overrides for incident response).
- Add decision explainability payload for admin debugging UI.

### Integration improvements
- Add contract tests that run against both engines on every release.
- Add circuit-breaker + fallback classification (fail-closed commands, degraded previews).
- Add shared schema package for request/response DTOs to prevent drift.
- Add event-driven cache invalidation keyed by changed principal/scope only.

## What the engine must do
- Route each request (`leave`, `timesheet`, etc.) through a defined step sequence.
- Resolve approvers per step from strategy:
  - `permission`
  - `manager`
  - `role`
  - `combined`
- Enforce authorization at action time (`approve`, `decline`, `adjust`, `cancel`).
- Persist full audit trail for who acted, when, and why.
- Support digital signatures and workflow-safe state transitions.

## Resource types vs variables (critical modeling rule)
- Treat business objects like `leave_request`, `timesheet`, `salary_adjustment` as **resource types**, not variables.
- Treat values like `payable_amount`, `approved_hours`, `leave_days` as **variables** within a resource workflow.
- Resource type defines:
  - the process identity and lifecycle,
  - base input schema,
  - default template matching rules.
- Variables define:
  - step-level inputs/outputs,
  - routing and policy evaluation data,
  - auditable decision context.

### Resource registry pattern (dynamic without core code changes)
- Add `ResourceDefinition` registry entries with:
  - `key` (stable machine ID, e.g. `timesheet`),
  - `label` (display name, editable),
  - `status` (`active | deprecated`),
  - `input_schema`,
  - optional default template mapping.
- Workflow templates bind to `resource_type_key`, not hardcoded app modules.
- New process onboarding becomes config/data work, not engine rewrite.

### Variable lifecycle rules
- Add variable: introduce in template version `N+1` schema.
- Deprecate variable: mark deprecated but keep readable for active/running instances.
- Delete variable physically only after archival window and compatibility checks.
- Running instances always use the schema snapshot captured at instance creation.

## Required domain model
- **Template**
  - `resource_type`, `location_id`, optional `staff_type_id`, optional `leave_type_id`, `version`, `status`
- **Step**
  - `step_order`
  - `required_permission` (**UUID only**)
  - `approver_strategy`
  - optional `required_roles`
  - `location_scope` = `same | parent | descendants | all`
  - `allow_decline`, `allow_adjust`
  - `output_schema` (declares fields this step can/must set)
  - optional `routing_rules` (conditions based on step outputs/context)
- **Instance**
  - workflow run state (`Draft`, `Submitted`, `Approved`, `Declined`, etc.)
- **StepInstance**
  - per-step action record (`acted_by`, `acted_at`, comment, signature, status)

## Authorization contract (via Auth engine)
- Workflow engine sends auth check requests with:
  - `actor_id`, `required_permission_id`, `target_location_id`, `workflow_instance_id`, `step_order`, `action`.
- Auth engine returns:
  - `authorized` (boolean),
  - `reason_code` (for audit/debug),
  - `source` (`direct | delegation | admin`),
  - optional `delegation_id`.
- Actor must be active and not deleted.
- Location scope and delegation validity windows must be enforced by Auth engine.
- `system.admin` behavior must be explicit, configurable, and audited.

## Seamless integration model (scalable + secure)
- **Integration mode:** synchronous auth check for command path + asynchronous cache/event sync.
- **Batch first:** workflow resolution uses `batchCanAct` to avoid per-user N+1 auth calls.
- **Decision envelope:** all auth responses include `decision_id` and `evaluated_at` for traceability.
- **Failure policy:**
  - command path fails closed if Auth is unavailable (with retryable error class),
  - read/preview path may degrade with explicit "authorization unavailable" state.
- **Versioned contract:** Auth API is versioned; workflow pins to version (`/v1/authorize`).
- **Event bridge:** Auth emits permission/scope/delegation change events; workflow invalidates only affected caches.

## Dynamic approval variables (cross-step data contract)
- Each step can write typed outputs consumed by later steps.
- Example (`timesheet`):
  - HR step writes: `approved_hours`, `payable_amount`, `pay_basis`, `hr_notes`
  - Finance step reads these values for payment/release decisions.
- Output rules:
  - schema-validated (type, bounds, required fields),
  - versioned with the step decision record,
  - immutable after step completion (changes require adjustment/reroute).
- Store outputs as structured JSON with strict validation.

### Custom step variables (user-defined)
- Each step can define `variable_definitions` at template-design time.
- Each variable definition should include:
  - `key` (unique within template scope),
  - `type` (`string | number | boolean | date | enum | json`),
  - `required` (boolean),
  - optional `default_value`,
  - optional `validation` (min/max, regex, enum values, precision),
  - `visibility` (`internal | approver_only | requester_visible`),
  - `mutable_until` (`step_complete | workflow_complete | never`).
- Variables are namespaced by step and exposed to later steps as read-only snapshot data.
- Engine must reject writes for undefined variables or invalid types.
- Template versioning rule: changing variable schema creates a new template version.
- Backward compatibility rule: running instances continue using the schema snapshot they were created with.

## Rule engine behavior (dynamic routing)
- Routing must support conditional transitions, not only fixed step order.
- `routing_rules` evaluate against:
  - current resource data (`timesheet`, `leave`, etc.),
  - prior step outputs,
  - actor/context metadata (location, staff type, amount thresholds).
- Example rules:
  - if `payable_amount <= threshold`: route HR -> Finance Analyst
  - if `payable_amount > threshold`: route HR -> Finance Manager -> CFO
  - if `approved_hours` differs from submitted by > X%: force compliance review
- Persist evaluated rule IDs and chosen path for auditability.
- Rules can reference custom variables using a safe path syntax (example: `steps.hr_review.payable_amount`).
- If a referenced variable is missing/invalid, rule evaluation fails closed and logs a structured error.

## Performance contract (non-negotiable)
- Use UUID permission IDs end-to-end (`required_permission` never names).
- Resolve approvers in batches, not per-user loops with full authorization calls.
- Preload all needed location paths once per resolution.
- Batch-fetch scopes/delegations for candidate users and evaluate in memory.
- Avoid expensive Redis-wide scans (`KEYS`); use targeted invalidation.
- Keep workflow resolution query count bounded per step (O(queries), not O(users)).
- Precompile rule expressions (or use a constrained DSL) to avoid expensive runtime parsing.

## Recommended architecture
- **API facade:** thin command endpoints (`submit`, `resolve`, `approve`, `decline`, `adjust`, `cancel`).
- **Policy engine:** pure logic for
  - `resolveApprovers(step, context)`
  - `isAuthorized(actor, step, context)`
- **Rules engine module:** evaluates conditional transitions from validated context + step outputs.
- **Repository/storage layer:** all DB access isolated from policy logic.
- **Event layer:** emit domain events for notifications/integrations asynchronously.
- **Idempotency layer:** prevent duplicate approvals and replay side effects.

## Minimal algorithm
1. Select best active template (most specific match).
2. Load current step config and validate required fields.
3. Build candidate approver set from strategy.
4. Batch-load permission scopes + delegations for candidates.
5. Evaluate location scope in memory using preloaded path map.
6. Validate and persist step outputs against `output_schema`.
7. Evaluate routing rules and select next step path.
8. Persist decision + transition atomically.

## Rejection flow (must be explicit)
- **Decision types**
  - `approve`: move to next step or finalize as `Approved`
  - `decline` (rejection): stop current approval path and mark workflow `Declined` unless reroute rule is configured
  - `adjust`: return to a configured prior step or correction step, preserving traceability
- **Default rejection behavior**
  - Rejection is terminal for the current instance (`status = Declined`)
  - Record `acted_by`, `acted_at`, `comment` (comment required for decline)
  - Notify requester + watchers + relevant managers
- **Optional reroute-on-reject behavior**
  - If enabled by template policy, rejection can route to:
    - requester correction step, or
    - specific fallback step/order
  - Engine must record `declined_from_step_order` and `routed_to_step_order`
- **Resubmission semantics**
  - Either:
    - create a new workflow instance linked to old one (`supersedes_workflow_instance_id`), or
    - reopen same instance with strict versioned history
  - Pick one strategy globally; do not mix
- **Authorization on rejection**
  - Same authorization requirements as approval (active + authorized approver at current step)
  - Idempotency key required to prevent double-decline writes
- **Audit invariants**
  - Never overwrite previous step decisions
  - Every rejection and reroute must be append-only in step history
  - Rejection reason/comment must be queryable for reporting

## Data/index guidance
- Index for hot filters:
  - scopes: `(user_id, permission_id, status)`
  - delegations: `(delegate_user_id, permission_id, status)`
  - templates: `(resource_type, location_id, staff_type_id, leave_type_id, status)`
  - workflow instances: `(status, current_step_order)`
- Keep `required_permission` indexed on steps.

## Reliability + observability
- Structured logs for every resolver decision branch.
- Metrics:
  - approver resolution latency
  - authorization latency
  - DB query count per workflow action
  - failure reason distribution
- Contract tests for edge cases:
  - manager-only
  - combined manager+role
  - descendant/parent scope checks
  - delegation expiry boundaries

## Performance metrics and expected targets
### Workflow engine SLO targets
- `resolveApprovers` p95 <= 150ms, p99 <= 300ms (normal load).
- `approve/decline` command p95 <= 250ms, p99 <= 500ms (excluding external notification delivery).
- Per-decision DB query budget:
  - resolve path <= 8 queries,
  - approve/decline path <= 12 queries.
- Error budget: <= 0.5% 5xx on command endpoints over 30-day window.

### Auth engine SLO targets
- `canAct` p95 <= 30ms, p99 <= 80ms.
- `batchCanAct` for 100 candidates p95 <= 120ms.
- Auth availability >= 99.95% monthly for command-critical APIs.
- Cache hit ratio target >= 85% for permission/scope checks (without sacrificing correctness).

### Security and correctness KPIs
- Unauthorized approval incidence: 0 tolerated.
- Duplicate decision writes: 0 tolerated (idempotency invariant).
- Stale-auth decision rate (decision made on outdated scope/role): < 0.1%.
- Mean time to detect failed auth integration path: < 5 minutes (alerting SLA).

### Instrumentation required
- Emit OpenTelemetry spans across workflow->auth calls with shared trace IDs.
- Log reason-coded authorization denials (`reason_code`) for analytics.
- Dashboard slices:
  - latency by strategy (`manager`, `role`, `permission`, `combined`),
  - denial reasons trend,
  - cache-hit vs miss impact,
  - query count distribution per command.

## Guardrails
- No runtime schema migration in app startup.
- Fail closed on invalid/missing workflow config.
- Single source of truth for authorization logic.
- Keep business side effects out of critical approval transaction path.
- Keep routing rules declarative and bounded (no arbitrary code execution).
- Do not allow arbitrary script execution for variable transforms/rules; use a constrained DSL.

## Extra hardening recommendations (for robust standalone engine)
- **Concurrency control**
  - Use optimistic locking (`version` column) on `WorkflowInstance` writes.
  - Enforce one active decision per step via unique constraints + idempotency keys.
- **Transactional safety**
  - Perform decision write + state transition in one DB transaction.
  - Emit domain events through an outbox table (not direct fire-and-forget in transaction).
- **Timeout and escalation policy**
  - Add per-step SLA (`due_at`) and escalation rules (reminder, auto-route, auto-decline).
  - Record escalation reason and actor (`system`) in audit log.
- **Separation of duties**
  - Support constraints like "request creator cannot approve" and "same actor cannot approve two critical steps".
  - Make SoD rules template-configurable and enforced in policy engine.
- **Template quality gates**
  - Validate templates before activation:
    - no unreachable steps,
    - no routing cycles unless explicitly allowed,
    - all referenced variables/rules resolvable,
    - at least one valid terminal path.
- **Replay and recovery**
  - Add command replay protection windows and dedupe store.
  - Support deterministic rebuild of workflow state from append-only step history.
- **Operational controls**
  - Add admin endpoints for:
    - requeue stuck notifications/events,
    - inspect rule-evaluation traces,
    - safe manual override with mandatory reason.
- **Security**
  - Encrypt sensitive step outputs at rest where needed (payroll/PII).
  - Redact sensitive variable values in logs while keeping audit metadata.
- **Scalability**
  - Partition/archive historical workflow instances by time/status.
  - Add read models/materialized views for dashboards instead of live heavy queries.
- **Compatibility discipline**
  - Version rule DSL and variable schema independently.
  - Keep migration tools for template upgrade with dry-run diff output.

## MVP cut (Phase 1: ship fast, stay clean)
### Build now (must-have)
- Core lifecycle: `submit`, `resolve`, `approve`, `decline`.
- Strategies: `manager`, `role`, `permission` (support `combined` only as manager+role union without advanced branching).
- UUID-only permissions across template/API/runtime.
- Location scope support: `same` and `all` only.
- Step output variables with strict schema validation (`output_schema`), including `payable_amount` use case.
- Basic conditional routing with a small constrained rule set:
  - numeric threshold checks,
  - equality checks,
  - boolean checks.
- Atomic decision + transition transaction.
- Idempotency for approve/decline commands.
- Full audit trail for all step decisions and rule-path selections.

### Defer to Phase 2 (nice-to-have)
- `adjust` with complex reroute graphs.
- Advanced location scopes (`parent`, `descendants`) and delegation descendants.
- Escalation/SLA automation.
- Outbox/event replay tooling UI.
- SoD policy matrix and advanced compliance constraints.
- DSL version migrations and template upgrade tooling.

### MVP data model minimum
- `WorkflowTemplate`, `WorkflowStep`, `WorkflowInstance`, `WorkflowStepInstance`.
- `WorkflowStep.output_schema` and `WorkflowStep.routing_rules`.
- `WorkflowStepInstance.outputs` (JSON) and `evaluated_rule_ids`.
- Idempotency table (`idempotency_key`, `command`, `resource_id`, `status`, `response_hash`).

### MVP acceptance criteria
- Can configure HR -> Finance timesheet path where HR writes `payable_amount`.
- Finance step receives HR output and routes by threshold rule.
- Same action retried with same idempotency key does not duplicate decisions.
- 95th percentile approver resolution stays bounded under load test target (define target before implementation).
- Audit export shows: actor, decision, timestamp, variables written, rule path chosen.

### Suggested implementation order (2-3 sprints)
1. **Sprint 1:** schema + core submit/resolve/approve/decline + UUID enforcement.
2. **Sprint 2:** output variables + threshold routing + audit completion.
3. **Sprint 3:** performance tuning + load test + production hardening basics.
