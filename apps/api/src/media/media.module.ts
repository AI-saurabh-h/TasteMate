import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { MediaController } from "./media.controller";
import { MediaProcessor } from "./media-processing";
import { MediaService } from "./media.service";
import { MediaStorage } from "./media-storage";

@Module({
  imports: [IdentityModule],
  controllers: [MediaController],
  providers: [MediaProcessor, MediaService, MediaStorage],
  exports: [MediaStorage],
})
export class MediaModule {}
