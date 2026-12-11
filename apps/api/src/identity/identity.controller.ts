import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProperty,
  ApiTags,
} from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";
import { IdentityStore } from "./identity.store";

class SignInRequest {
  @ApiProperty({ minLength: 3, maxLength: 64 })
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/)
  username!: string;

  @ApiProperty({ minLength: 1, maxLength: 256, writeOnly: true })
  @IsString()
  @Length(1, 256)
  password!: string;
}

class SignInResponse {
  @ApiProperty()
  token!: string;

  @ApiProperty()
  expiresIn!: number;
}

class OutletResponse {
  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiProperty({ format: "uuid" })
  outletId!: string;

  @ApiProperty()
  outletName!: string;
}

function bearer(authorization?: string): string {
  const match = /^Bearer (tm_admin_[A-Za-z0-9_-]{43})$/i.exec(
    authorization ?? "",
  );
  if (!match) throw new UnauthorizedException("Sign-in is required.");
  return match[1];
}

@ApiTags("identity")
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller("v1/identity")
export class IdentityController {
  constructor(private readonly store: IdentityStore) {}

  @Post("login")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SignInResponse })
  @HttpCode(200)
  async login(@Body() input: SignInRequest) {
    const session = await this.store.signIn(
      input.username.toLowerCase(),
      input.password,
    );
    if (!session)
      throw new UnauthorizedException("Invalid login ID or password.");
    return session;
  }

  @Get("scope")
  @Header("Cache-Control", "no-store")
  @ApiBearerAuth()
  @ApiOkResponse({ type: OutletResponse })
  async scope(@Headers("authorization") authorization?: string) {
    const scope = await this.store.resolveSession(bearer(authorization));
    if (!scope) throw new UnauthorizedException("Sign-in is required.");
    return {
      tenantId: scope.tenantId,
      outletId: scope.outletId,
      outletName: scope.outletName,
    };
  }

  @Post("logout")
  @ApiBearerAuth()
  @HttpCode(204)
  async logout(@Headers("authorization") authorization?: string) {
    await this.store.signOut(bearer(authorization));
  }
}
