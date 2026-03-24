import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const createResourceTypeSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().max(500).optional(),
});

export async function GET() {
  const items = await prisma.resourceType.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, description: true, createdAt: true },
  });
  return NextResponse.json({ items }, { status: 200 });
}

export async function POST(request: Request) {
  try {
    const body = createResourceTypeSchema.parse(await request.json());
    const created = await prisma.resourceType.create({
      data: {
        name: body.name,
        description: body.description,
      },
      select: { id: true, name: true, description: true, createdAt: true },
    });
    return NextResponse.json(created, { status: 201 });
  } catch {
    return NextResponse.json({ error: "CREATE_RESOURCE_TYPE_FAILED" }, { status: 400 });
  }
}

