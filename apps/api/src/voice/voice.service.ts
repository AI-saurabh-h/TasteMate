import {
  guestEntitlement,
  requireEntitledVoice,
} from "../billing/billing-access";
import { requireAiTokens } from "../billing/token-access";
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { Pool, PoolClient } from "pg";
import { GuestSessionStore } from "../guest-chat/session.store";
import { boundedMemory } from "../guest-chat/text-reply";
import { IdentityStore } from "../identity/identity.store";
import {
  recordGuestActivity,
  replyActivity,
} from "../pilot-report/guest-activity";
import { qrCodePattern } from "../qr-menu/qr.dto";
import {
  kolkataClock,
  leaseMs,
  passMs,
  plan,
  platformEnabled,
  scopedDigest,
  signingKey,
} from "./voice-config";
import type {
  FinishVoiceTurn,
  VoiceConnection,
  VoiceTurn,
  VoiceUsage,
} from "./voice-dto";
import { VoiceLeaseStore } from "./voice-lease.store";
import { VoicePolicyStore, withinHours } from "./voice-policy.store";
import {
  readVoice,
  signVoice,
  voiceId,
  type VoiceClaims,
} from "./voice-tokens";
import { VoiceVerification } from "./voice-verification";

@Injectable()
export class VoiceService {
  constructor(
    private readonly identity: IdentityStore,
    private readonly sessions: GuestSessionStore,
    private readonly policies: VoicePolicyStore,
    private readonly leases: VoiceLeaseStore,
    private readonly verification: VoiceVerification,
  ) {}

  private async policy(
    pool: Pool | PoolClient,
    code: string,
    now: number,
    claims?: VoiceClaims,
  ) {
    if (!platformEnabled())
      throw new ForbiddenException(
        "Voice is paused. You can still use text chat.",
      );
    const policy = await this.policies.forQr(pool, code);
    if (!policy) throw new NotFoundException("This menu is unavailable.");
    requireEntitledVoice(await guestEntitlement(pool, code));
    if (
      policy.paused ||
      policy.platformPaused ||
      !withinHours(policy, now) ||
      (claims &&
        ((claims.started !== undefined &&
          kolkataClock(claims.started).month !== kolkataClock(now).month) ||
          policy.revision !== claims.revision ||
          policy.platformRevision !== claims.platformRevision ||
          policy.tenantId !== claims.tenantId ||
          policy.outletId !== claims.outletId))
    )
      throw new ForbiddenException(
        "Voice is closed or paused. You can still use text chat.",
      );
    return policy;
  }

  async issue(
    code: string,
    sessionToken: string,
    browser: string,
    address: string,
    challenge: string,
  ) {
    if (!qrCodePattern.test(code))
      throw new NotFoundException("This menu is unavailable.");
    if (!/^[a-f0-9-]{36}$/u.test(browser))
      throw new ForbiddenException("A browser session is required.");
    const session = await this.sessions.read(code, sessionToken);
    if (!session) throw new NotFoundException("The guest session has ended.");
    const pool = await this.identity.database();
    const policy = await this.policy(pool, code, Date.now());
    await requireAiTokens(pool, code);
    const mode = await this.verification.provider();
    await this.verification.challenge(challenge, mode);
    const now = Date.now();
    const key = signingKey();
    const guestExpires = Date.parse(session.expiresAt);
    const expires = Math.min(now + passMs, guestExpires);
    const claims: VoiceClaims = {
      audience: "voice-pass",
      id: voiceId(),
      code,
      mode,
      tenantId: policy.tenantId,
      outletId: policy.outletId,
      revision: policy.revision,
      platformRevision: policy.platformRevision,
      session: createHash("sha256").update(sessionToken).digest("hex"),
      browser: scopedDigest(key, "browser", browser),
      network: scopedDigest(
        key,
        "network",
        isIP(address) ? address : "unknown",
      ),
      guestExpires,
      expires,
    };
    await this.policy(pool, code, now, claims);
    return {
      pass: signVoice(claims),
      expiresAt: new Date(expires).toISOString(),
    };
  }

  private binding(claims: VoiceClaims, code: string, guest: string) {
    if (
      claims.code !== code ||
      claims.session !== createHash("sha256").update(guest).digest("hex")
    )
      throw new NotFoundException("The voice session is unavailable.");
  }

  async redeem(token: string, code?: string, guest?: string) {
    const pass = readVoice(token, "voice-pass", Date.now());
    if (code || guest) this.binding(pass, code ?? "", guest ?? "");
    const pool = await this.identity.database();
    const policy = await this.policy(pool, pass.code, Date.now(), pass);
    await requireAiTokens(pool, pass.code);
    if ((await this.verification.provider()) !== pass.mode)
      throw new ForbiddenException(
        "The voice provider changed. Request a new pass.",
      );
    const now = Date.now();
    const lease: VoiceClaims = {
      ...pass,
      audience: "voice-lease",
      started: now,
      expires: Math.min(now + leaseMs, pass.guestExpires),
    };
    const connectionId = voiceId();
    const status = await this.leases.reserve(
      pass,
      lease,
      connectionId,
      Math.min(policy.hourlyStarts ?? plan().hourly, plan().hourly),
      now,
    );
    if (status === "capacity" || status === "limited")
      throw new HttpException(
        "Voice is busy. You can still use text chat.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (status !== "ok")
      throw new ConflictException(
        "This voice pass has expired or was already used.",
      );
    let booked = false;
    try {
      await this.policies.reserve(
        pool,
        lease,
        lease.id,
        connectionId,
        kolkataClock(now).month,
        (client) => this.policy(client, lease.code, Date.now(), lease),
      );
      booked = true;
      await this.policy(pool, lease.code, Date.now(), lease);
      const active = await this.leases.change(lease, "heartbeat", connectionId);
      if (active !== "ok")
        throw new ConflictException("The guest session has ended.");
    } catch (error) {
      await this.leases
        .change(lease, "close", connectionId)
        .catch(() => undefined);
      if (booked)
        await this.policies
          .settle(pool, lease, lease.id, connectionId, voiceId(), 0)
          .catch(() => undefined);
      throw error;
    }
    return {
      lease: signVoice(lease),
      connectionId,
      expiresAt: new Date(lease.expires).toISOString(),
      startedAt: new Date(now).toISOString(),
    };
  }

  async heartbeat(input: VoiceConnection, code?: string, guest?: string) {
    const now = Date.now();
    const lease = readVoice(input.lease, "voice-lease", now);
    if (code || guest) this.binding(lease, code ?? "", guest ?? "");
    await this.policy(await this.identity.database(), lease.code, now, lease);
    if (
      (await this.leases.change(lease, "heartbeat", input.connectionId)) !==
      "ok"
    )
      throw new ConflictException("The voice connection has ended.");
    return lease;
  }

  async detach(input: VoiceConnection, code?: string, guest?: string) {
    const lease = readVoice(input.lease, "voice-lease", Date.now());
    if (code || guest) this.binding(lease, code ?? "", guest ?? "");
    if (
      (await this.leases.change(lease, "detach", input.connectionId)) !== "ok"
    )
      throw new ConflictException("The voice connection has ended.");
  }

  async resume(token: string, code?: string, guest?: string) {
    const now = Date.now();
    const lease = readVoice(token, "voice-lease", now);
    if (code || guest) this.binding(lease, code ?? "", guest ?? "");
    const pool = await this.identity.database();
    await this.policy(pool, lease.code, now, lease);
    if ((await this.verification.provider()) !== lease.mode)
      throw new ForbiddenException(
        "The voice provider changed. Request a new pass.",
      );
    const connectionId = voiceId();
    if ((await this.leases.change(lease, "resume", connectionId)) !== "ok")
      throw new ConflictException(
        "This voice lease is connected or its reconnect window ended.",
      );
    try {
      await this.policies.reconnect(pool, lease, lease.id, connectionId);
      await this.policy(pool, lease.code, Date.now(), lease);
    } catch (error) {
      await this.leases
        .change(lease, "close", connectionId)
        .catch(() => undefined);
      throw error;
    }
    return {
      lease: token,
      connectionId,
      expiresAt: new Date(lease.expires).toISOString(),
      startedAt: new Date(lease.started ?? now).toISOString(),
    };
  }

  async settle(input: VoiceUsage, code?: string, guest?: string) {
    const lease = readVoice(input.lease, "voice-lease");
    if (code || guest) this.binding(lease, code ?? "", guest ?? "");
    const status = await this.leases.change(lease, "close", input.connectionId);
    if (status !== "ok" && status !== "missing")
      throw new ConflictException(
        "A different connection owns this voice lease.",
      );
    return this.policies.settle(
      await this.identity.database(),
      lease,
      lease.id,
      input.connectionId,
      input.eventId,
      input.billedMs,
    );
  }

  async beginTurn(input: VoiceTurn, code: string, guest: string) {
    const lease = await this.heartbeat(input, code, guest);
    await requireAiTokens(await this.identity.database(), code);
    const result = await this.sessions.begin(code, guest, input.turnId);
    if (result.result === "pending" || result.result === "limited")
      throw new HttpException(
        "Wait before starting another turn.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (result.result !== "ok" || !result.locale)
      throw new ConflictException("The voice turn has ended.");
    return {
      locale: result.locale,
      mode: lease.mode,
      memory: result.memory ?? {},
    };
  }

  async activeTurn(input: VoiceTurn, code: string, guest: string) {
    await this.heartbeat(input, code, guest);
    if (!(await this.sessions.turnLocale(code, guest, input.turnId)))
      throw new ConflictException("The voice turn has ended.");
  }

  async finishTurn(input: FinishVoiceTurn, code: string, guest: string) {
    const lease = await this.heartbeat(input, code, guest);
    if (
      !(await this.sessions.finish(
        code,
        guest,
        input.turnId,
        input.outcome,
        boundedMemory(input.memory),
        "voice",
      ))
    )
      throw new ConflictException("The voice turn has ended.");
    if (lease.mode === "sarvam") {
      await recordGuestActivity(
        this.identity,
        code,
        input.turnId,
        replyActivity(
          input.outcome === "staff_handoff" ? null : input.askedDishId,
          input.outcome === "recommendation"
            ? (input.recommendedDishIds ?? [])
            : [],
        ),
      );
    }
  }

  async cancelTurn(input: VoiceTurn, code: string, guest: string) {
    this.binding(
      readVoice(input.lease, "voice-lease", Date.now()),
      code,
      guest,
    );
    await this.sessions.cancelVoice(code, guest, input.turnId);
  }

  async end(input: VoiceConnection, code: string, guest: string) {
    const lease = readVoice(input.lease, "voice-lease");
    this.binding(lease, code, guest);
    const status = await this.leases.change(lease, "close", input.connectionId);
    if (status !== "ok" && status !== "missing")
      throw new ConflictException(
        "A different connection owns this voice lease.",
      );
    const started = lease.started ?? lease.expires - leaseMs;
    return this.policies.settle(
      await this.identity.database(),
      lease,
      lease.id,
      input.connectionId,
      input.connectionId,
      () => Math.max(0, Math.min(lease.expires, Date.now()) - started),
    );
  }
}
