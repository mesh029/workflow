"use client";

import { useMemo, useState } from "react";

type Actor = {
  id: string;
  name: string;
  roles: string[];
  locationId: string;
};

type Company = {
  id: string;
  name: string;
  templateId: string;
  locationId: string;
  resources: { id: string; name: string; type: "timesheet" | "leave" | "travel" }[];
  roles: { id: string; name: string }[];
  actors: Actor[];
};

type MetricBucket = {
  endpoint: string;
  count: number;
  success: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
};

type LogEntry = {
  id: string;
  endpoint: string;
  status: number;
  durationMs: number;
  ok: boolean;
  body: unknown;
};

type ScenarioBootstrapResponse = {
  company: string;
  location: { id: string; name: string };
  approvers: {
    leaveHrh: { id: string; roleId: string; name: string }[];
    leaveTemp: { id: string; roleId: string; name: string }[];
    timesheetHrh: { id: string; roleId: string; name: string }[];
    timesheetTemp: { id: string; roleId: string; name: string }[];
  };
  templates: {
    leaveHrh: { id: string; resourceType: string };
    leaveTemp: { id: string; resourceType: string };
    timesheetHrh: { id: string; resourceType: string };
    timesheetTemp: { id: string; resourceType: string };
  };
};

type TemplateStepInput = {
  stepOrder: number;
  requiredPermissionId: string;
  strategy: "MANAGER" | "ROLE" | "PERMISSION" | "COMBINED";
  requiredRolesCsv: string;
  locationScope: "SAME" | "ALL";
  allowDecline: boolean;
  allowAdjust: boolean;
  outputSchemaJson: string;
  routingRulesJson: string;
};

type RealtimeScenarioSetup = {
  requesterId: string;
  leaveLocationId: string;
  timesheetLocationId: string;
  leaveTemplateId: string;
  timesheetTemplateId: string;
};

const COMPANIES: Company[] = [
  {
    id: crypto.randomUUID(),
    name: "Acme Manufacturing",
    templateId: crypto.randomUUID(),
    locationId: crypto.randomUUID(),
    resources: [
      { id: crypto.randomUUID(), name: "Weekly Timesheet - Plant A", type: "timesheet" },
      { id: crypto.randomUUID(), name: "Leave Request - Production Staff", type: "leave" },
      { id: crypto.randomUUID(), name: "Travel Claim - Supplier Audit", type: "travel" },
    ],
    roles: [
      { id: crypto.randomUUID(), name: "HR_MANAGER" },
      { id: crypto.randomUUID(), name: "FINANCE_ANALYST" },
      { id: crypto.randomUUID(), name: "FINANCE_MANAGER" },
    ],
    actors: [
      { id: crypto.randomUUID(), name: "Aisha (HR)", roles: [], locationId: crypto.randomUUID() },
      { id: crypto.randomUUID(), name: "Brian (Finance Analyst)", roles: [], locationId: crypto.randomUUID() },
      { id: crypto.randomUUID(), name: "Cynthia (Finance Manager)", roles: [], locationId: crypto.randomUUID() },
    ],
  },
  {
    id: crypto.randomUUID(),
    name: "Globex Services",
    templateId: crypto.randomUUID(),
    locationId: crypto.randomUUID(),
    resources: [
      { id: crypto.randomUUID(), name: "Weekly Timesheet - Consulting Team", type: "timesheet" },
      { id: crypto.randomUUID(), name: "Leave Request - Project Office", type: "leave" },
      { id: crypto.randomUUID(), name: "Travel Claim - Client Visit", type: "travel" },
    ],
    roles: [
      { id: crypto.randomUUID(), name: "HR_MANAGER" },
      { id: crypto.randomUUID(), name: "PROJECT_MANAGER" },
      { id: crypto.randomUUID(), name: "FINANCE_REVIEWER" },
    ],
    actors: [
      { id: crypto.randomUUID(), name: "Daniel (HR)", roles: [], locationId: crypto.randomUUID() },
      { id: crypto.randomUUID(), name: "Esther (Project Mgr)", roles: [], locationId: crypto.randomUUID() },
      { id: crypto.randomUUID(), name: "Fred (Finance)", roles: [], locationId: crypto.randomUUID() },
    ],
  },
];

// Assign role IDs to actors after role generation so each scenario has realistic role maps.
for (const company of COMPANIES) {
  if (company.actors.length >= 3 && company.roles.length >= 3) {
    company.actors[0]!.roles = [company.roles[0]!.id];
    company.actors[1]!.roles = [company.roles[1]!.id];
    company.actors[2]!.roles = [company.roles[2]!.id];
  }
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx] ?? 0;
}

function nowMs() {
  if (typeof performance !== "undefined") return performance.now();
  return Date.now();
}

export default function Home() {
  const [companyId, setCompanyId] = useState(COMPANIES[0]?.id ?? "");
  const [templateIdInput, setTemplateIdInput] = useState(COMPANIES[0]?.templateId ?? "");
  const [workflowInstanceId, setWorkflowInstanceId] = useState("");
  const [resourceId, setResourceId] = useState(COMPANIES[0]?.resources[0]?.id ?? crypto.randomUUID());
  const [payableAmount, setPayableAmount] = useState("1500");
  const [sendApproveOutputs, setSendApproveOutputs] = useState(false);
  const [catalogName, setCatalogName] = useState("");
  const [catalogCreated, setCatalogCreated] = useState<{ resourceTypeId?: string; roleId?: string; locationId?: string }>({});
  const [templateCreate, setTemplateCreate] = useState<{ resourceTypeName: string; locationId: string }>({
    resourceTypeName: "",
    locationId: "",
  });
  const [stepDraft, setStepDraft] = useState<TemplateStepInput>({
    stepOrder: 1,
    requiredPermissionId: crypto.randomUUID(),
    strategy: "ROLE",
    requiredRolesCsv: "",
    locationScope: "ALL",
    allowDecline: true,
    allowAdjust: false,
    outputSchemaJson: "",
    routingRulesJson: "",
  });
  const [templateSteps, setTemplateSteps] = useState<TemplateStepInput[]>([]);
  const [approverId, setApproverId] = useState("");
  const [trackedInstance, setTrackedInstance] = useState<unknown>(null);
  const [scenarioCompanyName, setScenarioCompanyName] = useState("Sample Dynamics");
  const [scenarioBootstrap, setScenarioBootstrap] = useState<ScenarioBootstrapResponse | null>(
    null,
  );
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [runningPerf, setRunningPerf] = useState(false);
  const [realtimeSetup, setRealtimeSetup] = useState<RealtimeScenarioSetup | null>(null);
  const [leaveForm, setLeaveForm] = useState({ employeeType: "HRH" as "HRH" | "TEMP", reason: "Annual leave", locationId: "" });
  const [timesheetForm, setTimesheetForm] = useState({ employeeType: "HRH" as "HRH" | "TEMP", weekLabel: "2026-W12", locationId: "" });
  const [approvalTimeline, setApprovalTimeline] = useState<
    { flow: "leave" | "timesheet"; workflowId: string; actorId: string; actedAt: string; stepId: string }[]
  >([]);
  const [declineMode, setDeclineMode] = useState<"TERMINAL" | "RETURN_PREVIOUS" | "RETURN_CREATOR">(
    "TERMINAL",
  );
  const [tenStepSetup, setTenStepSetup] = useState<{ hqId: string; branch1Id: string; branch2Id: string; roles: Record<string, string>; leaveTemplateId: string; timesheetTemplateId: string; requesterId: string } | null>(null);

  const company = useMemo(
    () => COMPANIES.find((candidate) => candidate.id === companyId) ?? COMPANIES[0],
    [companyId],
  );

  const actorOptions = company?.actors ?? [];
  const resourceOptions = company?.resources ?? [];
  const requesterId = actorOptions[0]?.id ?? "";
  const managerId = actorOptions[2]?.id ?? "";
  const selectedApproverId = approverId || managerId;

  const onCompanyChange = (nextCompanyId: string) => {
    setCompanyId(nextCompanyId);
    const selected = COMPANIES.find((item) => item.id === nextCompanyId);
    setTemplateIdInput(selected?.templateId ?? "");
    if (selected?.resources[0]?.id) {
      setResourceId(selected.resources[0].id);
    }
  };

  const appendLog = (entry: LogEntry) => {
    setLogs((prev) => [entry, ...prev].slice(0, 50));
  };

  const callApi = async (endpoint: string, body: unknown) => {
    const start = nowMs();
    let status = 500;
    let parsed: unknown = null;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      status = response.status;
      parsed = await response.json();
      return { ok: response.ok, status, body: parsed, durationMs: nowMs() - start };
    } catch (error) {
      parsed = { error: "NETWORK_ERROR", message: String(error) };
      return { ok: false, status, body: parsed, durationMs: nowMs() - start };
    }
  };

  const onSubmitFlow = async () => {
    if (!company) return;
    const result = await callApi("/api/workflow/submit", {
      templateId: templateIdInput,
      resourceId,
      actorId: requesterId,
    });
    if (result.ok && isObject(result.body) && typeof result.body.workflowInstanceId === "string") {
      setWorkflowInstanceId(result.body.workflowInstanceId);
    }
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/workflow/submit",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
  };

  const onResolve = async () => {
    if (!company || !workflowInstanceId) return;
    const candidateActorIds = actorOptions.map((actor) => actor.id);
    const candidateRolesByActorId = Object.fromEntries(
      actorOptions.map((actor) => [actor.id, actor.roles]),
    );
    const candidateLocationByActorId = Object.fromEntries(
      actorOptions.map((actor) => [actor.id, actor.locationId]),
    );
    const result = await callApi("/api/workflow/resolve", {
      workflowInstanceId,
      actorId: requesterId,
      candidateActorIds,
      managerActorId: managerId,
      candidateRolesByActorId,
      candidateLocationByActorId,
    });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/workflow/resolve",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
  };

  const onApprove = async () => {
    if (!workflowInstanceId) return;
    const parsedAmount = Number(payableAmount);
    const result = await callApi("/api/workflow/approve", {
      workflowInstanceId,
      actorId: selectedApproverId,
      idempotencyKey: `approve-${crypto.randomUUID()}`,
      outputs: sendApproveOutputs && Number.isFinite(parsedAmount) ? { payable_amount: parsedAmount } : undefined,
      comment: "Approved from simulator UI",
    });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/workflow/approve",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
  };

  const onDecline = async () => {
    if (!workflowInstanceId) return;
    const result = await callApi("/api/workflow/decline", {
      workflowInstanceId,
      actorId: selectedApproverId,
      idempotencyKey: `decline-${crypto.randomUUID()}`,
      comment: "Declined from simulator UI",
      declineMode,
    });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/workflow/decline",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
  };

  const runDeclineReworkProof = async () => {
    const stamp = Date.now().toString().slice(-6);
    const hq = await callApi("/api/admin/catalog/locations", { name: `Sight HQ ${stamp}` });
    const remote = await callApi("/api/admin/catalog/locations", { name: `Sight Remote ${stamp}` });
    if (!hq.ok || !remote.ok || !isObject(hq.body) || !isObject(remote.body)) return;
    const hqId = hq.body.id as string;
    const remoteId = remote.body.id as string;

    const roleHr = await callApi("/api/admin/catalog/roles", { name: `SIGHT_HR_${stamp}` });
    const roleAdmin = await callApi("/api/admin/catalog/roles", { name: `SIGHT_ADMIN_${stamp}` });
    if (!roleHr.ok || !roleAdmin.ok || !isObject(roleHr.body) || !isObject(roleAdmin.body)) return;
    const hrRoleId = roleHr.body.id as string;
    const adminRoleId = roleAdmin.body.id as string;

    const hr = await callApi("/api/admin/approvers", { name: `HR ${stamp}`, company: "SightCo", employeeType: "HRH", roleId: hrRoleId, locationId: hqId });
    const adminHq = await callApi("/api/admin/approvers", { name: `Admin HQ ${stamp}`, company: "SightCo", employeeType: "HRH", roleId: adminRoleId, locationId: hqId });
    const adminRemote = await callApi("/api/admin/approvers", { name: `Admin Remote ${stamp}`, company: "SightCo", employeeType: "HRH", roleId: adminRoleId, locationId: remoteId });
    if (![hr, adminHq, adminRemote].every((v) => v.ok && isObject(v.body))) return;
    const hrId = (hr.body as Record<string, unknown>).id as string;
    const adminHqId = (adminHq.body as Record<string, unknown>).id as string;

    const mkTemplate = async (resourceType: string, steps: unknown[]) =>
      callApi("/api/admin/templates/create", { resourceType, locationId: hqId, activate: true, steps });

    const leaveTpl = await mkTemplate(`sight_leave_hrh_${stamp}`, [
      { stepOrder: 1, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [hrRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 2, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [adminRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 3, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [adminRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: false },
    ]);
    const timeTpl = await mkTemplate(`sight_timesheet_hrh_${stamp}`, [
      { stepOrder: 1, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [hrRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: true, outputSchema: { fields: { payable_amount: { type: "number", required: true } } } },
      { stepOrder: 2, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [adminRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 3, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [adminRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: false },
    ]);
    if (!leaveTpl.ok || !timeTpl.ok || !isObject(leaveTpl.body) || !isObject(timeTpl.body)) return;

    const runFlow = async (templateId: string, kind: "leave" | "timesheet", declineAtAdmin: boolean) => {
      const submit = await callApi("/api/workflow/submit", { templateId, resourceId: crypto.randomUUID(), actorId: hrId });
      if (!submit.ok || !isObject(submit.body)) return;
      const workflowId = submit.body.workflowInstanceId as string;

      const r1 = await callApi("/api/workflow/resolve", { workflowInstanceId: workflowId, actorId: hrId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
      appendLog({ id: crypto.randomUUID(), endpoint: `proof/${kind}/resolve-step1`, status: r1.status, durationMs: r1.durationMs, ok: r1.ok, body: r1.body });
      await callApi("/api/workflow/approve", { workflowInstanceId: workflowId, actorId: hrId, idempotencyKey: `${kind}-hr-${crypto.randomUUID()}`, comment: `HR comment for ${kind}`, outputs: kind === "timesheet" ? { payable_amount: 1300 } : undefined });

      const r2 = await callApi("/api/workflow/resolve", { workflowInstanceId: workflowId, actorId: hrId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
      appendLog({ id: crypto.randomUUID(), endpoint: `proof/${kind}/resolve-step2`, status: r2.status, durationMs: r2.durationMs, ok: r2.ok, body: r2.body });
      if (declineAtAdmin) {
        await callApi("/api/workflow/decline", { workflowInstanceId: workflowId, actorId: adminHqId, idempotencyKey: `${kind}-admin-return-${crypto.randomUUID()}`, comment: "Admin requests rework", declineMode: "RETURN_PREVIOUS" });
        await callApi("/api/workflow/resolve", { workflowInstanceId: workflowId, actorId: hrId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
        await callApi("/api/workflow/decline", { workflowInstanceId: workflowId, actorId: hrId, idempotencyKey: `${kind}-hr-terminal-${crypto.randomUUID()}`, comment: "HR declines completely and returns to creator", declineMode: "TERMINAL" });
      } else {
        await callApi("/api/workflow/approve", { workflowInstanceId: workflowId, actorId: adminHqId, idempotencyKey: `${kind}-admin-${crypto.randomUUID()}`, comment: "Admin approved" });
        await callApi("/api/workflow/resolve", { workflowInstanceId: workflowId, actorId: hrId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
        await callApi("/api/workflow/approve", { workflowInstanceId: workflowId, actorId: adminHqId, idempotencyKey: `${kind}-final-${crypto.randomUUID()}`, comment: "Final admin approval" });
      }

      const tracked = await fetch(`/api/workflow/instance/${workflowId}`).then((r) => r.json());
      appendLog({ id: crypto.randomUUID(), endpoint: `proof/${kind}/tracker`, status: 200, durationMs: 0, ok: true, body: tracked });
    };

    await runFlow(leaveTpl.body.templateId as string, "leave", false);
    await runFlow(timeTpl.body.templateId as string, "timesheet", true);
  };

  // Admin/catalog helpers
  const createResourceType = async () => {
    const name = catalogName || `resource_${Date.now()}`;
    const result = await callApi("/api/admin/catalog/resource-types", { name });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/admin/catalog/resource-types",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
    if (result.ok && isObject(result.body)) {
      const id = typeof (result.body as Record<string, unknown>).id === "string" ? (result.body as Record<string, unknown>).id as string : undefined;
      if (id) setCatalogCreated((c) => ({ ...c, resourceTypeId: id }));
    }
  };
  const createRole = async () => {
    const name = catalogName || `ROLE_${Date.now()}`;
    const result = await callApi("/api/admin/catalog/roles", { name });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/admin/catalog/roles",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
    if (result.ok && isObject(result.body)) {
      const id = typeof (result.body as Record<string, unknown>).id === "string" ? (result.body as Record<string, unknown>).id as string : undefined;
      if (id) setCatalogCreated((c) => ({ ...c, roleId: id }));
    }
  };
  const createLocation = async () => {
    const name = catalogName || `HQ ${Date.now()}`;
    const result = await callApi("/api/admin/catalog/locations", { name });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/admin/catalog/locations",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
    if (result.ok && isObject(result.body)) {
      const id = typeof (result.body as Record<string, unknown>).id === "string" ? (result.body as Record<string, unknown>).id as string : undefined;
      if (id) {
        setCatalogCreated((c) => ({ ...c, locationId: id }));
        setTemplateCreate((t) => ({ ...t, locationId: id }));
      }
    }
  };

  const createTemplate = async () => {
    try {
      const steps = templateSteps.map((s) => {
        const requiredRoles = s.requiredRolesCsv
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean);
        return {
          stepOrder: s.stepOrder,
          requiredPermissionId: s.requiredPermissionId,
          strategy: s.strategy,
          requiredRoles,
          locationScope: s.locationScope,
          allowDecline: s.allowDecline,
          allowAdjust: s.allowAdjust,
          outputSchema: s.outputSchemaJson ? JSON.parse(s.outputSchemaJson) : undefined,
          routingRules: s.routingRulesJson ? JSON.parse(s.routingRulesJson) : undefined,
        };
      });

      const res = await callApi("/api/admin/templates/create", {
        resourceType: templateCreate.resourceTypeName || "dynamic_resource",
        locationId: templateCreate.locationId || company?.locationId,
        activate: true,
        steps,
      });
      appendLog({
        id: crypto.randomUUID(),
        endpoint: "/api/admin/templates/create",
        status: res.status,
        durationMs: res.durationMs,
        ok: res.ok,
        body: res.body,
      });
      if (res.ok && isObject(res.body)) {
        const templateId = typeof (res.body as Record<string, unknown>).templateId === "string" ? (res.body as Record<string, unknown>).templateId as string : undefined;
        // Set as the company's template for quick submits
        if (templateId) setTemplateIdInput(templateId);
      }
    } catch (e) {
      appendLog({
        id: crypto.randomUUID(),
        endpoint: "ui/template-builder",
        status: 0,
        durationMs: 0,
        ok: false,
        body: { error: "INVALID_STEP_CONFIGURATION", message: String(e) },
      });
    }
  };

  const addTemplateStep = () => {
    setTemplateSteps((prev) => [...prev, stepDraft].sort((a, b) => a.stepOrder - b.stepOrder));
    setStepDraft((s) => ({
      ...s,
      stepOrder: s.stepOrder + 1,
      requiredPermissionId: crypto.randomUUID(),
      requiredRolesCsv: "",
      outputSchemaJson: "",
      routingRulesJson: "",
    }));
  };

  const removeTemplateStep = (index: number) => {
    setTemplateSteps((prev) => prev.filter((_, i) => i !== index));
  };

  // Tracking helpers
  const refreshTracking = async () => {
    if (!workflowInstanceId) return;
    try {
      const r = await fetch(`/api/workflow/instance/${workflowInstanceId}`);
      const j = await r.json();
      setTrackedInstance(j);
      appendLog({
        id: crypto.randomUUID(),
        endpoint: `/api/workflow/instance/${workflowInstanceId}`,
        status: r.status,
        durationMs: 0,
        ok: r.ok,
        body: j,
      });
    } catch (e) {
      setTrackedInstance({ error: "FETCH_FAILED", message: String(e) });
    }
  };

  const onAuthorize = async () => {
    if (!company) return;
    const result = await callApi("/api/auth/authorize", {
      actorId: requesterId,
      requiredPermissionId: crypto.randomUUID(),
      locationId: company.locationId,
      action: "approve",
      workflowContext: { source: "frontend-simulator" },
    });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/auth/authorize",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
  };

  const onBatchAuthorize = async () => {
    if (!company) return;
    const requests = actorOptions.map((actor) => ({
      actorId: actor.id,
      requiredPermissionId: crypto.randomUUID(),
      locationId: company.locationId,
      action: "resolve",
      workflowContext: {
        source: "frontend-simulator",
        actorLocationId: actor.locationId,
      },
    }));
    const result = await callApi("/api/auth/batch-authorize", requests);
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/auth/batch-authorize",
      status: result.status,
      durationMs: result.durationMs,
      ok: result.ok,
      body: result.body,
    });
  };

  const runQuickPerf = async () => {
    if (runningPerf || !workflowInstanceId) return;
    setRunningPerf(true);
    try {
      for (let i = 0; i < 25; i++) {
        await onResolve();
      }
      for (let i = 0; i < 25; i++) {
        await onAuthorize();
      }
      for (let i = 0; i < 25; i++) {
        await onBatchAuthorize();
      }
    } finally {
      setRunningPerf(false);
    }
  };

  const runFiveStepProof = async () => {
    const submit = await callApi("/api/workflow/submit", {
      templateId: templateIdInput,
      resourceId: crypto.randomUUID(),
      actorId: requesterId,
    });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/workflow/submit",
      status: submit.status,
      durationMs: submit.durationMs,
      ok: submit.ok,
      body: submit.body,
    });
    if (!submit.ok || !isObject(submit.body) || typeof submit.body.workflowInstanceId !== "string") {
      return;
    }

    const workflowId = submit.body.workflowInstanceId;
    setWorkflowInstanceId(workflowId);

    for (let i = 0; i < 8; i += 1) {
      const resolved = await callApi("/api/workflow/resolve", {
        workflowInstanceId: workflowId,
        actorId: requesterId,
        candidateActorIds: [],
        managerActorId: undefined,
        candidateRolesByActorId: {},
        candidateLocationByActorId: {},
      });
      appendLog({
        id: crypto.randomUUID(),
        endpoint: "/api/workflow/resolve",
        status: resolved.status,
        durationMs: resolved.durationMs,
        ok: resolved.ok,
        body: resolved.body,
      });
      if (!resolved.ok || !isObject(resolved.body) || !Array.isArray(resolved.body.eligibleActors)) {
        break;
      }
      const nextActorId = resolved.body.eligibleActors[0];
      if (typeof nextActorId !== "string") break;
      setApproverId(nextActorId);

      const approve = await callApi("/api/workflow/approve", {
        workflowInstanceId: workflowId,
        actorId: nextActorId,
        idempotencyKey: `proof-approve-${crypto.randomUUID()}`,
        comment: `Auto proof step ${i + 1}`,
      });
      appendLog({
        id: crypto.randomUUID(),
        endpoint: "/api/workflow/approve",
        status: approve.status,
        durationMs: approve.durationMs,
        ok: approve.ok,
        body: approve.body,
      });
      if (!approve.ok) break;
    }
    await refreshTracking();
  };

  const runManagerScopeProof = async () => {
    const stamp = Date.now().toString().slice(-6);
    const sameLocation = await callApi("/api/admin/catalog/locations", { name: `Manager Scope HQ ${stamp}` });
    const otherLocation = await callApi("/api/admin/catalog/locations", { name: `Manager Scope Branch ${stamp}` });
    if (!sameLocation.ok || !otherLocation.ok || !isObject(sameLocation.body) || !isObject(otherLocation.body)) return;
    const locA = sameLocation.body.id as string;
    const locB = otherLocation.body.id as string;

    const roleEmployee = await callApi("/api/admin/catalog/roles", { name: `ROLE_EMPLOYEE_${stamp}` });
    const roleManager = await callApi("/api/admin/catalog/roles", { name: `ROLE_MANAGER_${stamp}` });
    const roleFinance = await callApi("/api/admin/catalog/roles", { name: `ROLE_FINANCE_${stamp}` });
    if (![roleEmployee, roleManager, roleFinance].every((r) => r.ok)) return;
    const employeeRoleId = (roleEmployee.body as Record<string, unknown>).id as string;
    const managerRoleId = (roleManager.body as Record<string, unknown>).id as string;
    const financeRoleId = (roleFinance.body as Record<string, unknown>).id as string;

    const managerA = await callApi("/api/admin/approvers", {
      name: `Manager A ${stamp}`,
      company: "ManagerScopeCo",
      employeeType: "HRH",
      roleId: managerRoleId,
      locationId: locA,
    });
    const managerB = await callApi("/api/admin/approvers", {
      name: `Manager B ${stamp}`,
      company: "ManagerScopeCo",
      employeeType: "HRH",
      roleId: managerRoleId,
      locationId: locB,
    });
    const financeA = await callApi("/api/admin/approvers", {
      name: `Finance A ${stamp}`,
      company: "ManagerScopeCo",
      employeeType: "HRH",
      roleId: financeRoleId,
      locationId: locA,
    });
    const financeB = await callApi("/api/admin/approvers", {
      name: `Finance B ${stamp}`,
      company: "ManagerScopeCo",
      employeeType: "HRH",
      roleId: financeRoleId,
      locationId: locB,
    });
    if (![managerA, managerB, financeA, financeB].every((r) => r.ok)) return;

    const requester = await callApi("/api/admin/approvers", {
      name: `Employee Submitter ${stamp}`,
      company: "ManagerScopeCo",
      employeeType: "HRH",
      roleId: employeeRoleId,
      locationId: locA,
      managerId: (managerA.body as Record<string, unknown>).id as string,
    });
    if (!requester.ok || !isObject(requester.body)) return;
    const requesterId = requester.body.id as string;

    const resourceType = await callApi("/api/admin/catalog/resource-types", {
      name: `manager_scope_leave_hrh_${stamp}`,
      description: "Manager-first and scoped proof",
    });
    if (!resourceType.ok || !isObject(resourceType.body)) return;
    const resourceTypeName = resourceType.body.name as string;

    const createdTemplate = await callApi("/api/admin/templates/create", {
      resourceType: resourceTypeName,
      locationId: locA,
      activate: true,
      steps: [
        {
          stepOrder: 1,
          requiredPermissionId: crypto.randomUUID(),
          strategy: "MANAGER",
          requiredRoles: [],
          locationScope: "SAME",
          allowDecline: true,
          allowAdjust: false,
        },
        {
          stepOrder: 2,
          requiredPermissionId: crypto.randomUUID(),
          strategy: "ROLE",
          requiredRoles: [financeRoleId],
          locationScope: "SAME",
          allowDecline: true,
          allowAdjust: false,
        },
        {
          stepOrder: 3,
          requiredPermissionId: crypto.randomUUID(),
          strategy: "ROLE",
          requiredRoles: [financeRoleId],
          locationScope: "ALL",
          allowDecline: true,
          allowAdjust: false,
        },
      ],
    });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/admin/templates/create", status: createdTemplate.status, durationMs: createdTemplate.durationMs, ok: createdTemplate.ok, body: createdTemplate.body });
    if (!createdTemplate.ok || !isObject(createdTemplate.body)) return;
    const templateId = createdTemplate.body.templateId as string;
    setTemplateIdInput(templateId);

    const submit = await callApi("/api/workflow/submit", {
      templateId,
      resourceId: crypto.randomUUID(),
      actorId: requesterId,
    });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/submit", status: submit.status, durationMs: submit.durationMs, ok: submit.ok, body: submit.body });
    if (!submit.ok || !isObject(submit.body)) return;
    const wf = submit.body.workflowInstanceId as string;
    setWorkflowInstanceId(wf);

    const resolve1 = await callApi("/api/workflow/resolve", { workflowInstanceId: wf, actorId: requesterId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/resolve", status: resolve1.status, durationMs: resolve1.durationMs, ok: resolve1.ok, body: resolve1.body });
    if (!resolve1.ok || !isObject(resolve1.body) || !Array.isArray(resolve1.body.eligibleActors)) return;
    const managerResolved = resolve1.body.eligibleActors[0] as string;
    setApproverId(managerResolved);
    const approve1 = await callApi("/api/workflow/approve", { workflowInstanceId: wf, actorId: managerResolved, idempotencyKey: `mgr-proof-1-${crypto.randomUUID()}`, comment: "manager approved" });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/approve", status: approve1.status, durationMs: approve1.durationMs, ok: approve1.ok, body: approve1.body });

    const resolve2 = await callApi("/api/workflow/resolve", { workflowInstanceId: wf, actorId: requesterId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/resolve", status: resolve2.status, durationMs: resolve2.durationMs, ok: resolve2.ok, body: resolve2.body });
    if (!resolve2.ok || !isObject(resolve2.body) || !Array.isArray(resolve2.body.eligibleActors)) return;
    const financeSame = resolve2.body.eligibleActors[0] as string;
    const approve2 = await callApi("/api/workflow/approve", { workflowInstanceId: wf, actorId: financeSame, idempotencyKey: `mgr-proof-2-${crypto.randomUUID()}`, comment: "finance same-location approved" });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/approve", status: approve2.status, durationMs: approve2.durationMs, ok: approve2.ok, body: approve2.body });

    const resolve3 = await callApi("/api/workflow/resolve", { workflowInstanceId: wf, actorId: requesterId, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/resolve", status: resolve3.status, durationMs: resolve3.durationMs, ok: resolve3.ok, body: resolve3.body });
    await refreshTracking();
  };

  const setupRealtimeLeaveTimesheet = async () => {
    const stamp = Date.now().toString().slice(-6);
    const leaveLocation = await callApi("/api/admin/catalog/locations", { name: `Realtime Leave HQ ${stamp}` });
    const timesheetLocation = await callApi("/api/admin/catalog/locations", { name: `Realtime Timesheet Hub ${stamp}` });
    if (!leaveLocation.ok || !timesheetLocation.ok || !isObject(leaveLocation.body) || !isObject(timesheetLocation.body)) return;
    const leaveLocationId = leaveLocation.body.id as string;
    const timesheetLocationId = timesheetLocation.body.id as string;

    const roleManager = await callApi("/api/admin/catalog/roles", { name: `REALTIME_MANAGER_${stamp}` });
    const roleHr = await callApi("/api/admin/catalog/roles", { name: `REALTIME_HR_${stamp}` });
    const rolePayroll = await callApi("/api/admin/catalog/roles", { name: `REALTIME_PAYROLL_${stamp}` });
    const roleFinance = await callApi("/api/admin/catalog/roles", { name: `REALTIME_FINANCE_${stamp}` });
    const roleController = await callApi("/api/admin/catalog/roles", { name: `REALTIME_CONTROLLER_${stamp}` });
    const roleDirector = await callApi("/api/admin/catalog/roles", { name: `REALTIME_DIRECTOR_${stamp}` });
    if (![roleManager, roleHr, rolePayroll, roleFinance, roleController, roleDirector].every((r) => r.ok)) return;

    const managerRoleId = (roleManager.body as Record<string, unknown>).id as string;
    const hrRoleId = (roleHr.body as Record<string, unknown>).id as string;
    const payrollRoleId = (rolePayroll.body as Record<string, unknown>).id as string;
    const financeRoleId = (roleFinance.body as Record<string, unknown>).id as string;
    const controllerRoleId = (roleController.body as Record<string, unknown>).id as string;
    const directorRoleId = (roleDirector.body as Record<string, unknown>).id as string;

    const manager = await callApi("/api/admin/approvers", {
      name: `Realtime Manager ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: managerRoleId,
      locationId: leaveLocationId,
    });
    const requester = await callApi("/api/admin/approvers", {
      name: `Realtime Requester ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: hrRoleId,
      locationId: leaveLocationId,
      managerId: (manager.body as Record<string, unknown>).id as string,
    });
    const hrApprover = await callApi("/api/admin/approvers", {
      name: `Realtime HR ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: hrRoleId,
      locationId: leaveLocationId,
    });
    const payroll = await callApi("/api/admin/approvers", {
      name: `Realtime Payroll ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: payrollRoleId,
      locationId: timesheetLocationId,
    });
    const finance = await callApi("/api/admin/approvers", {
      name: `Realtime Finance ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: financeRoleId,
      locationId: timesheetLocationId,
    });
    const controller = await callApi("/api/admin/approvers", {
      name: `Realtime Controller ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: controllerRoleId,
      locationId: timesheetLocationId,
    });
    const director = await callApi("/api/admin/approvers", {
      name: `Realtime Director ${stamp}`,
      company: "RealtimeCo",
      employeeType: "HRH",
      roleId: directorRoleId,
      locationId: timesheetLocationId,
    });
    if (![manager, requester, hrApprover, payroll, finance, controller, director].every((r) => r.ok)) return;

    const leaveTemplate = await callApi("/api/admin/templates/create", {
      resourceType: "realtime_leave_hrh",
      locationId: leaveLocationId,
      activate: true,
      steps: [
        { stepOrder: 1, requiredPermissionId: crypto.randomUUID(), strategy: "MANAGER", requiredRoles: [], locationScope: "SAME", allowDecline: true, allowAdjust: false },
        { stepOrder: 2, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [hrRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: false },
        { stepOrder: 3, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [managerRoleId], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      ],
    });
    const timesheetTemplate = await callApi("/api/admin/templates/create", {
      resourceType: "realtime_timesheet_hrh",
      locationId: timesheetLocationId,
      activate: true,
      steps: [
        { stepOrder: 1, requiredPermissionId: crypto.randomUUID(), strategy: "MANAGER", requiredRoles: [], locationScope: "ALL", allowDecline: true, allowAdjust: false, outputSchema: { fields: { actual_pay: { type: "number", required: true } } } },
        { stepOrder: 2, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [payrollRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: false },
        { stepOrder: 3, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [financeRoleId], locationScope: "SAME", allowDecline: true, allowAdjust: false },
        { stepOrder: 4, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [controllerRoleId], locationScope: "ALL", allowDecline: true, allowAdjust: false },
        { stepOrder: 5, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [directorRoleId], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      ],
    });
    if (!leaveTemplate.ok || !timesheetTemplate.ok || !isObject(leaveTemplate.body) || !isObject(timesheetTemplate.body)) return;

    setRealtimeSetup({
      requesterId: (requester.body as Record<string, unknown>).id as string,
      leaveLocationId,
      timesheetLocationId,
      leaveTemplateId: leaveTemplate.body.templateId as string,
      timesheetTemplateId: timesheetTemplate.body.templateId as string,
    });
    setLeaveForm((v) => ({ ...v, locationId: leaveLocationId }));
    setTimesheetForm((v) => ({ ...v, locationId: timesheetLocationId }));
    appendLog({ id: crypto.randomUUID(), endpoint: "ui/realtime-setup", status: 200, durationMs: 0, ok: true, body: { leaveLocationId, timesheetLocationId } });
  };

  const chooseTemplate = async (requestType: "leave" | "timesheet", locationId: string) => {
    const selected = await callApi("/api/workflow/template/select", {
      requestType,
      employeeType: "HRH",
      locationId,
    });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/template/select", status: selected.status, durationMs: selected.durationMs, ok: selected.ok, body: selected.body });
    if (!selected.ok || !isObject(selected.body) || typeof selected.body.templateId !== "string") return null;
    return selected.body.templateId;
  };

  const runApprovalChain = async (workflowId: string, requesterIdForFlow: string, flow: "leave" | "timesheet") => {
    for (let i = 0; i < 8; i += 1) {
      const resolved = await callApi("/api/workflow/resolve", {
        workflowInstanceId: workflowId,
        actorId: requesterIdForFlow,
        candidateActorIds: [],
        managerActorId: undefined,
        candidateRolesByActorId: {},
        candidateLocationByActorId: {},
      });
      appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/resolve", status: resolved.status, durationMs: resolved.durationMs, ok: resolved.ok, body: resolved.body });
      if (!resolved.ok || !isObject(resolved.body) || !Array.isArray(resolved.body.eligibleActors)) break;
      const actorId = resolved.body.eligibleActors[0];
      if (typeof actorId !== "string") break;
      const approve = await callApi("/api/workflow/approve", {
        workflowInstanceId: workflowId,
        actorId,
        idempotencyKey: `${flow}-approval-${crypto.randomUUID()}`,
        outputs: flow === "timesheet" && i === 0 ? { actual_pay: 1200 } : undefined,
        comment: `${flow} approval step ${i + 1}`,
      });
      appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/approve", status: approve.status, durationMs: approve.durationMs, ok: approve.ok, body: approve.body });
      if (!approve.ok) break;
    }
    const tracking = await fetch(`/api/workflow/instance/${workflowId}`).then((r) => r.json());
    if (isObject(tracking) && Array.isArray(tracking.stepInstances)) {
      const lines = (tracking.stepInstances as Array<Record<string, unknown>>)
        .filter((s) => typeof s.actedById === "string" && typeof s.actedAt === "string")
        .map((s) => ({
          flow,
          workflowId,
          actorId: s.actedById as string,
          actedAt: s.actedAt as string,
          stepId: String(s.stepId ?? ""),
        }));
      setApprovalTimeline((prev) => [...lines, ...prev]);
    }
  };

  const submitRealtimeLeave = async () => {
    if (!realtimeSetup) return;
    const templateId = (await chooseTemplate("leave", leaveForm.locationId || realtimeSetup.leaveLocationId)) ?? realtimeSetup.leaveTemplateId;
    const submitted = await callApi("/api/workflow/submit", {
      templateId,
      resourceId: crypto.randomUUID(),
      actorId: realtimeSetup.requesterId,
      requestKind: "leave",
      reason: leaveForm.reason,
    });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/submit", status: submitted.status, durationMs: submitted.durationMs, ok: submitted.ok, body: submitted.body });
    if (submitted.ok && isObject(submitted.body) && typeof submitted.body.workflowInstanceId === "string") {
      await runApprovalChain(submitted.body.workflowInstanceId, realtimeSetup.requesterId, "leave");
    }
  };

  const submitRealtimeTimesheet = async () => {
    if (!realtimeSetup) return;
    const templateId = (await chooseTemplate("timesheet", timesheetForm.locationId || realtimeSetup.timesheetLocationId)) ?? realtimeSetup.timesheetTemplateId;
    const submitted = await callApi("/api/workflow/submit", {
      templateId,
      resourceId: crypto.randomUUID(),
      actorId: realtimeSetup.requesterId,
      requestKind: "timesheet",
      weekLabel: timesheetForm.weekLabel,
    });
    appendLog({ id: crypto.randomUUID(), endpoint: "/api/workflow/submit", status: submitted.status, durationMs: submitted.durationMs, ok: submitted.ok, body: submitted.body });
    if (submitted.ok && isObject(submitted.body) && typeof submitted.body.workflowInstanceId === "string") {
      await runApprovalChain(submitted.body.workflowInstanceId, realtimeSetup.requesterId, "timesheet");
    }
  };

  const setupTenStepVersatile = async () => {
    const stamp = Date.now().toString().slice(-6);
    const hq = await callApi("/api/admin/catalog/locations", { name: `Versa HQ ${stamp}` });
    const branch1 = await callApi("/api/admin/catalog/locations", { name: `Versa Branch1 ${stamp}` });
    const branch2 = await callApi("/api/admin/catalog/locations", { name: `Versa Branch2 ${stamp}` });
    if (![hq, branch1, branch2].every((r) => r.ok) || !isObject(hq.body) || !isObject(branch1.body) || !isObject(branch2.body)) return;
    const hqId = hq.body.id as string;
    const branch1Id = branch1.body.id as string;
    const branch2Id = branch2.body.id as string;

    const roleNames = [
      "EMPLOYEE","MANAGER","HR","PAYROLL","FIN_ANALYST","FIN_MANAGER","CONTROLLER","DIRECTOR","CFO","CEO",
    ] as const;
    const roleIds: Record<string, string> = {};
    for (const rn of roleNames) {
      const r = await callApi("/api/admin/catalog/roles", { name: `V_${rn}_${stamp}` });
      if (!r.ok || !isObject(r.body)) return;
      roleIds[rn] = r.body.id as string;
    }

    // Create requester and distributed approvers across locations/roles
    const managerHq = await callApi("/api/admin/approvers", { name: `V Manager HQ ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.MANAGER, locationId: hqId });
    const requester = await callApi("/api/admin/approvers", { name: `V Employee ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.EMPLOYEE, locationId: branch1Id, managerId: isObject(managerHq.body) ? (managerHq.body as Record<string, unknown>).id as string : undefined });
    const hr = await callApi("/api/admin/approvers", { name: `V HR ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.HR, locationId: hqId });
    const payroll = await callApi("/api/admin/approvers", { name: `V Payroll ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.PAYROLL, locationId: hqId });
    const finAnalyst = await callApi("/api/admin/approvers", { name: `V FinAnalyst ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.FIN_ANALYST, locationId: branch2Id });
    const finManager = await callApi("/api/admin/approvers", { name: `V FinMgr ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.FIN_MANAGER, locationId: branch2Id });
    const controller = await callApi("/api/admin/approvers", { name: `V Controller ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.CONTROLLER, locationId: hqId });
    const director = await callApi("/api/admin/approvers", { name: `V Director ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.DIRECTOR, locationId: hqId });
    const cfo = await callApi("/api/admin/approvers", { name: `V CFO ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.CFO, locationId: hqId });
    const ceo = await callApi("/api/admin/approvers", { name: `V CEO ${stamp}`, company: "VersaCo", employeeType: "HRH", roleId: roleIds.CEO, locationId: hqId });
    if (![managerHq, requester, hr, payroll, finAnalyst, finManager, controller, director, cfo, ceo].every((r) => r.ok && isObject(r.body))) return;

    // 10-step leave (mix ROLE/MANAGER/COMBINED, vary SAME/ALL)
    const leaveSteps = [
      { stepOrder: 1, requiredPermissionId: crypto.randomUUID(), strategy: "MANAGER", requiredRoles: [], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 2, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.HR], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 3, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.MANAGER], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 4, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.PAYROLL], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 5, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.FIN_ANALYST], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 6, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.FIN_MANAGER], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 7, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.CONTROLLER], locationScope: "SAME", allowDecline: true, allowAdjust: false },
      { stepOrder: 8, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.DIRECTOR], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 9, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.CFO], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 10, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.CEO], locationScope: "ALL", allowDecline: true, allowAdjust: false },
    ];
    const leaveTpl = await callApi("/api/admin/templates/create", { resourceType: `versatile_leave_hrh_${stamp}`, locationId: hqId, activate: true, steps: leaveSteps });
    if (!leaveTpl.ok || !isObject(leaveTpl.body)) return;

    // 10-step timesheet with step 1 output schema and mixed scopes
    const timesheetSteps = [
      { stepOrder: 1, requiredPermissionId: crypto.randomUUID(), strategy: "MANAGER", requiredRoles: [], locationScope: "ALL", allowDecline: true, allowAdjust: false, outputSchema: { fields: { payable_amount: { type: "number", required: true } } } },
      { stepOrder: 2, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.HR], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 3, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.PAYROLL], locationScope: "SAME", allowDecline: true, allowAdjust: true },
      { stepOrder: 4, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.FIN_ANALYST], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 5, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.FIN_MANAGER], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 6, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.CONTROLLER], locationScope: "SAME", allowDecline: true, allowAdjust: false },
      { stepOrder: 7, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.DIRECTOR], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 8, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.CFO], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 9, requiredPermissionId: crypto.randomUUID(), strategy: "ROLE", requiredRoles: [roleIds.CEO], locationScope: "ALL", allowDecline: true, allowAdjust: false },
      { stepOrder: 10, requiredPermissionId: crypto.randomUUID(), strategy: "COMBINED", requiredRoles: [roleIds.MANAGER], locationScope: "ALL", allowDecline: true, allowAdjust: false },
    ];
    const timesheetTpl = await callApi("/api/admin/templates/create", { resourceType: `versatile_timesheet_hrh_${stamp}`, locationId: hqId, activate: true, steps: timesheetSteps });
    if (!timesheetTpl.ok || !isObject(timesheetTpl.body)) return;

    const requesterId = (requester.body as Record<string, unknown>).id as string;
    setTenStepSetup({
      hqId, branch1Id, branch2Id, roles: roleIds,
      leaveTemplateId: leaveTpl.body.templateId as string,
      timesheetTemplateId: timesheetTpl.body.templateId as string,
      requesterId,
    });
    appendLog({ id: crypto.randomUUID(), endpoint: "ui/setup-10step", status: 200, durationMs: 0, ok: true, body: { hqId, branch1Id, branch2Id } });
  };

  const runTenStep = async (templateId: string, requesterIdForFlow: string, flow: "leave" | "timesheet") => {
    const submitted = await callApi("/api/workflow/submit", { templateId, resourceId: crypto.randomUUID(), actorId: requesterIdForFlow });
    if (!submitted.ok || !isObject(submitted.body) || typeof submitted.body.workflowInstanceId !== "string") return;
    const workflowId = submitted.body.workflowInstanceId as string;
    // iterate up to 12 to ensure terminal
    for (let i = 0; i < 12; i += 1) {
      const resolved = await callApi("/api/workflow/resolve", { workflowInstanceId: workflowId, actorId: requesterIdForFlow, candidateActorIds: [], candidateRolesByActorId: {}, candidateLocationByActorId: {} });
      appendLog({ id: crypto.randomUUID(), endpoint: `10step/${flow}/resolve`, status: resolved.status, durationMs: resolved.durationMs, ok: resolved.ok, body: resolved.body });
      if (!resolved.ok || !isObject(resolved.body) || !Array.isArray(resolved.body.eligibleActors) || resolved.body.eligibleActors.length === 0) break;
      const actorId = resolved.body.eligibleActors[0] as string;
      const approve = await callApi("/api/workflow/approve", {
        workflowInstanceId: workflowId,
        actorId,
        idempotencyKey: `10step-${flow}-${crypto.randomUUID()}`,
        comment: `${flow} step auto-approve ${i + 1}`,
        outputs: flow === "timesheet" && i === 0 ? { payable_amount: 1500 } : undefined,
      });
      appendLog({ id: crypto.randomUUID(), endpoint: `10step/${flow}/approve`, status: approve.status, durationMs: approve.durationMs, ok: approve.ok, body: approve.body });
      if (!approve.ok) break;
    }
    const tracked = await fetch(`/api/workflow/instance/${workflowId}`).then((r) => r.json());
    appendLog({ id: crypto.randomUUID(), endpoint: `10step/${flow}/tracker`, status: 200, durationMs: 0, ok: true, body: tracked });
    if (isObject(tracked) && Array.isArray(tracked.stepInstances)) {
      const lines = (tracked.stepInstances as Array<Record<string, unknown>>)
        .filter((s) => typeof s.actedById === "string" && typeof s.actedAt === "string")
        .map((s) => ({ flow, workflowId, actorId: s.actedById as string, actedAt: s.actedAt as string, stepId: String(s.stepId ?? "") }));
      setApprovalTimeline((prev) => [...lines, ...prev]);
    }
  };

  const bootstrapScenario = async () => {
    const res = await callApi("/api/admin/scenarios/bootstrap", {
      companyName: scenarioCompanyName || `Sample Co ${Date.now()}`,
    });
    appendLog({
      id: crypto.randomUUID(),
      endpoint: "/api/admin/scenarios/bootstrap",
      status: res.status,
      durationMs: res.durationMs,
      ok: res.ok,
      body: res.body,
    });
    if (res.ok && isObject(res.body)) {
      setScenarioBootstrap(res.body as ScenarioBootstrapResponse);
    }
  };

  const loadScenarioFlow = (
    templateId: string,
    approverActorId: string,
    locationId: string,
  ) => {
    setTemplateIdInput(templateId);
    setApproverId(approverActorId);
    setResourceId(crypto.randomUUID());
    setWorkflowInstanceId("");
    setTemplateCreate((t) => ({ ...t, locationId }));
  };

  const metricRows: MetricBucket[] = useMemo(() => {
    const groups: Record<string, { values: number[]; success: number; errors: number }> = {};
    for (const entry of logs) {
      if (!groups[entry.endpoint]) {
        groups[entry.endpoint] = { values: [], success: 0, errors: 0 };
      }
      groups[entry.endpoint]!.values.push(entry.durationMs);
      if (entry.ok) groups[entry.endpoint]!.success += 1;
      else groups[entry.endpoint]!.errors += 1;
    }
    return Object.entries(groups).map(([endpoint, group]) => {
      const total = group.values.length;
      const avg = total === 0 ? 0 : group.values.reduce((acc, value) => acc + value, 0) / total;
      return {
        endpoint,
        count: total,
        success: group.success,
        errors: group.errors,
        avgMs: Number(avg.toFixed(2)),
        p95Ms: Number(percentile(group.values, 95).toFixed(2)),
      };
    });
  }, [logs]);

  return (
    <main style={{ maxWidth: 1200, margin: "0 auto", padding: "24px", fontFamily: "sans-serif" }}>
      <h1>HRIS Approval Flow Simulator</h1>
      <p style={{ color: "#444", marginTop: 4 }}>
        Use this page to simulate multi-company approval flows and collect live endpoint latency/error metrics.
      </p>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Scenario Bootstrap</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "end" }}>
          <label>
            Company Name
            <input
              value={scenarioCompanyName}
              onChange={(e) => setScenarioCompanyName(e.target.value)}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <button onClick={bootstrapScenario}>Bootstrap Company Scenarios</button>
        </div>
        {scenarioBootstrap ? (
          <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              onClick={() =>
                loadScenarioFlow(
                  scenarioBootstrap.templates.leaveHrh.id,
                  scenarioBootstrap.approvers.leaveHrh[0]?.id ?? "",
                  scenarioBootstrap.location.id,
                )
              }
            >
              Load Leave HRH (5-step)
            </button>
            <button
              onClick={() =>
                loadScenarioFlow(
                  scenarioBootstrap.templates.leaveTemp.id,
                  scenarioBootstrap.approvers.leaveTemp[0]?.id ?? "",
                  scenarioBootstrap.location.id,
                )
              }
            >
              Load Leave TEMP (6-step)
            </button>
            <button
              onClick={() =>
                loadScenarioFlow(
                  scenarioBootstrap.templates.timesheetHrh.id,
                  scenarioBootstrap.approvers.timesheetHrh[0]?.id ?? "",
                  scenarioBootstrap.location.id,
                )
              }
            >
              Load Timesheet HRH (4-step)
            </button>
            <button
              onClick={() =>
                loadScenarioFlow(
                  scenarioBootstrap.templates.timesheetTemp.id,
                  scenarioBootstrap.approvers.timesheetTemp[0]?.id ?? "",
                  scenarioBootstrap.location.id,
                )
              }
            >
              Load Timesheet TEMP (5-step)
            </button>
          </div>
        ) : null}
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Admin Catalog</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <label>
            Name (resource/role/location)
            <input value={catalogName} onChange={(e) => setCatalogName(e.target.value)} style={{ display: "block", width: "100%", marginTop: 4 }} />
          </label>
          <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
            <button onClick={createResourceType}>Create Resource Type</button>
            <button onClick={createRole}>Create Role</button>
            <button onClick={createLocation}>Create Location</button>
          </div>
          <div>
            <div style={{ fontSize: 12, color: "#555" }}>Last created IDs:</div>
            <div style={{ fontSize: 12 }}>resourceTypeId: {catalogCreated.resourceTypeId ?? "-"}</div>
            <div style={{ fontSize: 12 }}>roleId: {catalogCreated.roleId ?? "-"}</div>
            <div style={{ fontSize: 12 }}>locationId: {catalogCreated.locationId ?? "-"}</div>
          </div>
        </div>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Template Builder</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label>
            Resource Type (name)
            <input
              value={templateCreate.resourceTypeName}
              onChange={(e) => setTemplateCreate((t) => ({ ...t, resourceTypeName: e.target.value }))}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Location ID
            <input
              value={templateCreate.locationId}
              onChange={(e) => setTemplateCreate((t) => ({ ...t, locationId: e.target.value }))}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Step Order
            <input
              type="number"
              value={stepDraft.stepOrder}
              onChange={(e) => setStepDraft((s) => ({ ...s, stepOrder: Number(e.target.value) }))}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Required Permission ID
            <input
              value={stepDraft.requiredPermissionId}
              onChange={(e) =>
                setStepDraft((s) => ({ ...s, requiredPermissionId: e.target.value }))
              }
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Strategy
            <select
              value={stepDraft.strategy}
              onChange={(e) =>
                setStepDraft((s) => ({
                  ...s,
                  strategy: e.target.value as TemplateStepInput["strategy"],
                }))
              }
              style={{ display: "block", width: "100%", marginTop: 4 }}
            >
              <option value="ROLE">ROLE</option>
              <option value="MANAGER">MANAGER</option>
              <option value="PERMISSION">PERMISSION</option>
              <option value="COMBINED">COMBINED</option>
            </select>
          </label>
          <label>
            Location Scope
            <select
              value={stepDraft.locationScope}
              onChange={(e) =>
                setStepDraft((s) => ({
                  ...s,
                  locationScope: e.target.value as TemplateStepInput["locationScope"],
                }))
              }
              style={{ display: "block", width: "100%", marginTop: 4 }}
            >
              <option value="ALL">ALL</option>
              <option value="SAME">SAME</option>
            </select>
          </label>
          <label>
            Required Role IDs (comma separated)
            <input
              value={stepDraft.requiredRolesCsv}
              onChange={(e) => setStepDraft((s) => ({ ...s, requiredRolesCsv: e.target.value }))}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Output Schema JSON (optional)
            <textarea
              value={stepDraft.outputSchemaJson}
              onChange={(e) => setStepDraft((s) => ({ ...s, outputSchemaJson: e.target.value }))}
              rows={4}
              style={{ display: "block", width: "100%", marginTop: 4, fontFamily: "monospace" }}
            />
          </label>
          <label style={{ gridColumn: "1 / span 2" }}>
            Routing Rules JSON (optional)
            <textarea
              value={stepDraft.routingRulesJson}
              onChange={(e) => setStepDraft((s) => ({ ...s, routingRulesJson: e.target.value }))}
              rows={4}
              style={{ display: "block", width: "100%", marginTop: 4, fontFamily: "monospace" }}
            />
          </label>
          <div style={{ gridColumn: "1 / span 2", display: "flex", gap: 8 }}>
            <label>
              <input
                type="checkbox"
                checked={stepDraft.allowDecline}
                onChange={(e) =>
                  setStepDraft((s) => ({ ...s, allowDecline: e.target.checked }))
                }
              />{" "}
              Allow Decline
            </label>
            <label>
              <input
                type="checkbox"
                checked={stepDraft.allowAdjust}
                onChange={(e) =>
                  setStepDraft((s) => ({ ...s, allowAdjust: e.target.checked }))
                }
              />{" "}
              Allow Adjust
            </label>
            <button onClick={addTemplateStep}>Add Step</button>
          </div>
          <div style={{ gridColumn: "1 / span 2", border: "1px solid #eee", padding: 8 }}>
            <div style={{ fontWeight: 600 }}>Template Steps ({templateSteps.length})</div>
            {templateSteps.map((step, index) => (
              <div
                key={`${step.stepOrder}-${index}`}
                style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}
              >
                <span>
                  Step {step.stepOrder}: {step.strategy} | roles:{" "}
                  {step.requiredRolesCsv || "-"} | permission: {step.requiredPermissionId}
                </span>
                <button onClick={() => removeTemplateStep(index)}>Remove</button>
              </div>
            ))}
          </div>
          <div style={{ gridColumn: "1 / span 2" }}>
            <button onClick={createTemplate} disabled={templateSteps.length === 0}>
              Create + Activate Template
            </button>
          </div>
        </div>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Scenario Setup</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label>
            Company
            <select
              value={companyId}
              onChange={(event) => onCompanyChange(event.target.value)}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            >
              {COMPANIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Template ID (must exist in DB and be ACTIVE)
            <input
              value={templateIdInput}
              onChange={(event) => setTemplateIdInput(event.target.value)}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Resource Scenario
            <select
              value={resourceId}
              onChange={(event) => setResourceId(event.target.value)}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            >
              {resourceOptions.map((resource) => (
                <option key={resource.id} value={resource.id}>
                  {resource.name} [{resource.type}]
                </option>
              ))}
            </select>
          </label>
          <label>
            Resource ID (selected)
            <input
              value={resourceId}
              readOnly
              style={{ display: "block", width: "100%", marginTop: 4, background: "#f7f7f7" }}
            />
          </label>
          <label>
            Workflow Instance ID
            <input
              value={workflowInstanceId}
              onChange={(event) => setWorkflowInstanceId(event.target.value)}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label>
            Payable Amount (for routing)
            <input
              value={payableAmount}
              onChange={(event) => setPayableAmount(event.target.value)}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 24 }}>
            <input
              type="checkbox"
              checked={sendApproveOutputs}
              onChange={(event) => setSendApproveOutputs(event.target.checked)}
            />
            Send outputs on approve (enable for output-schema steps only)
          </label>
          <label>
            Approver Actor ID (for auth/approval)
            <input value={approverId} onChange={(e) => setApproverId(e.target.value)} style={{ display: "block", width: "100%", marginTop: 4 }} />
          </label>
          <label>
            Decline Mode
            <select
              value={declineMode}
              onChange={(e) => setDeclineMode(e.target.value as "TERMINAL" | "RETURN_PREVIOUS" | "RETURN_CREATOR")}
              style={{ display: "block", width: "100%", marginTop: 4 }}
            >
              <option value="TERMINAL">TERMINAL</option>
              <option value="RETURN_PREVIOUS">RETURN_PREVIOUS</option>
              <option value="RETURN_CREATOR">RETURN_CREATOR</option>
            </select>
          </label>
        </div>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Flow Actions</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button onClick={onSubmitFlow}>Submit Workflow</button>
          <button onClick={onResolve} disabled={!workflowInstanceId}>
            Resolve Approvers
          </button>
          <button onClick={onApprove} disabled={!workflowInstanceId}>
            Approve Step
          </button>
          <button onClick={onDecline} disabled={!workflowInstanceId}>
            Decline Step
          </button>
          <button onClick={onAuthorize}>Authorize (single)</button>
          <button onClick={onBatchAuthorize}>Authorize (batch)</button>
          <button onClick={runQuickPerf} disabled={!workflowInstanceId || runningPerf}>
            {runningPerf ? "Running perf..." : "Run Quick Perf Loop"}
          </button>
          <button onClick={runFiveStepProof} disabled={!templateIdInput}>
            Run 5-Step Proof (DB Resolve)
          </button>
          <button onClick={runManagerScopeProof}>
            Run Manager + Scope Proof
          </button>
          <button onClick={runDeclineReworkProof}>
            Run Decline + Rework Proof
          </button>
          <button onClick={setupTenStepVersatile}>
            Setup 10-Step Versatile Templates
          </button>
          <button
            onClick={() => tenStepSetup && runTenStep(tenStepSetup.leaveTemplateId, tenStepSetup.requesterId, "leave")}
            disabled={!tenStepSetup}
          >
            Run 10-Step Leave
          </button>
          <button
            onClick={() => tenStepSetup && runTenStep(tenStepSetup.timesheetTemplateId, tenStepSetup.requesterId, "timesheet")}
            disabled={!tenStepSetup}
          >
            Run 10-Step Timesheet
          </button>
          <button onClick={refreshTracking} disabled={!workflowInstanceId}>
            Refresh Tracking
          </button>
        </div>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Workflow Tracking</h2>
        <p style={{ color: "#444", marginTop: 4 }}>Fetches `/api/workflow/instance/{'{workflowInstanceId}'}` to show state + audit trail.</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
          <button onClick={refreshTracking} disabled={!workflowInstanceId}>Refresh</button>
          <div style={{ maxHeight: 360, overflow: "auto", fontFamily: "monospace", fontSize: 12 }}>
            <pre>{JSON.stringify(trackedInstance, null, 2)}</pre>
          </div>
        </div>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Live Metrics</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thStyle}>Endpoint</th>
              <th style={thStyle}>Count</th>
              <th style={thStyle}>Success</th>
              <th style={thStyle}>Errors</th>
              <th style={thStyle}>Avg ms</th>
              <th style={thStyle}>P95 ms</th>
            </tr>
          </thead>
          <tbody>
            {metricRows.map((metric) => (
              <tr key={metric.endpoint}>
                <td style={tdStyle}>{metric.endpoint}</td>
                <td style={tdStyle}>{metric.count}</td>
                <td style={tdStyle}>{metric.success}</td>
                <td style={tdStyle}>{metric.errors}</td>
                <td style={tdStyle}>{metric.avgMs}</td>
                <td style={tdStyle}>{metric.p95Ms}</td>
              </tr>
            ))}
            {metricRows.length === 0 ? (
              <tr>
                <td style={tdStyle} colSpan={6}>
                  No requests yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Request Log (Latest 50)</h2>
        <div style={{ maxHeight: 360, overflow: "auto", fontFamily: "monospace", fontSize: 12 }}>
          {logs.map((entry) => (
            <pre key={entry.id} style={{ borderBottom: "1px solid #eee", paddingBottom: 8 }}>
              {JSON.stringify(
                {
                  endpoint: entry.endpoint,
                  status: entry.status,
                  durationMs: Number(entry.durationMs.toFixed(2)),
                  ok: entry.ok,
                  body: entry.body,
                },
                null,
                2,
              )}
            </pre>
          ))}
          {logs.length === 0 ? <p>No logs yet.</p> : null}
        </div>
      </section>

      <section style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginTop: 16 }}>
        <h2>Realtime Leave + Timesheet Forms</h2>
        <p style={{ color: "#555", marginTop: 4 }}>
          Template selection method for real-time engine usage: <code>resourceType + location + latest ACTIVE version</code> via <code>/api/workflow/template/select</code>.
        </p>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button onClick={setupRealtimeLeaveTimesheet}>Setup Locations + Templates + Users</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 12 }}>
            <h3 style={{ marginTop: 0 }}>Leave Submission Form (3-step)</h3>
            <label>
              Location ID
              <input
                value={leaveForm.locationId}
                onChange={(e) => setLeaveForm((v) => ({ ...v, locationId: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: 4 }}
              />
            </label>
            <label>
              Reason
              <input
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm((v) => ({ ...v, reason: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: 4 }}
              />
            </label>
            <button onClick={submitRealtimeLeave} style={{ marginTop: 8 }} disabled={!realtimeSetup}>
              Submit Leave + Auto Approve
            </button>
          </div>
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 12 }}>
            <h3 style={{ marginTop: 0 }}>Timesheet Submission Form (5-step)</h3>
            <label>
              Location ID
              <input
                value={timesheetForm.locationId}
                onChange={(e) => setTimesheetForm((v) => ({ ...v, locationId: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: 4 }}
              />
            </label>
            <label>
              Week Label
              <input
                value={timesheetForm.weekLabel}
                onChange={(e) => setTimesheetForm((v) => ({ ...v, weekLabel: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: 4 }}
              />
            </label>
            <button onClick={submitRealtimeTimesheet} style={{ marginTop: 8 }} disabled={!realtimeSetup}>
              Submit Timesheet + Auto Approve
            </button>
          </div>
        </div>
        <div style={{ marginTop: 12, maxHeight: 260, overflow: "auto", fontFamily: "monospace", fontSize: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Approval Timeline (Approver + Time)</div>
          {approvalTimeline.length === 0 ? (
            <div>No approvals yet.</div>
          ) : (
            approvalTimeline.map((line, index) => (
              <div key={`${line.workflowId}-${line.stepId}-${index}`}>
                [{line.flow}] workflow={line.workflowId} step={line.stepId} approver={line.actorId} actedAt={line.actedAt}
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const thStyle: React.CSSProperties = {
  textAlign: "left",
  borderBottom: "1px solid #ccc",
  padding: "6px 8px",
};

const tdStyle: React.CSSProperties = {
  borderBottom: "1px solid #eee",
  padding: "6px 8px",
};
