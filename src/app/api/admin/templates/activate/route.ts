import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withSpan } from "@/lib/tracing";
import { runWithRequestContext, getAndResetTiming } from "@/lib/context";
import { getOrCreateRequestId } from "@/lib/request-id";
import { log } from "@/lib/logger";

const activateBody = z.object({
  templateId: z.string().uuid(),
});

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request.headers);
  return runWithRequestContext(requestId, async () => {
    return withSpan("admin.templates.activate", { requestId }, async () => {
      try {
        const body = activateBody.parse(await request.json());

        const updated = await prisma.workflowTemplate.update({
          where: { id: body.templateId },
          data: { status: "ACTIVE" },
          select: { id: true, status: true },
        });

        const { elapsedMs } = getAndResetTiming();
        log("info", "admin.templates.activate.completed", {
          requestId,
          elapsedMs,
          templateId: updated.id,
          status: updated.status,
        });
        return NextResponse.json(updated, { status: 200 });
      } catch (error) {
        const { elapsedMs } = getAndResetTiming();
        log("error", "admin.templates.activate.failed", {
          requestId,
          elapsedMs,
          error: String((error as Error)?.message ?? error),
        });
        return NextResponse.json({ error: "ACTIVATE_TEMPLATE_FAILED" }, { status: 400 });
      }
    });
  });
}

