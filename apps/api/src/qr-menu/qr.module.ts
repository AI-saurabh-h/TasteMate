import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { MediaModule } from "../media/media.module";
import { AdminQrController, GuestQrController } from "./qr.controller";
import { QrService } from "./qr.service";

@Module({
  imports: [IdentityModule, MediaModule],
  controllers: [AdminQrController, GuestQrController],
  providers: [QrService],
  exports: [QrService],
})
export class QrModule {}
