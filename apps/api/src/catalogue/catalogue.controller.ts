import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
  Put,
  UnauthorizedException,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { bearer } from "../identity/bearer";
import { IdentityStore } from "../identity/identity.store";
import {
  ApproveMenu,
  MenuReview,
  OutletDraftResponse,
  SavedDraftResponse,
  UpdateOutletDraft,
} from "./catalogue.dto";
import { CatalogueDraftConflict, CatalogueDraftStore } from "./draft-store";
import { CatalogueInputError } from "./draft";

@ApiTags("catalogue")
@ApiBearerAuth()
@Controller("v1/catalogue/outlet-draft")
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class CatalogueController {
  constructor(private readonly identity: IdentityStore) {}

  private async access(authorization?: string) {
    const scope = await this.identity.resolveSession(bearer(authorization));
    if (!scope) throw new UnauthorizedException("Sign-in is required.");
    return {
      scope,
      store: new CatalogueDraftStore(await this.identity.database()),
    };
  }

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: OutletDraftResponse })
  async read(@Headers("authorization") authorization?: string) {
    const { scope, store } = await this.access(authorization);
    return store.readRestaurant(scope);
  }

  @Get("review")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: MenuReview })
  async review(@Headers("authorization") authorization?: string) {
    const { scope, store } = await this.access(authorization);
    return store.reviewRestaurant(
      scope,
      process.env.MENU_LABELLING_REQUIRED !== "false",
    );
  }

  @Post("review")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: MenuReview })
  async approve(
    @Body() input: ApproveMenu,
    @Headers("authorization") authorization?: string,
  ) {
    const { scope, store } = await this.access(authorization);
    try {
      return await store.approveRestaurant(
        scope,
        input.outletRevision,
        process.env.MENU_LABELLING_REQUIRED !== "false",
      );
    } catch (error) {
      if (error instanceof CatalogueDraftConflict)
        throw new ConflictException(error.message);
      if (error instanceof CatalogueInputError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SavedDraftResponse })
  async save(
    @Body() input: UpdateOutletDraft,
    @Headers("authorization") authorization?: string,
  ) {
    const { scope, store } = await this.access(authorization);
    if (input.masterRevision !== 0) {
      throw new ConflictException("Reload to use the restaurant menu draft.");
    }
    if (Object.keys(input.draft.priceOverrides).length > 0) {
      throw new BadRequestException(
        "Set prices directly on the restaurant menu.",
      );
    }
    try {
      const saved = await store.saveRestaurant(
        scope,
        input.draft,
        input.outletRevision,
      );
      return { outletRevision: saved.revision };
    } catch (error) {
      if (error instanceof CatalogueDraftConflict)
        throw new ConflictException(error.message);
      if (error instanceof CatalogueInputError)
        throw new BadRequestException(error.message);
      throw error;
    }
  }
}
