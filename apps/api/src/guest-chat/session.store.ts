import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient } from "redis";
import type { Locale } from "../publication/publication.dto";
import * as scripts from "./session-scripts";
import { boundedMemory, type TurnMemory, type TurnOutcome } from "./text-reply";
import type { ShortlistState } from "./shortlist";

const secret = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const receiptPattern = /^([a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/;

export function guestKeys(sessionDigest: string, voiceTurnId?: string) {
  const keys = [
    `tastemate:guest:{${sessionDigest}}:session`,
    `tastemate:guest:{${sessionDigest}}:review`,
  ];
  if (voiceTurnId)
    keys.push(`tastemate:guest:{${sessionDigest}}:voice:${voiceTurnId}`);
  return keys;
}

export interface GuestSession {
  locale: Locale;
  expiresAt: string;
  consent: boolean;
}

@Injectable()
export class GuestSessionStore implements OnModuleDestroy {
  private readonly redis = createClient({
    url: process.env.GUEST_REDIS_URL || "redis://127.0.0.1:6379",
    socket: { connectTimeout: 2000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  private connecting?: Promise<unknown>;

  constructor() {
    this.redis.on("error", () => undefined);
  }

  onModuleDestroy() {
    if (this.redis.isOpen) this.redis.destroy();
  }

  private async evaluate(script: string, keys: string[], args: string[]) {
    try {
      if (!this.redis.isReady) {
        this.connecting ??= this.redis.connect().finally(() => {
          this.connecting = undefined;
        });
        await this.connecting;
      }
      return (await this.redis
        .withCommandOptions({ abortSignal: AbortSignal.timeout(2000) })
        .eval(script, { keys, arguments: args })) as string[];
    } catch {
      throw new ServiceUnavailableException("Chat is temporarily unavailable.");
    }
  }

  async open(code: string, locale: Locale, consent: boolean) {
    const token = secret();
    const id = digest(token);
    const reviewSecret = secret();
    const [sessionKey] = guestKeys(id);
    const result = await this.evaluate(
      scripts.openSession,
      [sessionKey, `tastemate:guest:starts:${code}`],
      [code, locale, randomUUID(), digest(reviewSecret), consent ? "1" : "0"],
    );
    if (result[0] !== "ok") return null;
    return {
      token,
      ...(consent && { deletionToken: `${id}.${reviewSecret}` }),
      session: {
        locale,
        expiresAt: new Date(Number(result[1])).toISOString(),
        consent,
      },
    };
  }

  async read(code: string, token: string): Promise<GuestSession | null> {
    if (!tokenPattern.test(token)) return null;
    const [result, locale, expires, consent] = await this.evaluate(
      scripts.readSession,
      guestKeys(digest(token)),
      [code],
    );
    if (result !== "ok") return null;
    return {
      locale: locale as Locale,
      expiresAt: new Date(Number(expires)).toISOString(),
      consent: consent === "1",
    };
  }

  async begin(code: string, token: string, voiceTurnId?: string) {
    if (!tokenPattern.test(token)) return { result: "missing" };
    const turn = voiceTurnId ?? randomUUID();
    const [result, locale, preferences] = await this.evaluate(
      scripts.beginTurn,
      guestKeys(digest(token), voiceTurnId),
      [
        code,
        turn,
        voiceTurnId ? "voice" : "text",
        voiceTurnId ? "25000" : "15000",
      ],
    );
    return {
      result,
      turn,
      locale: locale as Locale | undefined,
      memory: preferences
        ? boundedMemory(JSON.parse(preferences) as TurnMemory)
        : {},
    };
  }

  async finish(
    code: string,
    token: string,
    turn: string,
    outcome: TurnOutcome = "menu_fallback",
    memory?: TurnMemory,
    kind: "text" | "voice" = "text",
  ) {
    if (!tokenPattern.test(token)) return false;
    const [result] = await this.evaluate(
      scripts.finishTurn,
      guestKeys(digest(token), kind === "voice" ? turn : undefined),
      [
        code,
        turn,
        outcome,
        memory ? JSON.stringify(boundedMemory(memory)) : "",
        kind,
      ],
    );
    return result === "ok";
  }

  async turnLocale(
    code: string,
    token: string,
    turn: string,
  ): Promise<Locale | null> {
    return (await this.activeTurn(code, token, turn))?.locale ?? null;
  }

  async activeTurn(code: string, token: string, turn: string) {
    if (!tokenPattern.test(token)) return null;
    const [result, locale, kind] = await this.evaluate(
      scripts.readTurn,
      guestKeys(digest(token)),
      [code, turn],
    );
    if (result !== "ok") return null;
    return {
      locale: locale as Locale,
      channel: kind === "voice" ? "voice" : "text",
    };
  }

  async readShortlist(
    code: string,
    token: string,
  ): Promise<ShortlistState | null> {
    if (!tokenPattern.test(token)) return null;
    const [
      result,
      locale,
      expires,
      revision,
      items,
      canShare,
      shared,
      feedback,
    ] = await this.evaluate(scripts.readShortlist, guestKeys(digest(token)), [
      code,
    ]);
    if (result !== "ok") return null;
    return {
      revision: Number(revision),
      items: JSON.parse(items) as ShortlistState["items"],
      expiresAt: new Date(Number(expires)).toISOString(),
      locale: locale as Locale,
      canShareKitchenConfirmation: canShare === "1",
      kitchenConfirmation: shared === "1",
      feedback: feedback ? feedback === "yes" : null,
    };
  }

  async saveShortlist(
    code: string,
    token: string,
    revision: number,
    items: ShortlistState["items"],
    kitchenConfirmation: boolean,
  ) {
    if (!tokenPattern.test(token)) return "missing";
    const [result] = await this.evaluate(
      scripts.writeShortlist,
      guestKeys(digest(token)),
      [
        code,
        String(revision),
        JSON.stringify(items),
        kitchenConfirmation ? "1" : "0",
      ],
    );
    return result;
  }

  async saveFeedback(code: string, token: string, helpful: boolean) {
    if (!tokenPattern.test(token)) return "missing";
    const [result] = await this.evaluate(
      scripts.writeFeedback,
      guestKeys(digest(token)),
      [code, helpful ? "yes" : "no"],
    );
    return result;
  }

  async abandon(code: string, token: string, turn: string) {
    await this.evaluate(scripts.abandonTurn, guestKeys(digest(token)), [
      code,
      turn,
    ]);
  }

  async cancelVoice(code: string, token: string, turn: string) {
    if (!tokenPattern.test(token)) return;
    await this.evaluate(
      scripts.cancelVoiceTurn,
      guestKeys(digest(token), turn),
      [code, turn],
    );
  }

  async close(code: string, token: string) {
    if (!tokenPattern.test(token)) return true;
    const [result] = await this.evaluate(
      scripts.closeSession,
      guestKeys(digest(token)),
      [code],
    );
    return result === "ok";
  }

  async eraseReview(code: string, receipt: string) {
    const match = receiptPattern.exec(receipt);
    if (!match) return false;
    const [result] = await this.evaluate(
      scripts.deleteReview,
      guestKeys(match[1]),
      [code, digest(match[2])],
    );
    return result === "ok";
  }
}
