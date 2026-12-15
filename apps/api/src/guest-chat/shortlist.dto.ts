import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import { dishIdPattern, Option } from "../catalogue/catalogue.dto";
import { locales, type Locale } from "../publication/publication.dto";
import { maxPartySize } from "../recommendations/recommendation.dto";

export class ShortlistExtraInput {
  @ApiProperty()
  @Matches(dishIdPattern)
  extraId!: string;

  @ApiProperty({ type: "integer", minimum: 1, maximum: maxPartySize })
  @IsInt()
  @Min(1)
  @Max(maxPartySize)
  quantity!: number;
}

export class ShortlistItemInput {
  @ApiProperty()
  @Matches(dishIdPattern)
  dishId!: string;

  @ApiProperty({ type: "integer", minimum: 1, maximum: maxPartySize })
  @IsInt()
  @Min(1)
  @Max(maxPartySize)
  quantity!: number;

  @ApiProperty({ type: [ShortlistExtraInput], maxItems: 12 })
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique((entry: ShortlistExtraInput) => entry?.extraId)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ShortlistExtraInput)
  extras!: ShortlistExtraInput[];
}

export class SaveShortlist {
  @ApiProperty({
    type: "integer",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  revision!: number;

  @ApiProperty({ type: [ShortlistItemInput], maxItems: maxPartySize })
  @IsArray()
  @ArrayMaxSize(maxPartySize)
  @ArrayUnique((entry: ShortlistItemInput) => entry?.dishId)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ShortlistItemInput)
  items!: ShortlistItemInput[];

  @ApiProperty()
  @IsBoolean()
  kitchenConfirmation!: boolean;
}

export class ShortlistFeedback {
  @ApiProperty()
  @IsBoolean()
  helpful!: boolean;
}

class QuotedPrice {
  @ApiProperty({ type: "string", nullable: true })
  name!: string | null;

  @ApiProperty({ type: "integer" })
  quantity!: number;

  @ApiProperty({ type: "integer", nullable: true })
  unitPricePaise!: number | null;

  @ApiProperty({ type: "integer", nullable: true })
  subtotalPaise!: number | null;

  @ApiProperty()
  available!: boolean;

  @ApiProperty()
  priceChanged!: boolean;
}

export class QuotedExtra extends QuotedPrice {
  @ApiProperty()
  extraId!: string;
}

export class QuotedDish extends QuotedPrice {
  @ApiProperty()
  dishId!: string;

  @ApiProperty({ type: [String] })
  includedSides!: string[];

  @ApiProperty({ type: [QuotedExtra] })
  extras!: QuotedExtra[];
}

export class WaiterShortlist {
  @ApiProperty({ enum: locales })
  locale!: Locale;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;

  @ApiProperty({ type: "integer" })
  menuVersion!: number;

  @ApiProperty({ type: [QuotedDish] })
  items!: QuotedDish[];

  @ApiProperty({
    type: "integer",
    nullable: true,
    description:
      "Subtotal of available dishes and paid extras at listed menu prices, in INR paise.",
  })
  subtotalPaise!: number | null;

  @ApiProperty()
  kitchenConfirmation!: boolean;
}

export class ShortlistChoice {
  @ApiProperty()
  dishId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: "integer" })
  pricePaise!: number;

  @ApiProperty({ type: [Option] })
  paidExtras!: Option[];
}

export class GuestShortlist extends WaiterShortlist {
  @ApiProperty({ type: "integer" })
  revision!: number;

  @ApiProperty()
  canShareKitchenConfirmation!: boolean;

  @ApiProperty({ type: "boolean", nullable: true })
  feedback!: boolean | null;

  @ApiProperty({ type: [ShortlistChoice] })
  choices!: ShortlistChoice[];

  @ApiProperty({ type: [String] })
  pairingDishIds!: string[];
}
