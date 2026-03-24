import { context, trace, SpanStatusCode, type Attributes } from "@opentelemetry/api";

const tracer = trace.getTracer("hris-workflow-auth");

export async function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: () => Promise<T>,
): Promise<T> {
  const span = tracer.startSpan(name, { attributes });
  try {
    return await context.with(trace.setSpan(context.active(), span), fn);
  } catch (error) {
    span.recordException(error as Error);
    span.setStatus({ code: SpanStatusCode.ERROR, message: "operation failed" });
    throw error;
  } finally {
    span.end();
  }
}
