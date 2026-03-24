type LogLevel = "info" | "warn" | "error";

type LogPayload = Record<string, unknown>;

export function log(level: LogLevel, message: string, payload: LogPayload = {}) {
  const entry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...payload,
  };

  if (level === "error") {
    console.error(JSON.stringify(entry));
    return;
  }

  if (level === "warn") {
    console.warn(JSON.stringify(entry));
    return;
  }

  console.log(JSON.stringify(entry));
}
