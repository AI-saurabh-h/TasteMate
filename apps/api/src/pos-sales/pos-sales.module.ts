import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { PosSalesController } from "./pos-sales.controller";
import { PosSalesService } from "./pos-sales.service";

@Module({
  imports: [IdentityModule],
  controllers: [PosSalesController],
  providers: [PosSalesService],
  exports: [PosSalesService],
})
export class PosSalesModule {}
