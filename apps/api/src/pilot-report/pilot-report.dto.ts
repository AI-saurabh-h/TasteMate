import { ApiProperty } from "@nestjs/swagger";
import { SalesTotals } from "../pos-sales/pos-sales.dto";

export class ActivityTotals {
  @ApiProperty({ type: "integer" })
  asked!: number;
  @ApiProperty({ type: "integer" })
  recommended!: number;
  @ApiProperty({ type: "integer" })
  saved!: number;
  @ApiProperty({ type: "integer" })
  helpful!: number;
  @ApiProperty({ type: "integer" })
  unhelpful!: number;
}

export class DishActivity {
  @ApiProperty()
  dishId!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: "integer" })
  asked!: number;
  @ApiProperty({ type: "integer" })
  recommended!: number;
  @ApiProperty({ type: "integer" })
  saved!: number;
  @ApiProperty({ type: "string", nullable: true })
  netUnits!: string | null;
}

export class PilotSales {
  @ApiProperty({ enum: ["missing", "current", "stale"] })
  freshness!: "missing" | "current" | "stale";
  @ApiProperty({ type: "string", format: "date-time", nullable: true })
  lastEventAt!: string | null;
  @ApiProperty({ type: "string", format: "date-time", nullable: true })
  lastImportAt!: string | null;
  @ApiProperty({ type: SalesTotals })
  totals!: SalesTotals;
}

export class PilotVoice {
  @ApiProperty({
    enum: ["platform_paused", "outlet_paused", "outside_hours", "enabled"],
  })
  status!: "platform_paused" | "outlet_paused" | "outside_hours" | "enabled";
  @ApiProperty({ type: "integer" })
  monthlyMinutes!: number;
  @ApiProperty({ type: "integer" })
  usedMs!: number;
  @ApiProperty({ type: "integer" })
  reservedMs!: number;
  @ApiProperty({ enum: ["normal", "near_cap", "at_cap"] })
  allowance!: "normal" | "near_cap" | "at_cap";
  @ApiProperty({
    enum: ["none", "pending", "sending", "sent", "simulated", "unconfirmed"],
  })
  email!: "none" | "pending" | "sending" | "sent" | "simulated" | "unconfirmed";
}

export class PilotMenu {
  @ApiProperty()
  qrReady!: boolean;
  @ApiProperty({ type: "string", format: "date-time", nullable: true })
  publishedAt!: string | null;
  @ApiProperty({ type: "integer", nullable: true })
  unavailableDishes!: number | null;
}

export class PilotReport {
  @ApiProperty({ format: "date" })
  from!: string;
  @ApiProperty({ format: "date" })
  to!: string;
  @ApiProperty({ format: "date-time" })
  asOf!: string;
  @ApiProperty({ type: "string", format: "date-time", nullable: true })
  lastActivityAt!: string | null;
  @ApiProperty({ type: ActivityTotals })
  activity!: ActivityTotals;
  @ApiProperty({ type: [DishActivity] })
  dishes!: DishActivity[];
  @ApiProperty({ type: PilotMenu })
  menu!: PilotMenu;
  @ApiProperty({ type: PilotSales })
  sales!: PilotSales;
  @ApiProperty({ type: PilotVoice })
  voice!: PilotVoice;
}
