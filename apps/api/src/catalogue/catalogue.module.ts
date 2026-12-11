import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module";
import { CatalogueController } from "./catalogue.controller";

@Module({ imports: [IdentityModule], controllers: [CatalogueController] })
export class CatalogueModule {}
