import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsArray,
  IsOptional,
  ArrayMaxSize,
  IsInt,
  IsIn,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from "class-validator";
import type { TurnMemory, TurnOutcome } from "../guest-chat/text-reply";
import { turnOutcomes } from "../guest-chat/text-reply";
import { locales, type Locale } from "../publication/publication.dto";
import { maxHourly } from "./voice-config";

export class IssueVoicePass {
  @ApiProperty({ maxLength: 2048 })
  @IsString()
  @Length(1, 2048)
  challenge!: string;
}

export class VoicePass {
  @ApiProperty()
  pass!: string;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}

const signedToken = /^[A-Za-z0-9_-]{20,2000}\.[A-Za-z0-9_-]{43}$/;

export class RedeemVoicePass {
  @ApiProperty()
  @Matches(signedToken)
  pass!: string;
}

export class VoiceLeaseProof {
  @ApiProperty()
  @Matches(signedToken)
  lease!: string;
}

export class VoiceConnection extends VoiceLeaseProof {
  @ApiProperty({ format: "uuid" })
  @IsUUID("4")
  connectionId!: string;
}

export class VoiceLease extends VoiceConnection {
  @ApiProperty({ format: "date-time" })
  expiresAt!: string;

  @ApiProperty({ format: "date-time" })
  startedAt!: string;
}

export class VoiceTurn extends VoiceConnection {
  @ApiProperty({ format: "uuid" })
  @IsUUID("4")
  turnId!: string;
}

export class VoiceTurnContext {
  @ApiProperty({ enum: locales })
  locale!: Locale;

  @ApiProperty({ enum: ["mock", "sarvam"] })
  mode!: "mock" | "sarvam";

  @ApiProperty({ type: "object", additionalProperties: true })
  memory!: TurnMemory;
}

export class FinishVoiceTurn extends VoiceTurn {
  @ApiProperty({ enum: turnOutcomes })
  @IsIn(turnOutcomes)
  outcome!: TurnOutcome;

  @ApiProperty({ type: "object", additionalProperties: true })
  @IsObject()
  memory!: TurnMemory;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/)
  askedDishId?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/, { each: true })
  recommendedDishIds?: string[];
}

export class VoiceUsage extends VoiceConnection {
  @ApiProperty({ format: "uuid" })
  @IsUUID("4")
  eventId!: string;

  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(3_600_000)
  billedMs!: number;
}

export class UsageReceipt {
  @ApiProperty()
  duplicate!: boolean;

  @ApiProperty({ type: "integer" })
  billedMs!: number;
}

export class VoicePlatformPolicy {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  revision!: number;

  @ApiProperty()
  @IsBoolean()
  paused!: boolean;
}

export class UpdateVoicePolicy extends VoicePlatformPolicy {
  @ApiProperty({ type: "integer", nullable: true, minimum: 0, maximum: 1439 })
  @ValidateIf((row: UpdateVoicePolicy) => row.opensMinute !== null)
  @IsInt()
  @Min(0)
  @Max(1439)
  opensMinute!: number | null;

  @ApiProperty({ type: "integer", nullable: true, minimum: 0, maximum: 1439 })
  @ValidateIf((row: UpdateVoicePolicy) => row.closesMinute !== null)
  @IsInt()
  @Min(0)
  @Max(1439)
  closesMinute!: number | null;

  @ApiProperty({ type: "integer", minimum: 1, maximum: maxHourly })
  @IsInt()
  @Min(1)
  @Max(maxHourly)
  hourlyStarts!: number;
}

export class VoicePolicy extends UpdateVoicePolicy {
  @ApiProperty()
  platformPaused!: boolean;

  @ApiProperty({ type: "integer" })
  monthlyMinutes!: number;

  @ApiProperty({ type: "integer" })
  usedMs!: number;

  @ApiProperty({ type: "integer" })
  reservedMs!: number;

  @ApiProperty({ type: "integer" })
  planHourlyStarts!: number;
}
