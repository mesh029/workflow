import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({
  requestType: z.enum(["leave", "timesheet"]),
  employeeType: z.enum(["HRH", "TEMP"]).default("HRH"),
  locationId: z.uuid(),
});

// Real-time template routing strategy:
// 1) Build canonical resource type key from request shape.
// 2) Pick latest ACTIVE template for that key at location.
export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await request.json());
    const resourceType = `realtime_${body.requestType}_${body.employeeType.toLowerCase()}`;

    const template = await prisma.workflowTemplate.findFirst({
      where: {
        resourceType,
        locationId: body.locationId,
        status: "ACTIVE",
      },
      orderBy: { version: "desc" },
      select: {
        id: true,
        resourceType: true,
        locationId: true,
        version: true,
        status: true,
      },
    });

    if (!template) {
      return NextResponse.json(
        { error: "TEMPLATE_NOT_FOUND", resourceType, locationId: body.locationId },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        templateId: template.id,
        resourceType: template.resourceType,
        locationId: template.locationId,
        version: template.version,
        strategy: "resourceType+location+latestActive",
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json({ error: "INVALID_TEMPLATE_SELECTION_INPUT" }, { status: 400 });
  }
}

