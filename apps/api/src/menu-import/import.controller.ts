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
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import {
  type OutletRequest,
  OutletSessionGuard,
} from "../identity/outlet-session.guard";
import { ApplyImport, ImportStatus, MenuImport } from "./import.dto";
import { importLimit, MenuImportService } from "./import.service";

@ApiTags("menu import")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Controller("v1/menu-imports")
export class MenuImportController {
  constructor(private readonly imports: MenuImportService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: ImportStatus })
  status(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.imports.status(pool, scope);
  }

  @Post()
  @Header("Cache-Control", "private, no-store")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { files: 1, fields: 0, fileSize: importLimit },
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
  @ApiCreatedResponse({ type: MenuImport })
  upload(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @UploadedFile() file?: { buffer: Buffer; originalname: string },
  ) {
    if (!file?.buffer.length)
      throw new BadRequestException("Choose a menu file.");
    return this.imports.upload(pool, scope, file.buffer, file.originalname);
  }

  @Post(":id/retry")
  @Header("Cache-Control", "private, no-store")
  @HttpCode(200)
  @ApiOkResponse({ type: MenuImport })
  retry(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.imports.retry(pool, scope, id);
  }

  @Post(":id/apply")
  @Header("Cache-Control", "private, no-store")
  @HttpCode(200)
  @ApiOkResponse({ type: MenuImport })
  apply(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: ApplyImport,
  ) {
    return this.imports.apply(pool, scope, id, input);
  }
}
