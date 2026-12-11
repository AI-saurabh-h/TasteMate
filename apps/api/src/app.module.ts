import { Module } from "@nestjs/common";
import { CatalogueModule } from "./catalogue/catalogue.module";
import { HealthModule } from "./health/health.module";
import { IdentityModule } from "./identity/identity.module";

@Module({ imports: [HealthModule, IdentityModule, CatalogueModule] })
export class AppModule {}
