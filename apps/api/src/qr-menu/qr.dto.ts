import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, Matches } from "class-validator";
import { PublishedMenu } from "../publication/publication.dto";

export const qrCodePattern = /^[A-Za-z0-9_-]{16}$/;

export class MenuQr {
  @ApiProperty({ minLength: 16, maxLength: 16 })
  code!: string;

  @ApiProperty({ format: "date-time" })
  issuedAt!: string;
}

export class MenuQrStatus {
  @ApiProperty({ type: MenuQr, nullable: true })
  qr!: MenuQr | null;
}

export class IssueMenuQr {
  @ApiProperty({ type: "string", nullable: true })
  @IsOptional()
  @Matches(qrCodePattern)
  currentCode!: string | null;
}

export class GuestQrMenu {
  @ApiProperty()
  restaurantName!: string;

  @ApiProperty({ type: PublishedMenu, nullable: true })
  menu!: PublishedMenu | null;

  @ApiPropertyOptional({ enum: ["browse_only", "text_only"] })
  serviceMode?: "browse_only" | "text_only";
}
