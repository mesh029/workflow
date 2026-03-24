/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { validateStepOutputs } from "@/modules/workflow/rules/output-schema-validator";

describe("validateStepOutputs", () => {
  const schema = {
    fields: {
      payable_amount: { type: "number", required: true },
      hr_notes: { type: "string", required: false },
      approved_at: { type: "date", required: false },
    },
  };

  it("accepts valid outputs", () => {
    const res = validateStepOutputs(schema, {
      payable_amount: 1000,
      hr_notes: "ok",
      approved_at: "2026-03-24T10:00:00.000Z",
    });
    expect(res.ok).toBe(true);
  });

  it("rejects undefined fields", () => {
    const res = validateStepOutputs(schema, {
      payable_amount: 1000,
      extra_field: true,
    } as any);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("OUTPUT_FIELD_UNDEFINED");
  });

  it("rejects missing required fields", () => {
    const res = validateStepOutputs(schema, {
      hr_notes: "missing amount",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("OUTPUT_REQUIRED_MISSING");
  });
});
