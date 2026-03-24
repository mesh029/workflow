type RuleOperator = "lte" | "gte" | "eq" | "neq" | "bool_true" | "bool_false";

type RoutingRule = {
  id: string;
  field: string;
  op: RuleOperator;
  value?: unknown;
  nextStepOrder: number;
};

type RoutingConfig = {
  rules: RoutingRule[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function evaluateRoutingRules(
  routingRules: unknown,
  outputs: Record<string, unknown> | undefined,
): { nextStepOrder: number | null; evaluatedRuleIds: string[] } {
  if (!isObject(routingRules) || !Array.isArray(routingRules.rules)) {
    return { nextStepOrder: null, evaluatedRuleIds: [] };
  }

  const safeOutputs = outputs ?? {};
  const config = routingRules as RoutingConfig;
  const evaluatedRuleIds: string[] = [];

  for (const rule of config.rules) {
    const fieldValue = safeOutputs[rule.field];
    let matched = false;

    switch (rule.op) {
      case "lte":
        matched = typeof fieldValue === "number" && typeof rule.value === "number" && fieldValue <= rule.value;
        break;
      case "gte":
        matched = typeof fieldValue === "number" && typeof rule.value === "number" && fieldValue >= rule.value;
        break;
      case "eq":
        matched = fieldValue === rule.value;
        break;
      case "neq":
        matched = fieldValue !== rule.value;
        break;
      case "bool_true":
        matched = fieldValue === true;
        break;
      case "bool_false":
        matched = fieldValue === false;
        break;
      default:
        matched = false;
    }

    if (matched) {
      evaluatedRuleIds.push(rule.id);
      return { nextStepOrder: rule.nextStepOrder, evaluatedRuleIds };
    }
  }

  return { nextStepOrder: null, evaluatedRuleIds };
}
