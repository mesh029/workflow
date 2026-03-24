import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const updateSchema = z.object({
  roleId: z.uuid().optional(),
  locationId: z.uuid().optional(),
  managerId: z.union([z.uuid(), z.null()]).optional(),
  active: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  try {
    const body = updateSchema.parse(await request.json());
    const updated = await prisma.approverActor.update({
      where: { id },
      data: {
        roleId: body.roleId,
        locationId: body.locationId,
        managerId: body.managerId ?? undefined,
        active: body.active,
      },
    });
    return NextResponse.json(updated, { status: 200 });
  } catch {
    return NextResponse.json({ error: "INVALID_APPROVER_UPDATE" }, { status: 400 });
  }
}

