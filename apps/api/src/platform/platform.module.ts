import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UnauthorizedException,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { SignInRequest, SignInResponse } from "../identity/identity.controller";
import {
  CreatePlatformPlan,
  OnboardRestaurant,
  PlatformConsole,
  PlatformRecordId,
  SubscriptionRevision,
  UpdateSubscription,
} from "./platform.dto";
import { PlatformStore } from "./platform.store";

function operatorToken(authorization?: string) {
  const token = /^Bearer (tm_platform_[A-Za-z0-9_-]{43})$/i.exec(
    authorization ?? "",
  );
  if (!token) throw new UnauthorizedException("Platform sign-in is required.");
  return token[1];
}

@ApiTags("TasteMate platform")
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  }),
)
@Controller("v1/platform")
class PlatformController {
  constructor(private readonly store: PlatformStore) {}

  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SignInResponse })
  async login(@Body() input: SignInRequest) {
    const result = await this.store.signIn(
      input.username.toLowerCase(),
      input.password,
    );
    if (!result)
      throw new UnauthorizedException("Invalid login ID or password.");
    return result;
  }

  @Post("logout")
  @HttpCode(204)
  @ApiBearerAuth()
  async logout(@Headers("authorization") auth?: string) {
    await this.store.signOut(operatorToken(auth));
  }

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiBearerAuth()
  @ApiOkResponse({ type: PlatformConsole })
  console(@Headers("authorization") auth?: string) {
    return this.store.console(operatorToken(auth));
  }

  @Post("restaurants")
  @ApiBearerAuth()
  @ApiCreatedResponse({ type: PlatformRecordId })
  onboard(
    @Body() input: OnboardRestaurant,
    @Headers("authorization") auth?: string,
  ) {
    return this.store.onboard(operatorToken(auth), input);
  }

  @Post("plans")
  @ApiBearerAuth()
  @ApiCreatedResponse({ type: PlatformRecordId })
  createPlan(
    @Body() input: CreatePlatformPlan,
    @Headers("authorization") auth?: string,
  ) {
    return this.store.createPlan(
      operatorToken(auth),
      input.name,
      input.monthlyTokenLimit,
    );
  }

  @Put("restaurants/:outlet/subscription")
  @ApiBearerAuth()
  @ApiOkResponse({ type: SubscriptionRevision })
  updateSubscription(
    @Param("outlet", ParseUUIDPipe) outlet: string,
    @Body() input: UpdateSubscription,
    @Headers("authorization") auth?: string,
  ) {
    return this.store.updateSubscription(operatorToken(auth), outlet, input);
  }
}

@Module({ controllers: [PlatformController], providers: [PlatformStore] })
export class PlatformModule {}
