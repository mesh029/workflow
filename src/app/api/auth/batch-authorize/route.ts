import { NextResponse } from "next/server";
import { getRouteErrorInfo, toRouteErrorResponse } from "@/app/api/_shared/route-error";
import { authCommandService } from "@/modules/auth/application/auth-command-service";
import { runWithRequestContext, getAndResetTiming } from "@/lib/context";
import { getOrCreateRequestId } from "@/lib/request-id";
import { log } from "@/lib/logger";
import { withSpan } from "@/lib/tracing";
import { emitCounterMetric, emitLatencyMetric } from "@/lib/metrics";

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request.headers);
  return runWithRequestContext(requestId, async () => {
    return withSpan("auth.route.batch_authorize", { requestId }, async () => {
      try {
        const body = await request.json();
        const result = await authCommandService.batchAuthorize(body);
        const { elapsedMs } = getAndResetTiming();
        emitLatencyMetric("auth.batch_authorize.latency_ms", elapsedMs, {
          batchSize: result.length,
        });
        const notImplementedCount = result.filter(
          (decision) => decision.reasonCode === "AUTH_ENGINE_NOT_IMPLEMENTED",
        ).length;
        if (notImplementedCount > 0) {
          emitCounterMetric("alerts.auth.integration.failures", notImplementedCount, {
            source: "batch-authorize",
            reasonCode: "AUTH_ENGINE_NOT_IMPLEMENTED",
          });
        }
        log("info", "auth.batch-authorize.completed", {
          requestId,
          elapsedMs,
          batchSize: result.length,
          authorizedCount: result.filter((decision) => decision.authorized).length,
        });
        return NextResponse.json({ decisions: result }, { status: 200 });
      } catch (error) {
        const { elapsedMs } = getAndResetTiming();
        const errorInfo = getRouteErrorInfo(error);
        emitCounterMetric("auth.batch_authorize.failures", 1, {
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        emitCounterMetric("alerts.auth.integration.failures", 1, {
          source: "batch-authorize",
          reasonCode: errorInfo.reasonCode,
        });
        log("error", "auth.batch-authorize.failed", {
          requestId,
          elapsedMs,
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        return toRouteErrorResponse(error);
      }
    });
  });
}
