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
    return withSpan("auth.route.authorize", { requestId }, async () => {
      try {
        const body = await request.json();
        const result = await authCommandService.authorize(body);
        const { elapsedMs } = getAndResetTiming();
        emitLatencyMetric("auth.authorize.latency_ms", elapsedMs);
        if (result.reasonCode === "AUTH_ENGINE_NOT_IMPLEMENTED") {
          emitCounterMetric("alerts.auth.integration.failures", 1, {
            source: "authorize",
            reasonCode: result.reasonCode,
          });
        }
        log("info", "auth.authorize.completed", {
          requestId,
          elapsedMs,
          authorized: result.authorized,
          reasonCode: result.reasonCode,
        });
        return NextResponse.json(result, { status: 200 });
      } catch (error) {
        const { elapsedMs } = getAndResetTiming();
        const errorInfo = getRouteErrorInfo(error);
        emitCounterMetric("auth.authorize.failures", 1, {
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        emitCounterMetric("alerts.auth.integration.failures", 1, {
          source: "authorize",
          reasonCode: errorInfo.reasonCode,
        });
        log("error", "auth.authorize.failed", {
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
