import { createHash } from "crypto";
import { redis } from "@/lib/redis";
import { DecisionCache } from "@/lib/decision-cache";
import type { IsAuthorizedInput, IsAuthorizedOutput } from "@/modules/shared-contracts/workflow-auth.contract";

const CACHE_TTL_SECONDS = 30;
const memoryCache = new DecisionCache<IsAuthorizedOutput>(CACHE_TTL_SECONDS * 1000);
const memoryIndexes = {
  actor: new Map<string, Set<string>>(),
  permission: new Map<string, Set<string>>(),
  location: new Map<string, Set<string>>(),
};

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => stableJson(v)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function contextHash(input: IsAuthorizedInput): string {
  return createHash("sha256").update(stableJson(input.workflowContext ?? {})).digest("hex");
}

function buildDecisionKey(input: IsAuthorizedInput): string {
  return [
    "authz:v1",
    `actor:${input.actorId}`,
    `perm:${input.requiredPermissionId}`,
    `loc:${input.locationId}`,
    `action:${input.action}`,
    `ctx:${contextHash(input)}`,
  ].join(":");
}

function actorIndexKey(actorId: string) {
  return `authz:idx:actor:${actorId}`;
}
function permissionIndexKey(permissionId: string) {
  return `authz:idx:perm:${permissionId}`;
}
function locationIndexKey(locationId: string) {
  return `authz:idx:loc:${locationId}`;
}

function shouldUseRedis() {
  return process.env.NODE_ENV !== "test" && process.env.AUTH_CACHE_BACKEND !== "memory";
}

function addToMemoryIndex(map: Map<string, Set<string>>, key: string, cacheKey: string) {
  const set = map.get(key) ?? new Set<string>();
  set.add(cacheKey);
  map.set(key, set);
}

async function setRedisIndexes(input: IsAuthorizedInput, key: string) {
  await Promise.all([
    redis.sadd(actorIndexKey(input.actorId), key),
    redis.expire(actorIndexKey(input.actorId), CACHE_TTL_SECONDS),
    redis.sadd(permissionIndexKey(input.requiredPermissionId), key),
    redis.expire(permissionIndexKey(input.requiredPermissionId), CACHE_TTL_SECONDS),
    redis.sadd(locationIndexKey(input.locationId), key),
    redis.expire(locationIndexKey(input.locationId), CACHE_TTL_SECONDS),
  ]);
}

export async function getAuthDecisionFromCache(
  input: IsAuthorizedInput,
): Promise<IsAuthorizedOutput | undefined> {
  const key = buildDecisionKey(input);
  if (!shouldUseRedis()) return memoryCache.get(key);

  try {
    const payload = await redis.get(key);
    if (!payload) return undefined;
    return JSON.parse(payload) as IsAuthorizedOutput;
  } catch {
    return memoryCache.get(key);
  }
}

export async function setAuthDecisionInCache(
  input: IsAuthorizedInput,
  decision: IsAuthorizedOutput,
): Promise<void> {
  const key = buildDecisionKey(input);
  memoryCache.set(key, decision);
  addToMemoryIndex(memoryIndexes.actor, input.actorId, key);
  addToMemoryIndex(memoryIndexes.permission, input.requiredPermissionId, key);
  addToMemoryIndex(memoryIndexes.location, input.locationId, key);

  if (!shouldUseRedis()) return;
  try {
    await redis.set(key, JSON.stringify(decision), "EX", CACHE_TTL_SECONDS);
    await setRedisIndexes(input, key);
  } catch {
    // Fail-open for cache writes: authorization path must continue.
  }
}

async function invalidateRedisKeys(indexKey: string) {
  const keys = await redis.smembers(indexKey);
  if (keys.length > 0) {
    await redis.del(...keys);
  }
  await redis.del(indexKey);
}

function invalidateMemoryByIndex(map: Map<string, Set<string>>, lookupKey: string) {
  const keys = map.get(lookupKey);
  if (!keys) return;
  for (const key of keys) {
    memoryCache.delete(key);
  }
  map.delete(lookupKey);
}

export async function invalidateAuthDecisionCache(input: {
  actorId?: string;
  permissionId?: string;
  locationId?: string;
}) {
  if (input.actorId) invalidateMemoryByIndex(memoryIndexes.actor, input.actorId);
  if (input.permissionId) invalidateMemoryByIndex(memoryIndexes.permission, input.permissionId);
  if (input.locationId) invalidateMemoryByIndex(memoryIndexes.location, input.locationId);

  if (!shouldUseRedis()) return;
  try {
    const ops: Promise<unknown>[] = [];
    if (input.actorId) ops.push(invalidateRedisKeys(actorIndexKey(input.actorId)));
    if (input.permissionId) ops.push(invalidateRedisKeys(permissionIndexKey(input.permissionId)));
    if (input.locationId) ops.push(invalidateRedisKeys(locationIndexKey(input.locationId)));
    await Promise.all(ops);
  } catch {
    // Invalidation is best-effort; callers should still enforce fresh checks by policy.
  }
}

