import { NextResponse } from "next/server";
import { getRouteErrorInfo, toRouteErrorResponse } from "@/app/api/_shared/route-error";
import { workflowCommandService } from "@/modules/workflow/application/workflow-command-service";
import { submitWorkflowBodySchema } from "@/modules/workflow/contracts/workflow-command.contract";
import { runWithRequestContext } from "@/lib/context";
import { getOrCreateRequestId } from "@/lib/request-id";
import { log } from "@/lib/logger";
import { getAndResetTiming } from "@/lib/context";
import { withSpan } from "@/lib/tracing";
import { bucketQueryCount, emitCounterMetric, emitLatencyMetric } from "@/lib/metrics";

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request.headers);
  return runWithRequestContext(requestId, async () => {
    return withSpan("workflow.route.submit", { requestId }, async () => {
      try {
        const body = submitWorkflowBodySchema.parse(await request.json());
        const result = await workflowCommandService.submit(body);
        const { elapsedMs, dbQueryCount } = getAndResetTiming();
        emitLatencyMetric("workflow.submit.latency_ms", elapsedMs);
        emitCounterMetric("workflow.submit.query_count_distribution", 1, {
          bucket: bucketQueryCount(dbQueryCount),
        });
        log("info", "workflow.submit.completed", { requestId, elapsedMs, dbQueryCount });
        return NextResponse.json(result, { status: 201 });
      } catch (error) {
        const { elapsedMs, dbQueryCount } = getAndResetTiming();
        const errorInfo = getRouteErrorInfo(error);
        emitCounterMetric("workflow.submit.failures", 1, {
          reasonCode: errorInfo.reasonCode,
          statusCode: errorInfo.statusCode,
        });
        log("error", "workflow.submit.failed", {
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
