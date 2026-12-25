import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from "class-validator";
import { entitlementStates } from "../billing/billing-access";
import { AiTokenUsage } from "../billing/billing.dto";

function trim({ value }: { value: unknown }) {
  return typeof value === "string" ? value.trim() : value;
}

export class OnboardRestaurant {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiProperty({ minLength: 3, maxLength: 64 })
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/u)
  username!: string;

  @ApiProperty({ minLength: 12, maxLength: 256, writeOnly: true })
  @IsString()
  @Length(12, 256)
  @Matches(/^[^\r\n]+$/u)
  password!: string;
}

export class CreatePlatformPlan {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @Transform(trim)
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 1000000000, default: 100000 })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(1000000000)
  monthlyTokenLimit?: number;
}

export class UpdateSubscription {
  @ApiProperty({ type: String, format: "uuid", nullable: true })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  planId!: string | null;

  @ApiProperty()
  @IsBoolean()
  aiPaused!: boolean;

  @ApiProperty({ minimum: 0, maximum: 2147483646 })
  @IsInt()
  @Min(0)
  @Max(2147483646)
  revision!: number;
}

export class PlatformRecordId {
  @ApiProperty({ format: "uuid" })
  id!: string;
}

export class SubscriptionRevision {
  @ApiProperty()
  revision!: number;
}

class PlatformPlan extends PlatformRecordId {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  monthlyTokenLimit!: number;
}

class PlatformRestaurant extends PlatformRecordId {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  managerLogin!: string | null;

  @ApiProperty({ type: String, format: "uuid", nullable: true })
  planId!: string | null;

  @ApiProperty()
  aiPaused!: boolean;

  @ApiProperty()
  revision!: number;

  @ApiProperty({ enum: entitlementStates, nullable: true })
  billingState!: (typeof entitlementStates)[number] | null;

  @ApiProperty()
  voiceUsedMs!: number;

  @ApiProperty({ type: AiTokenUsage })
  tokenUsage!: AiTokenUsage;
}

class AuditDetails {
  @ApiPropertyOptional()
  monthlyTokenLimit?: number;

  @ApiProperty({ required: false })
  managerLogin?: string;

  @ApiProperty({ required: false, type: String, nullable: true })
  planName?: string | null;

  @ApiProperty({ required: false, type: String, nullable: true })
  previousPlan?: string | null;

  @ApiProperty({ required: false })
  aiPaused?: boolean;

  @ApiProperty({ required: false })
  previousAiPaused?: boolean;
}

class PlatformAuditEvent extends PlatformRecordId {
  @ApiProperty({
    enum: ["restaurant_created", "plan_created", "subscription_changed"],
  })
  action!: "restaurant_created" | "plan_created" | "subscription_changed";

  @ApiProperty({ type: AuditDetails })
  details!: AuditDetails;

  @ApiProperty()
  username!: string;

  @ApiProperty({ type: String, nullable: true })
  restaurantName!: string | null;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}

export class PlatformConsole {
  @ApiProperty()
  username!: string;

  @ApiProperty({ type: [PlatformRestaurant] })
  restaurants!: PlatformRestaurant[];

  @ApiProperty({ type: [PlatformPlan] })
  plans!: PlatformPlan[];

  @ApiProperty({ type: [PlatformAuditEvent] })
  audit!: PlatformAuditEvent[];
}
