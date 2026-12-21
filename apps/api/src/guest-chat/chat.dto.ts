import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  Equals,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Length,
} from "class-validator";
import { locales, type Locale } from "../publication/publication.dto";

export class StartGuestSession {
  @ApiProperty({ enum: locales })
  @IsIn(locales)
  locale!: Locale;

  @ApiProperty({ enum: ["v1"] })
  @Equals("v1")
  notice!: "v1";

  @ApiProperty()
  @IsBoolean()
  consent!: boolean;
}

export class GuestSessionStatus {
  @ApiProperty({ enum: locales })
  locale!: Locale;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;

  @ApiProperty()
  consent!: boolean;
}

export class StartedGuestSession {
  @ApiProperty()
  token!: string;

  @ApiPropertyOptional()
  deletionToken?: string;

  @ApiProperty({ type: GuestSessionStatus })
  session!: GuestSessionStatus;
}

export class ChatMessage {
  @ApiPropertyOptional({ enum: locales })
  @IsOptional()
  @IsIn(locales)
  replyLocale?: Locale;

  @ApiProperty({ minLength: 1, maxLength: 500 })
  @IsString()
  @Length(1, 500)
  message!: string;
}

export class ChatReply {
  @ApiProperty()
  reply!: string;

  @ApiPropertyOptional({ type: () => [GuestMenuCard] })
  cards?: GuestMenuCard[];
}

export class GuestMenuCard {
  @ApiProperty()
  dishId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: "integer" })
  quantity!: number;

  @ApiProperty({ type: "integer" })
  unitPricePaise!: number;

  @ApiProperty({ type: "integer" })
  subtotalPaise!: number;

  @ApiPropertyOptional({ type: "string", nullable: true })
  portion?: string | null;

  @ApiPropertyOptional({ type: "string", nullable: true })
  approvedDetail?: string | null;
}
