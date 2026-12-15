import { Module } from "@nestjs/common";
import { GuestChatModule } from "./guest-chat/chat.module";
import { AvailabilityModule } from "./availability/availability.module";
import { CatalogueModule } from "./catalogue/catalogue.module";
import { HealthModule } from "./health/health.module";
import { IdentityModule } from "./identity/identity.module";

import { MediaModule } from "./media/media.module";
import { QrModule } from "./qr-menu/qr.module";
import { PublicationModule } from "./publication/publication.module";
import { MenuImportModule } from "./menu-import/import.module";
import { RecommendationModule } from "./recommendations/recommendation.module";

@Module({
  imports: [
    HealthModule,
    IdentityModule,
    CatalogueModule,
    MediaModule,
    MenuImportModule,
    PublicationModule,
    QrModule,
    AvailabilityModule,
    GuestChatModule,
    RecommendationModule,
  ],
})
export class AppModule {}
