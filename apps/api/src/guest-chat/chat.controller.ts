import { ForbiddenException } from "@nestjs/common";
import {
  guestEntitlement,
  requireInteractive,
} from "../billing/billing-access";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { IdentityStore } from "../identity/identity.store";
import type { Locale } from "../publication/publication.dto";
import { qrCodePattern } from "../qr-menu/qr.dto";
import { QrService } from "../qr-menu/qr.service";
import {
  recordGuestActivity,
  replyActivity,
} from "../pilot-report/guest-activity";
import { sameSecret } from "../voice/voice-config";
import {
  ChatMessage,
  ChatReply,
  GuestSessionStatus,
  StartGuestSession,
  StartedGuestSession,
} from "./chat.dto";
import { GuestSessionStore } from "./session.store";
import { orderTurn } from "./order-turn";
import { textReply } from "./text-reply";

const fallback = {
  en: "You can browse the menu for dish information. Ask the restaurant staff about ingredients, allergies or recommendations.",
  hi: "व्यंजनों की जानकारी मेनू में देखें। सामग्री, एलर्जी या सुझावों के लिए रेस्तरां के कर्मचारियों से पूछें।",
  mr: "पदार्थांची माहिती मेनूमध्ये पाहा. साहित्य, ॲलर्जी किंवा शिफारशींसाठी रेस्टॉरंटच्या कर्मचाऱ्यांना विचारा.",
};

@ApiTags("guest chat")
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  }),
)
@Controller("v1/guest/sessions/:code")
export class GuestChatController {
  constructor(
    private readonly sessions: GuestSessionStore,
    private readonly qr: QrService,
    private readonly identity: IdentityStore,
  ) {}

  private async requireMenu(code: string, locale: Locale, interactive = false) {
    const result = await this.qr.read(
      await this.identity.database(),
      code,
      locale,
    );
    if (interactive && result.serviceMode === "browse_only")
      throw new ForbiddenException(
        "Menu browsing is available. Ask restaurant staff for help.",
      );
    if (!result.menu)
      throw new NotFoundException(
        "The restaurant menu has not been published.",
      );
    return result.menu;
  }

  @Post()
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: StartedGuestSession })
  async start(@Param("code") code: string, @Body() input: StartGuestSession) {
    await this.requireMenu(code, input.locale, true);
    const session = await this.sessions.open(code, input.locale, input.consent);
    if (!session)
      throw new HttpException(
        "Chat is busy. Try again shortly.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    return session;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiHeader({ name: "x-guest-session", required: true })
  @ApiOkResponse({ type: GuestSessionStatus })
  async read(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
  ) {
    const session = await this.sessions.read(code, token);
    if (!session) throw new NotFoundException("The chat session has ended.");
    await this.requireMenu(code, session.locale);
    return session;
  }

  @Post("turn")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiHeader({ name: "x-guest-session", required: true })
  @ApiOkResponse({ type: ChatReply })
  async turn(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
    @Body() input: ChatMessage,
    @Headers("x-tastemate-admin-preview") preview = "",
  ) {
    if (!input.message.trim())
      throw new BadRequestException("Enter a question.");
    // The shell accepts a bounded question without persisting or forwarding the content.
    const claim = await this.sessions.begin(code, token);
    if (claim.result === "limited" || claim.result === "pending")
      throw new HttpException(
        "Wait a moment before sending another question.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (claim.result !== "ok" || !claim.locale || !claim.turn)
      throw new NotFoundException("The chat session has ended.");
    try {
      const locale = input.replyLocale ?? claim.locale;
      const menu = await this.requireMenu(code, locale, true);
      const order = await orderTurn(
        input.message,
        locale,
        menu,
        claim.memory ?? {},
        () => this.sessions.readShortlist(code, token),
        (state, items) =>
          this.sessions.saveShortlist(
            code,
            token,
            state.revision,
            items,
            state.kitchenConfirmation,
          ),
      );
      const result =
        order ??
        (await textReply({
          qrCode: code,
          session: token,
          turnId: claim.turn,
          locale: input.replyLocale ?? claim.locale,
          question: input.message,
          memory: { ...claim.memory, pendingSide: undefined },
        }));
      requireInteractive(
        await guestEntitlement(await this.identity.database(), code),
      );
      const finished = result
        ? await this.sessions.finish(
            code,
            token,
            claim.turn,
            result.outcome,
            result.memory,
          )
        : await this.sessions.finish(code, token, claim.turn);
      if (!finished) throw new NotFoundException("The chat session has ended.");
      if (
        result &&
        "askedDishId" in result &&
        !sameSecret(process.env.RECOMMENDATION_WORKLOAD_TOKEN, preview)
      ) {
        await recordGuestActivity(
          this.identity,
          code,
          claim.turn,
          replyActivity(
            result.askedDishId,
            result.reply.cards?.map(({ dishId }) => dishId) ?? [],
          ),
        );
      }
      return result?.reply ?? { reply: fallback[claim.locale] };
    } catch (error) {
      await this.sessions
        .abandon(code, token, claim.turn)
        .catch(() => undefined);
      throw error;
    }
  }

  @Delete()
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiHeader({ name: "x-guest-session", required: false })
  async close(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
  ) {
    if (!qrCodePattern.test(code) || !(await this.sessions.close(code, token)))
      throw new NotFoundException("The chat session has ended.");
  }

  @Delete("review")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiHeader({ name: "x-guest-review", required: true })
  async erase(
    @Param("code") code: string,
    @Headers("x-guest-review") receipt = "",
  ) {
    if (
      !qrCodePattern.test(code) ||
      !(await this.sessions.eraseReview(code, receipt))
    )
      throw new NotFoundException("The review record is unavailable.");
  }
}
