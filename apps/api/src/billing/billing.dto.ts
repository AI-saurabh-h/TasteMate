import { ApiProperty } from "@nestjs/swagger";
import { entitlementStates } from "./billing-access";

class PilotInvoice {
  @ApiProperty()
  reference!: string;

  @ApiProperty()
  gstin!: string;

  @ApiProperty()
  invoicePaise!: number;

  @ApiProperty()
  paidPaise!: number;

  @ApiProperty({ enum: ["activate", "topup"] })
  kind!: "activate" | "topup";

  @ApiProperty({ format: "date" })
  period!: string;
}

export class AiTokenUsage {
  @ApiProperty({ format: "date" })
  month!: string;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  textTokens!: number;

  @ApiProperty()
  voiceTokens!: number;

  @ApiProperty()
  reservedTokens!: number;

  @ApiProperty()
  estimatedTokens!: number;
}

export class PilotBilling {
  @ApiProperty({ enum: [...entitlementStates, "unmanaged"] })
  state!: (typeof entitlementStates)[number] | "unmanaged";

  @ApiProperty({ type: "string", format: "date", nullable: true })
  endsOn!: string | null;

  @ApiProperty({ type: "string", format: "date", nullable: true })
  graceUntil!: string | null;

  @ApiProperty({ type: String, nullable: true })
  planName!: string | null;

  @ApiProperty()
  aiPaused!: boolean;

  @ApiProperty({ type: AiTokenUsage })
  tokenUsage!: AiTokenUsage;

  @ApiProperty()
  monthlyMinutes!: number;

  @ApiProperty()
  usedMs!: number;

  @ApiProperty()
  reservedMs!: number;

  @ApiProperty({ type: [PilotInvoice] })
  invoices!: PilotInvoice[];
}
