import { Module } from "@nestjs/common";
import { IdentityController } from "./identity.controller";
import { IdentityStore } from "./identity.store";

@Module({
  controllers: [IdentityController],
  providers: [IdentityStore],
  exports: [IdentityStore],
})
export class IdentityModule {}
