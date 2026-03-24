import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const createSchema = z.object({
  name: z.string().min(2).max(128),
  company: z.string().min(2).max(128),
  employeeType: z.string().min(2).max(32),
  roleId: z.uuid(),
  locationId: z.uuid(),
  managerId: z.uuid().optional(),
  active: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = createSchema.parse(await request.json());
    const created = await prisma.approverActor.create({
      data: {
        name: body.name,
        company: body.company,
        employeeType: body.employeeType,
        roleId: body.roleId,
        locationId: body.locationId,
        managerId: body.managerId,
        active: body.active ?? true,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch {
    return NextResponse.json({ error: "INVALID_APPROVER_BODY" }, { status: 400 });
  }
}

export async function GET() {
  const approvers = await prisma.approverActor.findMany({
    orderBy: [{ company: "asc" }, { employeeType: "asc" }, { createdAt: "asc" }],
  });
  return NextResponse.json(approvers, { status: 200 });
}

