import { NextResponse } from "next/server";
import { getRouteErrorInfo, toRouteErrorResponse } from "@/app/api/_shared/route-error";
import { workflowCommandService } from "@/modules/workflow/application/workflow-command-service";
import { declineWorkflowBodySchema } from "@/modules/workflow/contracts/workflow-command.contract";
import { runWithRequestContext, getAndResetTiming } from "@/lib/context";
import { getOrCreateRequestId } from "@/lib/request-id";
import { log } from "@/lib/logger";
import { withSpan } from "@/lib/tracing";
import { bucketQueryCount, emitCounterMetric, emitLatencyMetric } from "@/lib/metrics";

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request.headers);
  return runWithRequestContext(requestId, async () => {
    return withSpan("workflow.route.decline", { requestId }, async () => {
      try {
        const body = declineWorkflowBodySchema.parse(await request.json());
        const result = await workflowCommandService.decline(body);
        const { elapsedMs, dbQueryCount } = getAndResetTiming();
        emitLatencyMetric("workflow.decline.latency_ms", elapsedMs);
        emitCounterMetric("workflow.decline.query_count_distribution", 1, {
          bucket: bucketQueryCount(dbQueryCount),
        });
        log("info", "workflow.decline.completed", { requestId, elapsedMs, dbQueryCount });
        return NextResponse.json(result, { status: 200 });
      } catch (error) {
        const { elapsedMs, dbQueryCount } = getAndResetTiming();
        const errorInfo = getRouteErrorInfo(error);
        emitCounterMetric("workflow.decline.failures", 1, {
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        log("error", "workflow.decline.failed", {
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
