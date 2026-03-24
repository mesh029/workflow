type OutputFieldType = "string" | "number" | "boolean" | "date" | "json";

type OutputFieldDefinition = {
  type: OutputFieldType;
  required?: boolean;
};

type StepOutputSchema = {
  fields: Record<string, OutputFieldDefinition>;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTypeValid(type: OutputFieldType, value: unknown): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      return typeof value === "string" && !Number.isNaN(Date.parse(value));
    case "json":
      return true;
    default:
      return false;
  }
}

export function validateStepOutputs(
  outputSchema: unknown,
  outputs: Record<string, unknown> | undefined,
): { ok: true } | { ok: false; code: string; message: string } {
  if (!outputs || Object.keys(outputs).length === 0) {
    return { ok: true };
  }

  if (!isObject(outputSchema) || !isObject(outputSchema.fields)) {
    return {
      ok: false,
      code: "OUTPUT_SCHEMA_MISSING",
      message: "Step outputs were provided but no valid output_schema exists.",
    };
  }

  const schema = outputSchema as StepOutputSchema;
  const allowedKeys = new Set(Object.keys(schema.fields));

  for (const key of Object.keys(outputs)) {
    if (!allowedKeys.has(key)) {
      return {
        ok: false,
        code: "OUTPUT_FIELD_UNDEFINED",
        message: `Output field '${key}' is not defined in output_schema.`,
      };
    }
  }

  for (const [key, definition] of Object.entries(schema.fields)) {
    const value = outputs[key];
    if (definition.required && value === undefined) {
      return {
        ok: false,
        code: "OUTPUT_REQUIRED_MISSING",
        message: `Required output field '${key}' is missing.`,
      };
    }
    if (value !== undefined && !isTypeValid(definition.type, value)) {
      return {
        ok: false,
        code: "OUTPUT_TYPE_INVALID",
        message: `Output field '${key}' does not match expected type '${definition.type}'.`,
      };
    }
  }

  return { ok: true };
}
