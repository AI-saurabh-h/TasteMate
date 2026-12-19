import {
  Controller,
  Get,
  Header,
  Module,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { IdentityModule } from "../identity/identity.module";
import {
  OutletSessionGuard,
  type OutletRequest,
} from "../identity/outlet-session.guard";
import { PosSalesModule } from "../pos-sales/pos-sales.module";
import { QrModule } from "../qr-menu/qr.module";
import { VoiceModule } from "../voice/voice.module";
import { PilotReport } from "./pilot-report.dto";
import { PilotReportService } from "./pilot-report.service";

@ApiTags("pilot reporting")
@ApiBearerAuth()
@UseGuards(OutletSessionGuard)
@Controller("v1/pilot-report")
class PilotReportController {
  constructor(private readonly pilot: PilotReportService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: PilotReport })
  report(@Req() { outletAccess: { pool, scope } }: OutletRequest) {
    return this.pilot.report(pool, scope);
  }
}

@Module({
  imports: [IdentityModule, PosSalesModule, QrModule, VoiceModule],
  controllers: [PilotReportController],
  providers: [PilotReportService],
})
export class PilotReportModule {}
