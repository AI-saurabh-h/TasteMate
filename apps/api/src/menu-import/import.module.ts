import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { MenuImportController } from "./import.controller";
import { MenuImportService } from "./import.service";

@Module({
  imports: [IdentityModule],
  controllers: [MenuImportController],
  providers: [MenuImportService],
})
export class MenuImportModule {}
