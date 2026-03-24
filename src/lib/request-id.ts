import { randomUUID } from "crypto";

export const REQUEST_ID_HEADER = "x-request-id";

export function getOrCreateRequestId(headers: Headers): string {
  return headers.get(REQUEST_ID_HEADER) ?? randomUUID();
}
