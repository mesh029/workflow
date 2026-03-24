import { NextResponse } from "next/server";
import { getRouteErrorInfo, toRouteErrorResponse } from "@/app/api/_shared/route-error";
import { workflowCommandService } from "@/modules/workflow/application/workflow-command-service";
import { resolveWorkflowBodySchema } from "@/modules/workflow/contracts/workflow-command.contract";
import { runWithRequestContext, getAndResetTiming } from "@/lib/context";
import { getOrCreateRequestId } from "@/lib/request-id";
import { log } from "@/lib/logger";
import { withSpan } from "@/lib/tracing";
import { bucketQueryCount, emitCounterMetric, emitLatencyMetric } from "@/lib/metrics";

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request.headers);
  return runWithRequestContext(requestId, async () => {
    return withSpan("workflow.route.resolve", { requestId }, async () => {
      try {
        const body = resolveWorkflowBodySchema.parse(await request.json());
        const result = await workflowCommandService.resolve(body);
        const { elapsedMs, dbQueryCount } = getAndResetTiming();
        emitLatencyMetric("workflow.resolve.latency_ms", elapsedMs, {
          strategy: String(result.metadata?.strategy ?? "unknown"),
        });
        emitCounterMetric("workflow.resolve.query_count_distribution", 1, {
          bucket: bucketQueryCount(dbQueryCount),
        });
        log("info", "workflow.resolve.completed", { requestId, elapsedMs, dbQueryCount });
        return NextResponse.json(result, { status: 200 });
      } catch (error) {
        const { elapsedMs, dbQueryCount } = getAndResetTiming();
        const errorInfo = getRouteErrorInfo(error);
        emitCounterMetric("workflow.resolve.failures", 1, {
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        log("error", "workflow.resolve.failed", {
          requestId,
          elapsedMs,
          dbQueryCount,
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        return toRouteErrorResponse(error);
      }
    });
  });
}
