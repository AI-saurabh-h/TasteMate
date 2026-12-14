import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";

export type ImportFormat = "csv" | "pdf" | "photo";
export type ImportState =
  "queued" | "processing" | "ready" | "failed" | "applied";

export class ImportSuggestion {
  @ApiProperty({ type: "integer" })
  row!: number;

  @ApiProperty()
  source!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: "integer", nullable: true })
  pricePaise!: number | null;

  @ApiProperty({ type: "string", nullable: true })
  externalId!: string | null;

  @ApiProperty({ enum: ["low", "medium", "high"] })
  confidence!: "low" | "medium" | "high";

  @ApiProperty({ type: [String] })
  errors!: string[];
}

export class MenuImport {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ enum: ["csv", "pdf", "photo"] })
  format!: ImportFormat;

  @ApiProperty({ enum: ["queued", "processing", "ready", "failed", "applied"] })
  state!: ImportState;

  @ApiProperty({ type: [ImportSuggestion] })
  rows!: ImportSuggestion[];

  @ApiPropertyOptional()
  message?: string;
}

export class ImportStatus {
  @ApiProperty({ type: MenuImport, nullable: true })
  current!: MenuImport | null;

  @ApiProperty({ type: "integer", minimum: 0 })
  outletRevision!: number;
}

class CorrectedRow {
  @ApiProperty({ type: "integer", minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  row!: number;

  @ApiProperty({ maxLength: 120 })
  @Matches(/^(?=.*\S)[^\r\n]{1,120}$/u)
  name!: string;

  @ApiProperty({ type: "integer", minimum: 0, maximum: 10000000 })
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  pricePaise!: number;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/)
  externalId?: string;
}

export class ApplyImport {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  outletRevision!: number;

  @ApiProperty({ type: [CorrectedRow] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CorrectedRow)
  rows!: CorrectedRow[];
}
