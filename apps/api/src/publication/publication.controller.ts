import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  Query,
  Req,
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
import {
  LocaleDraft,
  locales,
  LocaleStatus,
  MenuVersion,
  PublicationStatus,
  PublishedMenu,
  PublishMenu,
  RestoreMenu,
  SaveLocale,
} from "./publication.dto";
import { PublicationService } from "./publication.service";

@ApiTags("menu publication")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Controller("v1/menu-publication")
export class PublicationController {
  constructor(private readonly publication: PublicationService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: PublicationStatus })
  status(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.publication.status(pool, scope);
  }

  @Get("published")
  @Header("Cache-Control", "private, no-store")
  @ApiQuery({ name: "locale", enum: locales, required: false })
  @ApiOkResponse({ type: PublishedMenu })
  published(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Query("locale") locale?: string,
  ) {
    return this.publication.publishedForOutlet(
      pool,
      scope,
      locales.find((candidate) => candidate === locale),
    );
  }

  @Put("locale")
  @ApiOkResponse({ type: LocaleStatus })
  saveLocale(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: SaveLocale,
  ) {
    return this.publication.saveLocale(pool, scope, input);
  }

  @Post("locale/approve")
  @HttpCode(200)
  @ApiOkResponse({ type: LocaleStatus })
  approveLocale(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: LocaleDraft,
  ) {
    return this.publication.approveLocale(pool, scope, input);
  }

  @Post()
  @HttpCode(200)
  @ApiOkResponse({ type: MenuVersion })
  publish(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: PublishMenu,
  ) {
    return this.publication.publish(pool, scope, input);
  }

  @Post("restore")
  @HttpCode(200)
  @ApiOkResponse({ type: MenuVersion })
  restore(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: RestoreMenu,
  ) {
    return this.publication.restore(pool, scope, input);
  }
}

@ApiTags("published menu")
@Controller("v1/public/menu")
export class PublishedMenuController {
  constructor(
    private readonly publication: PublicationService,
    private readonly identity: IdentityStore,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "locale", enum: locales, required: false })
  @ApiOkResponse({ type: PublishedMenu })
  async read(@Query("locale") locale?: string) {
    const requested = locales.find((candidate) => candidate === locale);
    return this.publication.publicMenu(
      await this.identity.database(),
      requested,
    );
  }
}
