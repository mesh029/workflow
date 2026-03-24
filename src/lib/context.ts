import { AsyncLocalStorage } from "node:async_hooks";

type RequestContext = {
  requestId: string;
  dbQueryCount: number;
  startedAtMs: number;
};

const als = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(requestId: string, fn: () => Promise<T>) {
  const ctx: RequestContext = {
    requestId,
    dbQueryCount: 0,
    startedAtMs: Date.now(),
  };
  return als.run(ctx, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return als.getStore();
}

export function incrementDbQueryCount() {
  const ctx = als.getStore();
  if (ctx) ctx.dbQueryCount += 1;
}

export function getAndResetTiming(): { elapsedMs: number; dbQueryCount: number; requestId: string | undefined } {
  const ctx = als.getStore();
  if (!ctx) return { elapsedMs: 0, dbQueryCount: 0, requestId: undefined };
  const elapsedMs = Date.now() - ctx.startedAtMs;
  return { elapsedMs, dbQueryCount: ctx.dbQueryCount, requestId: ctx.requestId };
}
