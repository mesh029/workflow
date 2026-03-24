import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { getOrCreateRequestId } from "@/lib/request-id";

async function checkDatabase() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true as const };
  } catch (error) {
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : "Unknown database error",
    };
  }
}

async function checkRedis() {
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }

    const pong = await redis.ping();
    return { ok: pong === "PONG" };
  } catch (error) {
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : "Unknown Redis error",
    };
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const deepCheck = url.searchParams.get("deep") === "1";
  const requestId = getOrCreateRequestId(request.headers);
  const timestamp = new Date().toISOString();

  if (!deepCheck) {
    return NextResponse.json(
      {
        status: "ok",
        service: "hris-core",
        requestId,
        timestamp,
      },
      { status: 200 },
    );
  }

  const [database, cache] = await Promise.all([checkDatabase(), checkRedis()]);
  const healthy = database.ok && cache.ok;

  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      service: "hris-core",
      requestId,
      timestamp,
      checks: {
        database,
        redis: cache,
      },
    },
    { status: healthy ? 200 : 503 },
  );
}
