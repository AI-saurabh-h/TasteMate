import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  Put,
  UnauthorizedException,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { bearer } from "../identity/bearer";
import { IdentityStore } from "../identity/identity.store";
import {
  OutletDraftResponse,
  SavedDraftResponse,
  UpdateOutletDraft,
  validateOverrides,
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
    return store.preview(scope);
  }

  @Put()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SavedDraftResponse })
  async save(
    @Body() input: UpdateOutletDraft,
    @Headers("authorization") authorization?: string,
  ) {
    const { scope, store } = await this.access(authorization);
    validateOverrides(input.draft.priceOverrides);
    try {
      const saved = await store.save(
        scope,
        input.draft,
        input.outletRevision,
        input.masterRevision,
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
