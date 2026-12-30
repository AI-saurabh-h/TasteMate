import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import {
  additionalDiets,
  dishIdPattern,
  factTextPattern,
  GuestDish,
} from "../catalogue/catalogue.dto";
import { qrCodePattern } from "../qr-menu/qr.dto";

export const maxPartySize = 24;
const modes = ["required", "preferred"] as const;
const diets = ["veg", "non-veg", "egg", ...additionalDiets] as const;
const tastes = [
  "sweetness",
  "sourness",
  "bitterness",
  "saltiness",
  "umami",
  "heat",
] as const;
const facts = [
  "ingredient",
  "excludedIngredient",
  "texture",
  "gravy",
  "aroma",
  "colour",
  "temperature",
  "prepStyle",
  "includedSide",
  "preference",
  "occasion",
] as const;

class Preference {
  @ApiProperty({ enum: modes })
  @IsIn(modes)
  mode!: (typeof modes)[number];
}

export class TastePreference extends Preference {
  @ApiProperty({ enum: tastes })
  @IsIn(tastes)
  field!: (typeof tastes)[number];

  @ApiProperty({ type: "integer", minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  min!: number;

  @ApiProperty({ type: "integer", minimum: 1, maximum: 10 })
  @IsInt()
  @Min(1)
  @Max(10)
  max!: number;
}

export class FactPreference extends Preference {
  @ApiProperty({ enum: facts })
  @IsIn(facts)
  field!: (typeof facts)[number];

  @ApiProperty({ maxLength: 80 })
  @Matches(factTextPattern)
  value!: string;

  @ApiPropertyOptional({
    maxLength: 80,
    description: "Only for component-specific texture.",
  })
  @IsOptional()
  @Matches(factTextPattern)
  component?: string;
}

export class Requirements {
  @ApiPropertyOptional({ enum: diets })
  @IsOptional()
  @IsIn(diets)
  diet?: (typeof diets)[number];

  @ApiPropertyOptional({ type: [TastePreference], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TastePreference)
  tastes?: TastePreference[];

  @ApiPropertyOptional({ type: [FactPreference], maxItems: 18 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(18)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => FactPreference)
  facts?: FactPreference[];
}

export class DinerGroup extends Requirements {
  @ApiProperty()
  @Matches(dishIdPattern)
  id!: string;

  @ApiProperty({ type: "integer", minimum: 1, maximum: maxPartySize })
  @IsInt()
  @Min(1)
  @Max(maxPartySize)
  size!: number;
}

export class RecommendationIntent extends Requirements {
  @ApiProperty({ type: [DinerGroup], minItems: 1, maxItems: maxPartySize })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(maxPartySize)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => DinerGroup)
  groups!: DinerGroup[];

  @ApiPropertyOptional({
    type: "integer",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  budgetPaise?: number;

  @ApiPropertyOptional({
    type: "integer",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
    description: "Reject dishes that cost less than this for one portion.",
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  minPricePaise?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireFullPortions?: boolean;

  @ApiPropertyOptional({
    description:
      "Prefer restaurant-labelled lighter dishes or lower listed calories per serving.",
  })
  @IsOptional()
  @IsBoolean()
  preferLight?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  preferFilling?: boolean;

  @ApiPropertyOptional({ type: [String], maxItems: 40 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @Matches(dishIdPattern, { each: true })
  excludeDishIds?: string[];

  @ApiPropertyOptional({
    type: [String],
    maxItems: 12,
    description:
      "Reject dishes that list any of these, or that have no ingredients listed. This is a preference and never confirms allergy safety.",
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(factTextPattern, { each: true })
  excludedIngredients?: string[];

  @ApiProperty({
    description: "True for an allergy or other food safety handoff.",
  })
  @IsBoolean()
  staffHandoff!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(dishIdPattern)
  pairWithDishId?: string;
}

export class CandidateRequest {
  @ApiProperty({ minLength: 16, maxLength: 16 })
  @Matches(qrCodePattern)
  qrCode!: string;

  @ApiProperty({ format: "uuid" })
  @IsUUID("4")
  turnId!: string;

  @ApiProperty({ type: RecommendationIntent })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => RecommendationIntent)
  intent!: RecommendationIntent;
}

class MenuRevisions {
  @ApiProperty({ type: "integer", minimum: 1 })
  menuVersion!: number;

  @ApiProperty()
  availabilityRevision!: string;
}

export class CandidateDish extends GuestDish {
  @ApiProperty({ type: "integer" })
  suggestedQuantity!: number;

  @ApiProperty({ type: "integer" })
  suggestedSubtotalPaise!: number;

  @ApiProperty()
  coversGroup!: boolean;

  @ApiProperty()
  approvedPairing!: boolean;
}

export class CandidateGroup {
  @ApiProperty({
    type: "string",
    nullable: true,
    description: "Null for dishes shared by all groups.",
  })
  groupId!: string | null;

  @ApiProperty({ type: [CandidateDish] })
  dishes!: CandidateDish[];
}

export const pricingBasis = {
  currency: "INR",
  priceBasis: "listed_menu_prices",
} as const;

class RecommendationPricing extends MenuRevisions {
  @ApiProperty({ enum: [pricingBasis.currency] })
  currency!: typeof pricingBasis.currency;

  @ApiProperty({ enum: [pricingBasis.priceBasis] })
  priceBasis!: typeof pricingBasis.priceBasis;
}

export class Candidates extends RecommendationPricing {
  @ApiProperty({ enum: ["ready", "no_match", "staff_handoff"] })
  status!: "ready" | "no_match" | "staff_handoff";

  @ApiProperty({ type: [CandidateGroup] })
  groups!: CandidateGroup[];
}

export class Selection {
  @ApiProperty()
  @Matches(dishIdPattern)
  dishId!: string;

  @ApiProperty({
    type: "string",
    nullable: true,
    description: "Null to share across all groups.",
  })
  @ValidateIf((line: Selection) => line.groupId !== null)
  @Matches(dishIdPattern)
  groupId!: string | null;

  @ApiProperty({ type: "integer", minimum: 1, maximum: maxPartySize })
  @IsInt()
  @Min(1)
  @Max(maxPartySize)
  quantity!: number;
}

export class CheckRequest extends CandidateRequest {
  @ApiProperty({ type: "integer", minimum: 1, maximum: 2147483647 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  menuVersion!: number;

  @ApiProperty()
  @Matches(/^[a-f0-9]{64}$/)
  availabilityRevision!: string;

  @ApiProperty({ type: [Selection], minItems: 1, maxItems: maxPartySize })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(maxPartySize)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => Selection)
  selection!: Selection[];
}

export class CheckedLine extends Selection {
  @ApiProperty({ type: GuestDish })
  dish!: GuestDish;

  @ApiProperty({ type: "integer" })
  subtotalPaise!: number;

  @ApiPropertyOptional({ enum: ["light_meal", "listed_calories"] })
  lightPreferenceBasis?: "light_meal" | "listed_calories";
}

export class CheckedRecommendation extends RecommendationPricing {
  @ApiProperty({
    enum: [
      "verified",
      "staff_handoff",
      "menu_changed",
      "availability_changed",
      "ineligible",
      "over_budget",
      "unverified_portions",
    ],
  })
  status!:
    | "verified"
    | "staff_handoff"
    | "menu_changed"
    | "availability_changed"
    | "ineligible"
    | "over_budget"
    | "unverified_portions";

  @ApiProperty({ type: [CheckedLine] })
  lines!: CheckedLine[];

  @ApiProperty({ type: [String] })
  invalidatedDishIds!: string[];

  @ApiProperty({ type: "integer", nullable: true })
  subtotalPaise!: number | null;

  @ApiProperty()
  coversParty!: boolean;
}
