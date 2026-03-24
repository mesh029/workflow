import { AuthPolicyEngineStub, type AuthPolicyEngine } from "@/modules/auth/policy/auth-policy-engine";
import {
  isAuthorizedInputSchema,
  isAuthorizedOutputSchema,
  type IsAuthorizedInput,
} from "@/modules/shared-contracts/workflow-auth.contract";
import { invalidateAuthDecisionCache } from "@/modules/auth/cache/auth-decision-cache";

const batchAuthorizeBodySchema = isAuthorizedInputSchema.array().min(1).max(500);

export class AuthCommandService {
  constructor(private readonly authEngine: AuthPolicyEngine = new AuthPolicyEngineStub()) {}

  async authorize(input: unknown) {
    const parsed = isAuthorizedInputSchema.parse(input);
    const decision = await this.authEngine.canAct(parsed);
    return isAuthorizedOutputSchema.parse(decision);
  }

  async batchAuthorize(input: unknown) {
    const parsed = batchAuthorizeBodySchema.parse(input);
    const decisions = await this.authEngine.batchCanAct(parsed);
    return decisions.map((decision) => isAuthorizedOutputSchema.parse(decision));
  }

  async invalidateCache(input: {
    actorId?: string;
    permissionId?: string;
    locationId?: string;
  }) {
    await invalidateAuthDecisionCache(input);
    return { invalidated: true };
  }
}

export const authCommandService = new AuthCommandService();
export { batchAuthorizeBodySchema, type IsAuthorizedInput };

