import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { IdentityStore } from "../identity/identity.store";
import {
  OutletSessionGuard,
  type OutletRequest,
} from "../identity/outlet-session.guard";
import { sameSecret } from "./voice-config";
import {
  IssueVoicePass,
  FinishVoiceTurn,
  RedeemVoicePass,
  UpdateVoicePolicy,
  UsageReceipt,
  VoiceConnection,
  VoiceLease,
  VoiceLeaseProof,
  VoicePass,
  VoicePlatformPolicy,
  VoicePolicy,
  VoiceUsage,
  VoiceTurn,
  VoiceTurnContext,
} from "./voice-dto";
import { VoicePolicyStore } from "./voice-policy.store";
import { VoiceService } from "./voice.service";

const validation = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  validationError: { target: false, value: false },
});
function requireToken(name: string, token?: string) {
  if (!sameSecret(process.env[name], token))
    throw new UnauthorizedException(
      "Voice service authentication is required.",
    );
}

@ApiTags("voice passes")
@ApiHeader({ name: "x-voice-web-token", required: true })
@ApiHeader({ name: "x-guest-session", required: true })
@ApiHeader({ name: "x-voice-browser", required: true })
@ApiHeader({ name: "x-voice-client-ip" })
@UsePipes(validation)
@Controller("v1/guest/sessions/:code/voice-pass")
export class GuestVoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoicePass })
  issue(
    @Param("code") code: string,
    @Body() input: IssueVoicePass,
    @Headers("x-guest-session") guest = "",
    @Headers("x-voice-browser") browser = "",
    @Headers("x-voice-client-ip") address = "",
    @Headers("x-voice-web-token") web = "",
  ) {
    requireToken("VOICE_WEB_TOKEN", web);
    return this.voice.issue(code, guest, browser, address, input.challenge);
  }
}

@ApiTags("internal voice admission")
@ApiHeader({ name: "x-voice-workload-token", required: true })
@UsePipes(validation)
@Controller("internal")
export class VoiceAdmissionController {
  constructor(private readonly voice: VoiceService) {}

  @Post("voice-admissions")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoiceLease })
  redeem(
    @Body() input: RedeemVoicePass,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.redeem(input.pass, code, guest);
  }

  @Post("voice-admissions/heartbeat")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  async touch(
    @Body() input: VoiceConnection,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    await this.voice.heartbeat(input, code, guest);
  }

  @Post("voice-admissions/detach")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  detach(
    @Body() input: VoiceConnection,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.detach(input, code, guest);
  }

  @Post("voice-admissions/resume")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoiceLease })
  resume(
    @Body() input: VoiceLeaseProof,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.resume(input.lease, code, guest);
  }

  @Post("usage")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: UsageReceipt })
  usage(
    @Body() input: VoiceUsage,
    @Headers("x-voice-workload-token") workload = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.settle(input);
  }
}

@ApiTags("internal voice turns")
@ApiHeader({ name: "x-voice-workload-token", required: true })
@ApiHeader({ name: "x-voice-menu-code", required: true })
@ApiHeader({ name: "x-guest-session", required: true })
@UsePipes(validation)
@Controller("internal/voice-turns")
export class VoiceTurnController {
  constructor(private readonly voice: VoiceService) {}

  @Post("begin")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoiceTurnContext })
  begin(
    @Body() input: VoiceTurn,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.beginTurn(input, code, guest);
  }

  @Post("active")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  active(
    @Body() input: VoiceTurn,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.activeTurn(input, code, guest);
  }

  @Post("finish")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  finish(
    @Body() input: FinishVoiceTurn,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.finishTurn(input, code, guest);
  }

  @Post("cancel")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  @ApiNoContentResponse()
  cancel(
    @Body() input: VoiceTurn,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.cancelTurn(input, code, guest);
  }

  @Post("end")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: UsageReceipt })
  end(
    @Body() input: VoiceConnection,
    @Headers("x-voice-workload-token") workload = "",
    @Headers("x-voice-menu-code") code = "",
    @Headers("x-guest-session") guest = "",
  ) {
    requireToken("VOICE_WORKLOAD_TOKEN", workload);
    return this.voice.end(input, code, guest);
  }
}

@ApiTags("voice policy")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@UsePipes(validation)
@Controller("v1/voice-policy")
export class AdminVoicePolicyController {
  constructor(private readonly policies: VoicePolicyStore) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoicePolicy })
  status(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.policies.admin(pool, scope);
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoicePolicy })
  async update(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: UpdateVoicePolicy,
  ) {
    await this.policies.save(pool, scope, input);
    return this.policies.admin(pool, scope);
  }
}

@ApiTags("internal platform voice policy")
@ApiHeader({ name: "x-voice-platform-token", required: true })
@UsePipes(validation)
@Controller("internal/voice-platform")
export class PlatformVoiceController {
  constructor(
    private readonly policies: VoicePolicyStore,
    private readonly identity: IdentityStore,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoicePlatformPolicy })
  async status(@Headers("x-voice-platform-token") token = "") {
    requireToken("VOICE_PLATFORM_TOKEN", token);
    return this.policies.platform(await this.identity.database());
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VoicePlatformPolicy })
  async update(
    @Headers("x-voice-platform-token") token = "",
    @Body() input: VoicePlatformPolicy,
  ) {
    requireToken("VOICE_PLATFORM_TOKEN", token);
    return this.policies.savePlatform(await this.identity.database(), input);
  }
}
