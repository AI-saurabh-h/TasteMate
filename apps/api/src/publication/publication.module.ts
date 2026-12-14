import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import {
  PublicationController,
  PublishedMenuController,
} from "./publication.controller";
import { PublicationService } from "./publication.service";

@Module({
  imports: [IdentityModule],
  controllers: [PublicationController, PublishedMenuController],
  providers: [PublicationService],
})
export class PublicationModule {}
