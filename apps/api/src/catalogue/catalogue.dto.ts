import { BadRequestException } from "@nestjs/common";
import { ApiProperty, ApiPropertyOptional, OmitType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsObject,
  IsOptional,
  IsIn,
  IsString,
  MaxLength,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";

class Label {
  @ApiProperty()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  id!: string;

  @ApiProperty()
  @Matches(/^(?=.*\S)[^\r\n]{1,120}$/u)
  name!: string;
}

class Option extends Label {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  pricePaise!: number;
}

export class DishProfile {
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  ingredients?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  portion?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  texture?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  gravy?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  aroma?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  colour?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  temperature?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  prepStyle?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  accompaniments?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  occasion?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  allergens?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  servingSize?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  servingUnit?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  source?: string;

  @ApiPropertyOptional({
    oneOf: [
      { type: "integer", minimum: 1, maximum: 10 },
      { type: "string", enum: ["na"] },
    ],
  })
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "na"])
  sweetness?: number | "na";

  @ApiPropertyOptional({
    oneOf: [
      { type: "integer", minimum: 1, maximum: 10 },
      { type: "string", enum: ["na"] },
    ],
  })
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "na"])
  sourness?: number | "na";

  @ApiPropertyOptional({
    oneOf: [
      { type: "integer", minimum: 1, maximum: 10 },
      { type: "string", enum: ["na"] },
    ],
  })
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "na"])
  bitterness?: number | "na";

  @ApiPropertyOptional({
    oneOf: [
      { type: "integer", minimum: 1, maximum: 10 },
      { type: "string", enum: ["na"] },
    ],
  })
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "na"])
  saltiness?: number | "na";

  @ApiPropertyOptional({
    oneOf: [
      { type: "integer", minimum: 1, maximum: 10 },
      { type: "string", enum: ["na"] },
    ],
  })
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "na"])
  umami?: number | "na";

  @ApiPropertyOptional({
    oneOf: [
      { type: "integer", minimum: 1, maximum: 10 },
      { type: "string", enum: ["na"] },
    ],
  })
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "na"])
  heat?: number | "na";

  @ApiPropertyOptional({ enum: ["veg", "non-veg", "egg"] })
  @IsOptional()
  @IsIn(["veg", "non-veg", "egg"])
  diet?: "veg" | "non-veg" | "egg";

  @ApiPropertyOptional({ minimum: 0, maximum: 100000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  calories?: number;
}

class Dish extends Label {
  @ApiPropertyOptional({ type: DishProfile })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DishProfile)
  profile?: DishProfile;

  @ApiProperty()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  categoryId!: string;

  @ApiProperty({ type: [Option] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => Option)
  variants!: Option[];

  @ApiProperty({ type: [Option] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => Option)
  addOns!: Option[];
}

class Draft {
  @ApiProperty({ type: [Label] })
  @IsArray()
  @ArrayMaxSize(150)
  @ValidateNested({ each: true })
  @Type(() => Label)
  categories!: Label[];

  @ApiProperty({ type: [Dish] })
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => Dish)
  dishes!: Dish[];

  @ApiProperty({
    type: "object",
    additionalProperties: { type: "integer", minimum: 0 },
  })
  @IsObject()
  priceOverrides!: Record<string, number>;
}

export class UpdateOutletDraft {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  outletRevision!: number;

  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  masterRevision!: number;

  @ApiProperty({ type: Draft })
  @IsObject()
  @ValidateNested()
  @Type(() => Draft)
  draft!: Draft;
}

class EffectiveOption extends Option {
  @ApiProperty({ enum: ["master", "outlet-override", "outlet-local"] })
  priceSource!: "master" | "outlet-override" | "outlet-local";
}

class EffectiveDish extends Label {
  @ApiProperty()
  categoryId!: string;

  @ApiProperty({ type: [EffectiveOption] })
  variants!: EffectiveOption[];

  @ApiProperty({ type: [EffectiveOption] })
  addOns!: EffectiveOption[];
}

class GuestDishProfile extends OmitType(DishProfile, [
  "source",
  "diet",
] as const) {
  @ApiPropertyOptional({ enum: ["veg", "non-veg"] })
  menuMark?: "veg" | "non-veg";

  @ApiPropertyOptional()
  containsEgg?: boolean;
}

export class GuestDish {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: "integer", minimum: 0 })
  pricePaise!: number;

  @ApiProperty({ type: GuestDishProfile })
  profile!: GuestDishProfile;
}

export class MenuReview {
  @ApiProperty({ type: "integer", minimum: 0 })
  outletRevision!: number;

  @ApiProperty()
  approved!: boolean;

  @ApiProperty()
  readyToPublish!: boolean;

  @ApiProperty({ type: [String] })
  blockers!: string[];

  @ApiProperty({ type: [GuestDish] })
  preview!: GuestDish[];
}

export class ApproveMenu {
  @ApiProperty({ type: "integer", minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  outletRevision!: number;
}

export class OutletDraftResponse extends UpdateOutletDraft {
  @ApiProperty({ type: Draft })
  master!: Draft;

  @ApiProperty({ type: [Label] })
  categories!: Label[];

  @ApiProperty({ type: [EffectiveDish] })
  dishes!: EffectiveDish[];
}

export class SavedDraftResponse {
  @ApiProperty({ type: "integer" })
  outletRevision!: number;
}

export function validateOverrides(overrides: Record<string, number>) {
  for (const [id, price] of Object.entries(overrides)) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id) ||
      !Number.isSafeInteger(price) ||
      price < 0
    ) {
      throw new BadRequestException(
        "Override prices must be nonnegative integer paise.",
      );
    }
  }
}
