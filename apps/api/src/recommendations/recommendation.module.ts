import { Module } from "@nestjs/common";
import { GuestChatModule } from "../guest-chat/chat.module";
import { IdentityModule } from "../identity/identity.module";
import { QrModule } from "../qr-menu/qr.module";
import {
  RecommendationController,
  RecommendationWorkloadGuard,
} from "./recommendation.controller";

@Module({
  imports: [GuestChatModule, IdentityModule, QrModule],
  controllers: [RecommendationController],
  providers: [RecommendationWorkloadGuard],
})
export class RecommendationModule {}
