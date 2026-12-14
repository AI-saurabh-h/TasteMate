import { ApiProperty } from "@nestjs/swagger";
import { IsIn, IsInt, Max, Min, ValidateIf, Matches } from "class-validator";

const statuses = ["available", "sold_out", "outside_hours"] as const;
const stockModes = ["available", "today", "persistent"] as const;

export class DishStatus {
  @ApiProperty()
  dishId!: string;

  @ApiProperty({ enum: statuses })
  status!: (typeof statuses)[number];
}

export class AvailabilityOverlay {
  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;

  @ApiProperty({ type: [DishStatus] })
  dishes!: DishStatus[];
}

export class UpdateDishAvailability {
  @ApiProperty({ type: "integer", minimum: 0 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  revision!: number;

  @ApiProperty({ enum: stockModes })
  @IsIn(stockModes)
  stock!: (typeof stockModes)[number];

  @ApiProperty({ type: "string", nullable: true, example: "11:30" })
  @ValidateIf((row: UpdateDishAvailability) => row.serviceFrom !== null)
  @Matches(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/)
  serviceFrom!: string | null;

  @ApiProperty({ type: "string", nullable: true, example: "22:30" })
  @ValidateIf((row: UpdateDishAvailability) => row.serviceTo !== null)
  @Matches(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/)
  serviceTo!: string | null;
}

export class StaffDishAvailability extends UpdateDishAvailability {
  @ApiProperty()
  dishId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: statuses })
  status!: DishStatus["status"];
}

export class StaffAvailability {
  @ApiProperty({ type: "integer", minimum: 0 })
  version!: number;

  @ApiProperty({ type: [StaffDishAvailability] })
  dishes!: StaffDishAvailability[];
}

export class SavedAvailability {
  @ApiProperty({ type: "integer", minimum: 1 })
  revision!: number;
}
