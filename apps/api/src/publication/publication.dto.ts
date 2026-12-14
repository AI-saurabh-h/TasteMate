import { AvailabilityOverlay } from "../availability/availability.dto";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import { GuestDish } from "../catalogue/catalogue.dto";

export const locales = ["en", "hi", "mr"] as const;
export type Locale = (typeof locales)[number];

export class LocalizedName {
  @ApiProperty()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  dishId!: string;

  @ApiProperty({ maxLength: 120 })
  @Matches(/^(?=.*\S)[^\r\n]{1,120}$/u)
  name!: string;
}

export class LocaleDraft {
  @ApiProperty({ enum: locales })
  @IsIn(locales)
  locale!: Locale;

  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  revision!: number;

  @ApiProperty({ type: "integer", minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  draftRevision!: number;
}

export class SaveLocale extends LocaleDraft {
  @ApiProperty({ type: [LocalizedName] })
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => LocalizedName)
  names!: LocalizedName[];
}

export class LocaleStatus extends SaveLocale {
  @ApiProperty()
  approved!: boolean;
}

export class PublishMenu {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  currentVersion!: number;

  @ApiProperty({ type: "integer", minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  draftRevision!: number;

  @ApiProperty({ type: [LocaleDraft] })
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => LocaleDraft)
  approvedLocales!: LocaleDraft[];
}

export class RestoreMenu {
  @ApiProperty({ type: "integer", minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  currentVersion!: number;

  @ApiProperty({ type: "integer", minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  version!: number;
}

export class MenuVersion {
  @ApiProperty({ type: "integer" })
  version!: number;

  @ApiProperty({ type: "integer" })
  draftRevision!: number;

  @ApiProperty({ type: "integer", nullable: true })
  restoredFrom!: number | null;

  @ApiProperty({ format: "date-time" })
  publishedAt!: string;
}

export class PublicationStatus {
  @ApiProperty({ type: "integer" })
  draftRevision!: number;

  @ApiProperty({ type: "integer" })
  currentVersion!: number;

  @ApiProperty({ type: [MenuVersion] })
  history!: MenuVersion[];

  @ApiProperty({ type: [LocaleStatus] })
  locales!: LocaleStatus[];
}

export class PublishedAsset {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  dishId!: string;

  @ApiProperty({ enum: ["photo", "video"] })
  kind!: "photo" | "video";

  @ApiProperty()
  altText!: string;
}

export class PublishedMenu {
  @ApiPropertyOptional({ type: AvailabilityOverlay })
  availability?: AvailabilityOverlay;

  @ApiProperty({ type: "integer" })
  version!: number;

  @ApiPropertyOptional({ enum: locales })
  locale?: Locale;

  @ApiProperty({ type: [GuestDish] })
  dishes!: GuestDish[];

  @ApiProperty({ type: [PublishedAsset] })
  media!: PublishedAsset[];
}
