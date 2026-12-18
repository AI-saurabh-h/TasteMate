import {
  Controller,
  Get,
  Header,
  Module,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { IdentityModule } from "../identity/identity.module";
import {
  OutletSessionGuard,
  type OutletRequest,
} from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import { VoiceModule } from "../voice/voice.module";
import { VoicePolicyStore } from "../voice/voice-policy.store";
import { kolkataClock } from "../voice/voice-config";
import { type AiTokenUsage, PilotBilling } from "./billing.dto";

@ApiTags("Pilot billing")
@UseGuards(OutletSessionGuard)
@Controller("v1/pilot-billing")
class PilotBillingController {
  constructor(private readonly voice: VoicePolicyStore) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: PilotBilling })
  async read(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
  ): Promise<PilotBilling> {
    const [usage, account] = await Promise.all([
      this.voice.admin(pool, scope),
      withTenantScope(pool, scope, async (client) => {
        const outlet = [scope.tenantId, scope.outletId];
        const access = await client.query<
          Pick<PilotBilling, "state" | "endsOn" | "graceUntil">
        >(
          `SELECT state, ends_on::text AS "endsOn", grace_until::text AS "graceUntil"
             FROM billing.current_access($1,$2,$3)`,
          [...outlet, kolkataClock(Date.now()).day],
        );
        const invoices = await client.query<PilotBilling["invoices"][number]>(
          `SELECT details->>'invoice' AS reference, details->>'gstin' AS gstin,
             (details->>'invoicePaise')::int AS "invoicePaise",
             (details->>'paidPaise')::int AS "paidPaise",kind,period::text
             FROM billing.entries WHERE tenant_id=$1 AND outlet_id=$2
             AND kind IN ('activate','topup') ORDER BY created_at DESC LIMIT 24`,
          outlet,
        );
        const subscription = await client.query<
          Pick<PilotBilling, "planName" | "aiPaused">
        >(
          `SELECT p.name AS "planName", s.ai_paused AS "aiPaused"
           FROM platform.subscriptions s LEFT JOIN platform.plans p ON p.id = s.plan_id
           WHERE s.tenant_id = $1 AND s.outlet_id = $2`,
          outlet,
        );
        const {
          rows: [tokens],
        } = await client.query<{ value: AiTokenUsage }>(
          `SELECT jsonb_build_object('month', month, 'limit', token_limit,
             'textTokens', text_tokens, 'voiceTokens', voice_tokens,
             'reservedTokens', held_tokens, 'estimatedTokens', estimated_tokens) AS value
           FROM billing.ai_token_balance($1,$2)`,
          outlet,
        );
        return {
          access: access.rows[0],
          invoices: invoices.rows,
          subscription: subscription.rows[0],
          tokenUsage: tokens.value,
        };
      }),
    ]);
    return {
      ...(account.access ?? {
        state:
          process.env.PILOT_BILLING_ENFORCED === "true"
            ? "suspended"
            : "unmanaged",
        endsOn: null,
        graceUntil: null,
      }),
      invoices: account.invoices,
      tokenUsage: account.tokenUsage,
      ...(account.subscription ?? { planName: null, aiPaused: false }),
      monthlyMinutes: usage.monthlyMinutes,
      usedMs: usage.usedMs,
      reservedMs: usage.reservedMs,
    };
  }
}

@Module({
  imports: [IdentityModule, VoiceModule],
  controllers: [PilotBillingController],
})
export class BillingModule {}
