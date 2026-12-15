import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { QrModule } from "../qr-menu/qr.module";
import { GuestChatController } from "./chat.controller";
import { GuestSessionStore } from "./session.store";
import { ShortlistController } from "./shortlist.controller";

@Module({
  imports: [IdentityModule, QrModule],
  controllers: [GuestChatController, ShortlistController],
  providers: [GuestSessionStore],
  exports: [GuestSessionStore],
})
export class GuestChatModule {}
