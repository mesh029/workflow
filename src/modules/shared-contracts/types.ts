export type DecisionSource = "direct" | "delegation" | "admin";

export type WorkflowAction =
  | "submit"
  | "resolve"
  | "approve"
  | "decline"
  | "adjust"
  | "cancel";
