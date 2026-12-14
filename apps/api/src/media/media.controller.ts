import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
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
  ApiProperty,
  ApiTags,
} from "@nestjs/swagger";
import { Matches } from "class-validator";
import { mediaLimit } from "./media-processing";
import { MediaService } from "./media.service";
import {
  type OutletRequest,
  OutletSessionGuard,
} from "../identity/outlet-session.guard";

class MediaUpload {
  @ApiProperty()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  dishId!: string;

  @ApiProperty({ minLength: 1, maxLength: 160 })
  @Matches(/^(?=.*\S)[^\r\n]{1,160}$/u)
  altText!: string;
}

class MediaAsset {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  dishId!: string;

  @ApiProperty({ enum: ["photo", "video"] })
  kind!: "photo" | "video";

  @ApiProperty()
  altText!: string;

  @ApiProperty()
  approved!: boolean;
}

@ApiTags("dish media")
@ApiBearerAuth()
@Controller("v1/dish-media")
@UseGuards(OutletSessionGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class MediaController {
  constructor(private readonly service: MediaService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: [MediaAsset] })
  list(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.service.list(pool, scope);
  }

  @Post()
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: mediaLimit, files: 1, fields: 2, fieldSize: 512 },
    }),
  )
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["dishId", "altText", "file"],
      properties: {
        dishId: { type: "string" },
        altText: { type: "string", maxLength: 160 },
        file: { type: "string", format: "binary" },
      },
    },
  })
  @ApiCreatedResponse({ type: MediaAsset })
  upload(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Body() input: MediaUpload,
    @UploadedFile() file?: { buffer?: Buffer },
  ) {
    if (!file?.buffer?.length)
      throw new BadRequestException("Choose a photo or short video.");
    return this.service.upload(
      pool,
      scope,
      input.dishId,
      input.altText.trim(),
      file.buffer,
    );
  }

  @Post(":id/approve")
  @HttpCode(200)
  @ApiOkResponse({ type: MediaAsset })
  approve(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.service.approve(pool, scope, id);
  }

  @Delete(":id")
  @HttpCode(204)
  remove(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.service.remove(pool, scope, id);
  }

  @Get(":id/:part")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @ApiOkResponse({
    content: {
      "image/webp": { schema: { type: "string", format: "binary" } },
      "video/mp4": { schema: { type: "string", format: "binary" } },
    },
  })
  async rendition(
    @Req() { outletAccess: { pool, scope } }: OutletRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("part") part: string,
    @Query("view") view?: string,
  ) {
    if (part !== "display" && part !== "poster")
      throw new BadRequestException("Choose a display image or poster.");
    const { data, type } = await this.service.rendition(
      pool,
      scope,
      id,
      part,
      view === "approved",
    );
    return new StreamableFile(data, { type, length: data.length });
  }
}
