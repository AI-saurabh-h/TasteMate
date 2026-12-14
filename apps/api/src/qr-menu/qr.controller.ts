import { AvailabilityOverlay } from "../availability/availability.dto";
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { IdentityStore } from "../identity/identity.store";
import {
  type OutletRequest,
  OutletSessionGuard,
} from "../identity/outlet-session.guard";
import { locales } from "../publication/publication.dto";
import { GuestQrMenu, IssueMenuQr, MenuQr, MenuQrStatus } from "./qr.dto";
import { QrService } from "./qr.service";

@ApiTags("menu QR")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Controller("v1/menu-qr")
export class AdminQrController {
  constructor(private readonly service: QrService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: MenuQrStatus })
  status(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.service.status(pool, scope);
  }

  @Post()
  @HttpCode(200)
  @ApiOkResponse({ type: MenuQr })
  issue(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: IssueMenuQr,
  ) {
    return this.service.rotate(pool, scope, input.currentCode);
  }
}

@ApiTags("guest QR menu")
@Controller("v1/public/qr")
export class GuestQrController {
  constructor(
    private readonly service: QrService,
    private readonly identity: IdentityStore,
  ) {}

  @Get(":code")
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "locale", enum: locales, required: false })
  @ApiOkResponse({ type: GuestQrMenu })
  async menu(@Param("code") code: string, @Query("locale") language?: string) {
    const locale = locales.find((option) => option === language) ?? "en";
    return this.service.read(await this.identity.database(), code, locale);
  }

  @Get(":code/availability")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: AvailabilityOverlay })
  async availability(@Param("code") code: string) {
    return this.service.availability(await this.identity.database(), code);
  }

  @Get(":code/media/:id/:part")
  @Header("Cache-Control", "no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @ApiOkResponse({
    content: {
      "image/webp": { schema: { type: "string", format: "binary" } },
      "video/mp4": { schema: { type: "string", format: "binary" } },
    },
  })
  async media(
    @Param("code") code: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("part") part: string,
  ) {
    const { data, type } = await this.service.asset(
      await this.identity.database(),
      code,
      id,
      part,
    );
    return new StreamableFile(data, { type, length: data.length });
  }
}
