import { describe, expect, it } from "vitest";
import { evaluateRoutingRules } from "@/modules/workflow/rules/routing-evaluator";

describe("evaluateRoutingRules", () => {
  it("matches numeric lte rule", () => {
    const result = evaluateRoutingRules(
      {
        rules: [
          { id: "r1", field: "payable_amount", op: "lte", value: 1000, nextStepOrder: 2 },
        ],
      },
      { payable_amount: 500 },
    );

    expect(result.nextStepOrder).toBe(2);
    expect(result.evaluatedRuleIds).toEqual(["r1"]);
  });

  it("matches equality and boolean rules", () => {
    const result = evaluateRoutingRules(
      {
        rules: [
          { id: "r1", field: "is_exception", op: "bool_true", nextStepOrder: 4 },
          { id: "r2", field: "pay_basis", op: "eq", value: "hourly", nextStepOrder: 3 },
        ],
      },
      { pay_basis: "hourly", is_exception: false },
    );

    expect(result.nextStepOrder).toBe(3);
    expect(result.evaluatedRuleIds).toEqual(["r2"]);
  });
});
