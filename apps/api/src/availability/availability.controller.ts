import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  Put,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import {
  type OutletRequest,
  OutletSessionGuard,
} from "../identity/outlet-session.guard";
import {
  SavedAvailability,
  StaffAvailability,
  UpdateDishAvailability,
} from "./availability.dto";
import { AvailabilityService } from "./availability.service";

@ApiTags("menu availability")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Controller("v1/menu-availability")
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: StaffAvailability })
  read(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.availability.read(pool, scope);
  }

  @Put(":dishId")
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: SavedAvailability })
  async update(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("dishId") dishId: string,
    @Body() input: UpdateDishAvailability,
  ) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(dishId))
      throw new BadRequestException("Invalid dish ID.");
    const { revision } = await this.availability.update(
      pool,
      scope,
      dishId,
      input,
    );
    return { revision };
  }
}
