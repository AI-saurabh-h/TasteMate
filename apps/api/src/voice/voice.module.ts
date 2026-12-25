import { Module } from "@nestjs/common";
import { GuestChatModule } from "../guest-chat/chat.module";
import { IdentityModule } from "../identity/identity.module";
import {
  AdminVoicePolicyController,
  GuestVoiceController,
  PlatformVoiceController,
  VoiceAdmissionController,
  VoiceTurnController,
} from "./voice.controller";
import { VoiceLeaseStore } from "./voice-lease.store";
import { VoicePolicyStore } from "./voice-policy.store";
import { VoiceService } from "./voice.service";
import { VoiceVerification } from "./voice-verification";

@Module({
  imports: [IdentityModule, GuestChatModule],
  controllers: [
    AdminVoicePolicyController,
    GuestVoiceController,
    PlatformVoiceController,
    VoiceAdmissionController,
    VoiceTurnController,
  ],
  providers: [
    VoiceService,
    VoicePolicyStore,
    VoiceLeaseStore,
    VoiceVerification,
  ],
  exports: [VoicePolicyStore],
})
export class VoiceModule {}
