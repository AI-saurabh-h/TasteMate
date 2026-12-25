import {
  Body,
  ConflictException,
  Controller,
  Header,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Module,
  NotFoundException,
  Post,
  ValidationPipe,
  UsePipes,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiProperty,
  ApiTags,
} from "@nestjs/swagger";
import {
  IsIn,
  IsInt,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from "class-validator";
import { createHash } from "node:crypto";
import { GuestChatModule } from "../guest-chat/chat.module";
import { GuestSessionStore } from "../guest-chat/session.store";
import { IdentityModule } from "../identity/identity.module";
import { IdentityStore } from "../identity/identity.store";
import { qrCodePattern } from "../qr-menu/qr.dto";
import { sameSecret } from "../voice/voice-config";
import {
  guestEntitlement,
  requireEntitledVoice,
  requireInteractive,
} from "./billing-access";
import { tokenAllowanceMessage } from "./token-access";

class TokenAttempt {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  attemptId!: string;

  @ApiProperty({ format: "uuid" })
  @IsUUID()
  turnId!: string;
}

class ReserveAiTokens extends TokenAttempt {
  @ApiProperty({ pattern: qrCodePattern.source })
  @Matches(qrCodePattern)
  qrCode!: string;

  @ApiProperty({ enum: ["gemini", "openai"] })
  @IsIn(["gemini", "openai"])
  provider!: "gemini" | "openai";

  @ApiProperty({ minimum: 1, maximum: 65536 })
  @IsInt()
  @Min(1)
  @Max(65536)
  tokens!: number;
}

class SettleAiTokens extends TokenAttempt {
  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: 2147483647,
    nullable: true,
  })
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  tokens!: number | null;
}

function sessionDigest(workload: string, session: string) {
  if (
    !sameSecret(process.env.RECOMMENDATION_WORKLOAD_TOKEN, workload) ||
    !/^[A-Za-z0-9_-]{43}$/u.test(session)
  )
    throw new NotFoundException("AI metering is unavailable.");
  return createHash("sha256").update(session).digest("hex");
}

@ApiTags("internal AI usage")
@ApiHeader({ name: "x-recommendation-token", required: true })
@ApiHeader({ name: "x-guest-session", required: true })
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    validationError: { target: false, value: false },
  }),
)
@Controller("internal/ai-tokens")
class AiTokenController {
  constructor(
    private readonly sessions: GuestSessionStore,
    private readonly identity: IdentityStore,
  ) {}

  @Post("reserve")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  async reserve(
    @Body() input: ReserveAiTokens,
    @Headers("x-recommendation-token") workload = "",
    @Headers("x-guest-session") session = "",
  ) {
    const digest = sessionDigest(workload, session);
    const active = await this.sessions.activeTurn(
      input.qrCode,
      session,
      input.turnId,
    );
    if (!active) throw new NotFoundException("The guest turn has ended.");
    const pool = await this.identity.database();
    const access = await guestEntitlement(pool, input.qrCode);
    if (active.channel === "voice") requireEntitledVoice(access);
    else requireInteractive(access);
    const { rows } = await pool.query<{ result: string }>(
      "SELECT billing.reserve_ai_tokens($1,$2,$3,$4,$5,$6,$7) AS result",
      [
        input.qrCode,
        digest,
        input.turnId,
        input.attemptId,
        active.channel,
        input.provider,
        input.tokens,
      ],
    );
    if (rows[0].result === "exhausted")
      throw new HttpException(
        tokenAllowanceMessage,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (rows[0].result !== "reserved")
      throw new ConflictException("This provider attempt cannot start.");
  }

  @Post("settle")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  async settle(
    @Body() input: SettleAiTokens,
    @Headers("x-recommendation-token") workload = "",
    @Headers("x-guest-session") session = "",
  ) {
    const digest = sessionDigest(workload, session);
    const { rows } = await (
      await this.identity.database()
    ).query<{ accepted: boolean }>(
      "SELECT billing.settle_ai_tokens($1,$2,$3,$4) AS accepted",
      [digest, input.turnId, input.attemptId, input.tokens],
    );
    if (!rows[0].accepted)
      throw new ConflictException(
        "The token receipt did not match its reservation.",
      );
  }
}

@Module({
  imports: [IdentityModule, GuestChatModule],
  controllers: [AiTokenController],
})
export class AiTokenModule {}
