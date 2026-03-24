import { NextResponse } from "next/server";
import { log } from "@/lib/logger";
import { getOrCreateRequestId } from "@/lib/request-id";

type CommandStubPayload = {
  domain: "workflow" | "auth";
  command: string;
  message: string;
  path: string;
  requestId: string;
};

export function commandNotImplemented(
  request: Request,
  domain: "workflow" | "auth",
  command: string,
) {
  const requestId = getOrCreateRequestId(request.headers);

  log("info", "Command endpoint invoked (stub)", {
    requestId,
    domain,
    command,
    path: new URL(request.url).pathname,
  });

  const payload: CommandStubPayload = {
    domain,
    command,
    message: "Command is defined but not implemented yet.",
    path: new URL(request.url).pathname,
    requestId,
  };

  return NextResponse.json(payload, { status: 501 });
}
