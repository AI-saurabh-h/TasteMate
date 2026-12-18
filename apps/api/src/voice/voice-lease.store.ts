import {
  Injectable,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createClient } from "redis";
import { guestKeys } from "../guest-chat/session.store";
import { idleMs, kolkataClock, plan, reconnectMs } from "./voice-config";
import type { VoiceClaims } from "./voice-tokens";

const clock = `
local stamp = redis.call('TIME')
local now = tonumber(stamp[1]) * 1000 + math.floor(tonumber(stamp[2]) / 1000)
`;

// KEYS: active, session, browser, lease, guest, pass, hour, day, network.
const reserveScript =
  clock +
  `
if tonumber(ARGV[3]) <= now or tonumber(ARGV[4]) <= now then return 'expired' end
if redis.call('HGET', KEYS[5], 'code') ~= ARGV[1] then return 'expired' end
if not redis.call('SET', KEYS[6], '1', 'NX', 'PX', 120000) then return 'reused' end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if redis.call('EXISTS', KEYS[2], KEYS[3]) > 0
  or redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[6]) then return 'capacity' end
if tonumber(redis.call('GET', KEYS[7]) or '0') >= tonumber(ARGV[7])
  or tonumber(redis.call('GET', KEYS[8]) or '0') >= tonumber(ARGV[8])
  or tonumber(redis.call('GET', KEYS[9]) or '0') >= 20 then return 'limited' end
for i = 7, 9 do
  if redis.call('INCR', KEYS[i]) == 1 then
    redis.call('PEXPIRE', KEYS[i], ({7200000, 90000000, 60000})[i - 6])
  end
end
local untilAt = math.min(tonumber(ARGV[4]), now + tonumber(ARGV[9]))
redis.call('HSET', KEYS[4], 'connection', ARGV[5], 'end', ARGV[4], 'detached', '0')
redis.call('PEXPIREAT', KEYS[4], untilAt)
redis.call('SET', KEYS[2], ARGV[2], 'PXAT', untilAt)
redis.call('SET', KEYS[3], ARGV[2], 'PXAT', untilAt)
redis.call('ZADD', KEYS[1], untilAt, ARGV[2])
redis.call('PEXPIRE', KEYS[1], 600000)
return 'ok'
`;

const updateScript =
  clock +
  `
local operation = ARGV[3]
local connection = redis.call('HGET', KEYS[4], 'connection')
if not connection then return 'missing' end
if operation ~= 'resume' and connection ~= ARGV[4] then return 'connection' end
if operation == 'close' then
  redis.call('ZREM', KEYS[1], ARGV[2])
  for i = 2, 3 do
    if redis.call('GET', KEYS[i]) == ARGV[2] then redis.call('DEL', KEYS[i]) end
  end
  redis.call('DEL', KEYS[4])
  return 'ok'
end
if redis.call('HGET', KEYS[5], 'code') ~= ARGV[1] then return 'missing' end
local detached = redis.call('HGET', KEYS[4], 'detached') == '1'
if operation == 'resume' and not detached then return 'connection' end
if operation == 'heartbeat' and detached then return 'connection' end
local ending = tonumber(redis.call('HGET', KEYS[4], 'end'))
if ending <= now then return 'missing' end
local ttl = tonumber(ARGV[5])
if operation == 'detach' then
  if detached then return 'ok' end
  ttl = tonumber(ARGV[6])
  redis.call('HSET', KEYS[4], 'detached', '1')
elseif operation == 'resume' then
  redis.call('HSET', KEYS[4], 'connection', ARGV[4], 'detached', '0')
end
local untilAt = math.min(now + ttl, ending)
for i = 2, 4 do redis.call('PEXPIREAT', KEYS[i], untilAt) end
redis.call('ZADD', KEYS[1], untilAt, ARGV[2])
redis.call('PEXPIRE', KEYS[1], 600000)
return 'ok'
`;

@Injectable()
export class VoiceLeaseStore implements OnModuleDestroy {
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

  private async run(script: string, keys: string[], args: string[]) {
    try {
      if (!this.redis.isReady) {
        this.connecting ??= this.redis.connect().finally(() => {
          this.connecting = undefined;
        });
        await this.connecting;
      }
      return (await this.redis
        .withCommandOptions({ abortSignal: AbortSignal.timeout(2000) })
        .eval(script, { keys, arguments: args })) as string;
    } catch {
      throw new ServiceUnavailableException(
        "Voice capacity is temporarily unavailable.",
      );
    }
  }

  private keys(claims: VoiceClaims) {
    const prefix = `tastemate:voice:${claims.outletId}`;
    return [
      `${prefix}:active`,
      `${prefix}:session:${claims.session}`,
      `tastemate:voice:browser:${claims.browser}`,
      `${prefix}:lease:${claims.id}`,
      guestKeys(claims.session)[0],
    ];
  }

  reserve(
    pass: VoiceClaims,
    lease: VoiceClaims,
    connection: string,
    hourly: number,
    now: number,
  ) {
    const quota = plan();
    const calendar = kolkataClock(now);
    const prefix = `tastemate:voice:${pass.outletId}`;
    return this.run(
      reserveScript,
      [
        ...this.keys(pass),
        `${prefix}:pass:${pass.id}`,
        `${prefix}:hour:${calendar.hour}`,
        `${prefix}:day:${calendar.day}`,
        `${prefix}:network:${pass.network}`,
      ],
      [
        pass.code,
        pass.id,
        String(pass.expires),
        String(lease.expires),
        connection,
        String(quota.concurrent),
        String(hourly),
        String(quota.daily),
        String(idleMs),
      ],
    );
  }

  change(
    lease: VoiceClaims,
    operation: "heartbeat" | "detach" | "resume" | "close",
    connection: string,
  ) {
    return this.run(updateScript, this.keys(lease), [
      lease.code,
      lease.id,
      operation,
      connection,
      String(idleMs),
      String(reconnectMs),
    ]);
  }
}
