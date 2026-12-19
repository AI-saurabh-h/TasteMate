import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  ForbiddenException,
  Header,
  Headers,
  HttpCode,
  Injectable,
  NotFoundException,
  Post,
  UnauthorizedException,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiHeader, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { createHash, timingSafeEqual } from "node:crypto";
import { GuestSessionStore } from "../guest-chat/session.store";
import { IdentityStore } from "../identity/identity.store";
import { QrService } from "../qr-menu/qr.service";
import {
  rankCandidates,
  prepareMenu,
  recheckSelection,
  validateIntent,
} from "./ranking";
import {
  CandidateRequest,
  Candidates,
  CheckedRecommendation,
  CheckRequest,
} from "./recommendation.dto";

@Injectable()
export class RecommendationWorkloadGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.RECOMMENDATION_WORKLOAD_TOKEN;
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
    }>();
    const supplied = request.headers["x-recommendation-token"];
    const digest = (value: string) =>
      createHash("sha256").update(value).digest();
    if (
      !expected ||
      typeof supplied !== "string" ||
      !timingSafeEqual(digest(supplied), digest(expected))
    )
      throw new UnauthorizedException(
        "Recommendation workload authentication required.",
      );
    return true;
  }
}

@ApiTags("internal recommendations")
@ApiHeader({ name: "x-recommendation-token", required: true })
@ApiHeader({ name: "x-guest-session", required: true })
@UseGuards(RecommendationWorkloadGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  }),
)
@Controller("internal")
export class RecommendationController {
  constructor(
    private readonly sessions: GuestSessionStore,
    private readonly qr: QrService,
    private readonly identity: IdentityStore,
  ) {}

  private async activeLocale(input: CandidateRequest, token: string) {
    const locale = await this.sessions.turnLocale(
      input.qrCode,
      token,
      input.turnId,
    );
    if (!locale) throw new NotFoundException("The chat turn has ended.");
    return locale;
  }

  private async currentMenu(input: CandidateRequest, token: string) {
    validateIntent(input.intent);
    const locale = await this.activeLocale(input, token);
    const { menu, serviceMode } = await this.qr.read(
      await this.identity.database(),
      input.qrCode,
      locale,
      { checkTokenAllowance: false },
    );
    if (serviceMode === "browse_only")
      throw new ForbiddenException(
        "Menu browsing is available. Ask restaurant staff for help.",
      );
    if (!menu)
      throw new NotFoundException(
        "The restaurant menu has not been published.",
      );
    return prepareMenu(menu);
  }

  @Post("recommendation-candidates")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: Candidates })
  async candidates(
    @Body() input: CandidateRequest,
    @Headers("x-guest-session") token = "",
  ) {
    const result = rankCandidates(
      await this.currentMenu(input, token),
      input.intent,
    );
    await this.activeLocale(input, token);
    return result;
  }

  @Post("recommendation-check")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CheckedRecommendation })
  async check(
    @Body() input: CheckRequest,
    @Headers("x-guest-session") token = "",
  ) {
    const result = recheckSelection(
      await this.currentMenu(input, token),
      input,
    );
    await this.activeLocale(input, token);
    return result;
  }
}
