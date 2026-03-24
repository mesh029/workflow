import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const createRoleSchema = z.object({
  name: z.string().min(1).max(128),
});

export async function GET() {
  const items = await prisma.approvalRole.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, createdAt: true },
  });
  return NextResponse.json({ items }, { status: 200 });
}

export async function POST(request: Request) {
  try {
    const body = createRoleSchema.parse(await request.json());
    const created = await prisma.approvalRole.create({
      data: { name: body.name },
      select: { id: true, name: true, createdAt: true },
    });
    return NextResponse.json(created, { status: 201 });
  } catch {
    return NextResponse.json({ error: "CREATE_ROLE_FAILED" }, { status: 400 });
  }
}

