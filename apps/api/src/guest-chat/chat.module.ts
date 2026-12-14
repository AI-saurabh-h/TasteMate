import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { QrModule } from "../qr-menu/qr.module";
import { GuestChatController } from "./chat.controller";
import { GuestSessionStore } from "./session.store";

@Module({
  imports: [IdentityModule, QrModule],
  controllers: [GuestChatController],
  providers: [GuestSessionStore],
})
export class GuestChatModule {}
