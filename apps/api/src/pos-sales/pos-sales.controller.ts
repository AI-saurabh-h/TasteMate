import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import {
  OutletSessionGuard,
  type OutletRequest,
} from "../identity/outlet-session.guard";
import { posUploadLimit } from "./pos-csv";
import {
  PosSalesReport,
  SalesImport,
  SalesPeriod,
  SavePosMapping,
} from "./pos-sales.dto";
import { PosSalesService } from "./pos-sales.service";

@ApiTags("POS sales")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  }),
)
@Controller("v1/pos-sales")
export class PosSalesController {
  constructor(private readonly sales: PosSalesService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: PosSalesReport })
  report(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Query() period: SalesPeriod,
  ) {
    return this.sales.report(pool, scope, period);
  }

  @Post("imports")
  @Header("Cache-Control", "private, no-store")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { files: 1, fields: 0, fileSize: posUploadLimit },
    }),
  )
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string", format: "binary" } },
    },
  })
  @ApiCreatedResponse({ type: SalesImport })
  upload(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @UploadedFile() file?: { buffer: Buffer; originalname: string },
  ) {
    if (!file?.buffer.length)
      throw new BadRequestException("Choose a sales CSV.");
    return this.sales.upload(pool, scope, file.buffer, file.originalname);
  }

  @Post("imports/:id/retry")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: SalesImport })
  retry(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.sales.retry(pool, scope, id);
  }

  @Put("mapping")
  @HttpCode(204)
  @ApiNoContentResponse()
  map(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: SavePosMapping,
  ) {
    return this.sales.map(pool, scope, input);
  }
}
