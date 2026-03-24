import { log } from "@/lib/logger";

export function emitLatencyMetric(metric: string, valueMs: number, tags: Record<string, unknown> = {}) {
  log("info", "metric.latency", { metric, valueMs, ...tags });
}

export function emitCounterMetric(metric: string, value: number, tags: Record<string, unknown> = {}) {
  log("info", "metric.counter", { metric, value, ...tags });
}

export function bucketQueryCount(queryCount: number): string {
  if (queryCount <= 2) return "0-2";
  if (queryCount <= 5) return "3-5";
  if (queryCount <= 8) return "6-8";
  if (queryCount <= 12) return "9-12";
  return "13+";
}
