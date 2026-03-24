import { PrismaClient } from "@prisma/client";
import { incrementDbQueryCount } from "@/lib/context";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ([
            "error",
            "warn",
            { emit: "event", level: "query" },
          ] as const)
        : (["error"] as const),
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

// Lightweight query counting via Prisma query events
if (process.env.NODE_ENV === "development") {
  // Only attach in dev to avoid prod overhead; adjust as needed
  // Count every query event
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (prisma as any).$on("query", () => {
    incrementDbQueryCount();
  });
}
