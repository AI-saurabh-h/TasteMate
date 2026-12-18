import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, Matches, ValidateIf } from "class-validator";
import { posKey } from "./pos-csv";

export class SalesPeriod {
  @ApiPropertyOptional({ format: "date" })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ format: "date" })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class SavePosMapping {
  @ApiProperty()
  @Matches(posKey)
  posItemId!: string;

  @ApiProperty({ type: "string", nullable: true })
  @ValidateIf((input: SavePosMapping) => input.dishId !== null)
  @Matches(posKey)
  dishId!: string | null;
}

export class SalesImport {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ enum: ["queued", "applied", "failed"] })
  state!: "queued" | "applied" | "failed";

  @ApiProperty({ type: "integer" })
  rowCount!: number;

  @ApiProperty({ type: "integer", nullable: true })
  insertedCount!: number | null;

  @ApiProperty({ type: "string", nullable: true })
  error!: string | null;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiPropertyOptional()
  deliveryPending?: boolean;
}

export class SalesTotals {
  @ApiProperty({ type: "integer" })
  completedOrders!: number;

  @ApiProperty({ type: "integer" })
  completedLines!: number;

  @ApiProperty({ type: "integer" })
  refundEvents!: number;

  @ApiProperty({ type: "integer" })
  voidEvents!: number;

  @ApiProperty({ type: "integer" })
  mappedEvents!: number;

  @ApiProperty({ type: "integer" })
  unmappedEvents!: number;

  @ApiProperty({ description: "Exact integer paise as a decimal string" })
  grossPaise!: string;

  @ApiProperty()
  refundedPaise!: string;

  @ApiProperty()
  voidedPaise!: string;

  @ApiProperty()
  netPaise!: string;

  @ApiProperty()
  netUnits!: string;
}

export class SalesItem {
  @ApiProperty()
  posItemId!: string;

  @ApiProperty({ type: "string", nullable: true })
  dishId!: string | null;

  @ApiProperty({ type: "string", nullable: true })
  dishName!: string | null;

  @ApiProperty({ type: "integer" })
  eventCount!: number;

  @ApiProperty()
  netUnits!: string;

  @ApiProperty()
  netPaise!: string;
}

export class SalesDish {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;
}

export class PosSalesReport {
  @ApiProperty({ format: "uuid" })
  outletId!: string;

  @ApiProperty({ format: "date" })
  from!: string;

  @ApiProperty({ format: "date" })
  to!: string;

  @ApiProperty({ enum: ["missing", "current", "stale"] })
  freshness!: "missing" | "current" | "stale";

  @ApiProperty({ format: "date-time", type: "string", nullable: true })
  lastEventAt!: string | null;

  @ApiProperty({ format: "date-time", type: "string", nullable: true })
  lastImportAt!: string | null;

  @ApiProperty({ type: SalesTotals })
  totals!: SalesTotals;

  @ApiProperty({ type: [SalesItem] })
  items!: SalesItem[];

  @ApiProperty({ type: [SalesDish] })
  dishes!: SalesDish[];

  @ApiProperty({ type: [SalesImport] })
  imports!: SalesImport[];
}
