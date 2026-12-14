import { Module } from "@nestjs/common";
import { IdentityController } from "./identity.controller";
import { OutletSessionGuard } from "./outlet-session.guard";
import { IdentityStore } from "./identity.store";

@Module({
  controllers: [IdentityController],
  providers: [IdentityStore, OutletSessionGuard],
  exports: [IdentityStore, OutletSessionGuard],
})
export class IdentityModule {}
