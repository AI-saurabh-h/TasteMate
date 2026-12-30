import { BadRequestException } from "@nestjs/common";
import { ApiProperty, ApiPropertyOptional, OmitType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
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

export const dishIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
export const factTextPattern = /^(?=.*\S)[^\r\n]{1,80}$/u;
export const additionalDiets = ["vegan", "jain"] as const;

export class ComponentTexture {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @Matches(factTextPattern)
  component?: string;

  @ApiProperty({ maxLength: 80 })
  @Matches(factTextPattern)
  texture!: string;
}

export class DemoDetails {
  @ApiProperty({ type: "integer", minimum: 1, maximum: 90 })
  @IsInt()
  @Min(1)
  @Max(90)
  minutes!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 50 })
  @IsInt()
  @Min(1)
  @Max(50)
  ratingTenths!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  richness!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  oiliness!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  moisture!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  crunch!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 20 })
  @IsInt()
  @Min(1)
  @Max(20)
  imageIndex!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  proteinGrams!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 200 })
  @IsInt()
  @Min(1)
  @Max(200)
  carbGrams!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  fatGrams!: number;
  @ApiProperty({ maxLength: 180 })
  @Matches(/^(?=.*\S)[^\r\n]{1,180}$/u)
  finish!: string;
  @ApiProperty({ maxLength: 180 })
  @Matches(/^(?=.*\S)[^\r\n]{1,180}$/u)
  special!: string;
  @ApiProperty({ maxLength: 180 })
  @Matches(/^(?=.*\S)[^\r\n]{1,180}$/u)
  adjustment!: string;
  @ApiProperty({ maxLength: 180 })
  @Matches(/^(?=.*\S)[^\r\n]{1,180}$/u)
  dietary!: string;
  @ApiProperty({ maxLength: 180 })
  @Matches(/^(?=.*\S)[^\r\n]{1,180}$/u)
  holding!: string;
  @ApiProperty({ type: [String], maxItems: 12 })
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(factTextPattern, { each: true })
  tags!: string[];
}
export class IngredientLink {
  @ApiProperty({ description: "An ingredient exactly as the dish lists it." })
  @Matches(factTextPattern)
  listed!: string;

  @ApiProperty({ description: "Its id in the shared ingredient vocabulary." })
  @Matches(dishIdPattern)
  ingredientId!: string;
}

export class RecommendationFacts {
  @ApiPropertyOptional({ type: DemoDetails })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DemoDetails)
  demo?: DemoDetails;

  @ApiPropertyOptional({ type: [String], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(factTextPattern, { each: true })
  aliases?: string[];

  @ApiPropertyOptional({ type: "integer", minimum: 1, maximum: 24 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  serves?: number;

  @ApiPropertyOptional({ enum: additionalDiets, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsIn(additionalDiets, { each: true })
  diets?: (typeof additionalDiets)[number][];

  @ApiPropertyOptional({ type: [String], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(factTextPattern, { each: true })
  excludedIngredients?: string[];

  @ApiPropertyOptional({
    type: [IngredientLink],
    maxItems: 40,
    description: "Manager-approved matches to the shared vocabulary.",
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ArrayUnique((link: IngredientLink) => link?.listed)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => IngredientLink)
  ingredientLinks?: IngredientLink[];

  @ApiPropertyOptional({
    description: "The kitchen confirms that no ingredient is missing.",
  })
  @IsOptional()
  @IsBoolean()
  ingredientsComplete?: boolean;

  @ApiPropertyOptional({ type: [String], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(factTextPattern, { each: true })
  includedSides?: string[];

  @ApiPropertyOptional({ type: [ComponentTexture], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => ComponentTexture)
  textures?: ComponentTexture[];

  @ApiPropertyOptional({ type: [String], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @Matches(dishIdPattern, { each: true })
  pairingDishIds?: string[];
}

class Label {
  @ApiProperty()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  id!: string;

  @ApiProperty()
  @Matches(/^(?=.*\S)[^\r\n]{1,120}$/u)
  name!: string;
}

export class Option extends Label {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  pricePaise!: number;
}

export class DishProfile {
  @ApiPropertyOptional({ type: [Option], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique((option: Option) => option?.id)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => Option)
  paidExtras?: Option[];

  @ApiPropertyOptional({ type: RecommendationFacts })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => RecommendationFacts)
  recommendation?: RecommendationFacts;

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

export class DishNames {
  @ApiPropertyOptional()
  en?: string;

  @ApiPropertyOptional()
  hi?: string;

  @ApiPropertyOptional()
  mr?: string;
}

export class GuestDish {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({
    type: DishNames,
    description: "The menu name and its approved translations.",
  })
  names?: DishNames;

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
