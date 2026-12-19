import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { randomUUID } from "node:crypto";
import { IdentityStore } from "../identity/identity.store";
import { recordGuestActivity } from "../pilot-report/guest-activity";
import { QrService } from "../qr-menu/qr.service";
import { qrCodePattern } from "../qr-menu/qr.dto";
import { prepareMenu } from "../recommendations/ranking";
import { GuestSessionStore } from "./session.store";
import { guestQuote, saveSelections, waiterQuote } from "./shortlist";
import {
  GuestShortlist,
  SaveShortlist,
  ShortlistFeedback,
  WaiterShortlist,
} from "./shortlist.dto";

@ApiTags("guest shortlist")
@ApiHeader({ name: "x-guest-session", required: true })
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  }),
)
@Controller("v1/guest/sessions/:code")
export class ShortlistController {
  constructor(
    private readonly sessions: GuestSessionStore,
    private readonly qr: QrService,
    private readonly identity: IdentityStore,
  ) {}

  private async session(code: string, token: string) {
    const state =
      qrCodePattern.test(code) &&
      (await this.sessions.readShortlist(code, token));
    if (!state) throw new NotFoundException("The guest session has ended.");
    return state;
  }

  private async current(code: string, token: string, forWaiter = false) {
    const session = await this.session(code, token);
    const preference = process.env.OUTLET_WAITER_LOCALE;
    const waiterLocale =
      preference === "en" || preference === "hi" ? preference : "mr";
    const locale = forWaiter ? waiterLocale : session.locale;
    const { menu, serviceMode } = await this.qr.read(
      await this.identity.database(),
      code,
      locale,
    );
    if (serviceMode === "browse_only")
      throw new ForbiddenException(
        "Menu browsing is available. Ask restaurant staff for help.",
      );
    if (!menu)
      throw new NotFoundException(
        "The restaurant menu has not been published.",
      );
    const state = await this.session(code, token);
    return { state, locale, menu: prepareMenu(menu) };
  }

  @Get("shortlist")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: GuestShortlist })
  async read(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
  ) {
    const { menu, state } = await this.current(code, token);
    return guestQuote(menu, state);
  }

  @Put("shortlist")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: GuestShortlist })
  async save(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
    @Body() input: SaveShortlist,
  ) {
    const { menu, state } = await this.current(code, token);
    if (input.revision !== state.revision)
      throw new ConflictException(
        "The shortlist changed. Refresh and try again.",
      );
    const items = saveSelections(menu, state.items, input.items);
    const result = await this.sessions.saveShortlist(
      code,
      token,
      state.revision,
      items,
      input.kitchenConfirmation,
    );
    if (result === "missing")
      throw new NotFoundException("The guest session has ended.");
    if (result === "handoff_unavailable")
      throw new ConflictException("Kitchen confirmation has not been offered.");
    if (result !== "ok")
      throw new ConflictException(
        "The shortlist changed. Refresh and try again.",
      );
    const previous = new Set(state.items.map(({ dishId }) => dishId));
    await recordGuestActivity(
      this.identity,
      code,
      randomUUID(),
      items
        .filter(({ dishId }) => !previous.has(dishId))
        .map(({ dishId }) => ({ kind: "saved", dish_id: dishId })),
    );
    return guestQuote(menu, {
      ...state,
      items,
      revision: state.revision + 1,
      kitchenConfirmation: input.kitchenConfirmation,
    });
  }

  @Get("waiter-view")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: WaiterShortlist })
  async waiter(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
  ) {
    const { menu, state, locale } = await this.current(code, token, true);
    return waiterQuote(menu, state, locale);
  }

  @Post("feedback")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  async feedback(
    @Param("code") code: string,
    @Headers("x-guest-session") token = "",
    @Body() input: ShortlistFeedback,
  ) {
    await this.current(code, token);
    const result = await this.sessions.saveFeedback(code, token, input.helpful);
    if (result === "missing")
      throw new NotFoundException("The guest session has ended.");
    if (result === "first")
      await recordGuestActivity(this.identity, code, randomUUID(), [
        { kind: input.helpful ? "helpful" : "unhelpful" },
      ]);
  }
}
