import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { Pool } from "pg";
import { hashPassword, verifyPassword } from "../identity/password";
import { withTransaction } from "../identity/tenant-transaction";
import type {
  OnboardRestaurant,
  PlatformConsole,
  UpdateSubscription,
} from "./platform.dto";

const expiresIn = 8 * 60 * 60;
const tokenHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

type Operator = {
  id: string;
  password_hash: string;
  disabled_at: Date | null;
  locked: boolean;
};

@Injectable()
export class PlatformStore implements OnModuleDestroy {
  private readonly pool = process.env.DATABASE_PLATFORM_URL
    ? new Pool({ connectionString: process.env.DATABASE_PLATFORM_URL })
    : null;
  private restricted = false;

  onModuleDestroy() {
    return this.pool?.end();
  }

  private async database() {
    if (!this.pool)
      throw new ServiceUnavailableException("Platform access is unavailable.");
    if (!this.restricted) {
      const { rows } = await this.pool.query<{ allowed: boolean }>(
        `SELECT NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
                AND pg_has_role(current_user, 'tastemate_platform_runtime', 'USAGE')
                AND NOT pg_has_role(current_user, 'tastemate_runtime', 'MEMBER')
                AND NOT pg_has_role(current_user, 'tastemate_identity_lookup', 'MEMBER')
                AND NOT pg_has_role(current_user, 'tastemate_billing_operator', 'MEMBER')
                AND NOT pg_has_role(current_user, 'tastemate_worker', 'MEMBER') AS allowed
         FROM pg_roles WHERE rolname = current_user`,
      );
      if (!rows[0]?.allowed)
        throw new ServiceUnavailableException(
          "Platform access requires a dedicated runtime login.",
        );
      this.restricted = true;
    }
    return this.pool;
  }

  async signIn(username: string, password: string) {
    return withTransaction(await this.database(), async (client) => {
      const {
        rows: [operator],
      } = await client.query<Operator>(
        `SELECT id, password_hash, disabled_at, coalesce(locked_until > now(), false) AS locked
         FROM platform.operators WHERE username = $1 FOR UPDATE`,
        [username],
      );
      const valid = await verifyPassword(password, operator?.password_hash);
      if (!operator || operator.locked || operator.disabled_at) return null;
      if (!valid) {
        await client.query(
          `UPDATE platform.operators SET
             failed_attempts = CASE WHEN locked_until <= now() THEN 1 ELSE failed_attempts + 1 END,
             locked_until = CASE WHEN locked_until <= now() THEN NULL
               WHEN failed_attempts >= 4 THEN now() + interval '15 minutes' ELSE NULL END,
             updated_at = now()
           WHERE id = $1`,
          [operator.id],
        );
        return null;
      }
      await client.query(
        `UPDATE platform.operators SET failed_attempts = 0, locked_until = NULL, updated_at = now()
         WHERE id = $1`,
        [operator.id],
      );
      const token = `tm_platform_${randomBytes(32).toString("base64url")}`;
      await client.query(
        "INSERT INTO platform.operator_sessions (operator_id, token_hash) VALUES ($1, $2)",
        [operator.id, tokenHash(token)],
      );
      return { token, expiresIn };
    });
  }

  async signOut(token: string) {
    await (
      await this.database()
    ).query(
      "UPDATE platform.operator_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
      [tokenHash(token)],
    );
  }

  private async run<T>(token: string, sql: string, args: unknown[] = []) {
    try {
      const { rows } = await (
        await this.database()
      ).query<{ value: T }>(sql, [tokenHash(token), ...args]);
      return rows[0].value;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "28000")
        throw new UnauthorizedException("Sign-in is required.");
      if (code === "23505")
        throw new ConflictException(
          "That login ID or plan name already exists.",
        );
      if (code === "40001")
        throw new ConflictException(
          "Subscription changed. Reload and try again.",
        );
      if (code === "P0002")
        throw new NotFoundException("Restaurant or plan not found.");
      throw error;
    }
  }

  console(token: string) {
    return this.run<PlatformConsole>(
      token,
      "SELECT platform.console($1) AS value",
    );
  }

  async onboard(token: string, input: OnboardRestaurant) {
    await this.run<string>(
      token,
      "SELECT platform.require_operator($1) AS value",
    );
    return {
      id: await this.run<string>(
        token,
        "SELECT platform.onboard($1,$2,$3,$4) AS value",
        [
          input.name,
          input.username.toLowerCase(),
          await hashPassword(input.password),
        ],
      ),
    };
  }

  async createPlan(token: string, name: string, monthlyTokenLimit?: number) {
    return {
      id: await this.run<string>(
        token,
        "SELECT platform.create_plan($1,$2,coalesce($3,100000)) AS value",
        [name, monthlyTokenLimit ?? null],
      ),
    };
  }

  async updateSubscription(
    token: string,
    outlet: string,
    input: UpdateSubscription,
  ) {
    return {
      revision: await this.run<number>(
        token,
        "SELECT platform.set_subscription($1,$2,$3,$4,$5) AS value",
        [outlet, input.planId, input.aiPaused, input.revision],
      ),
    };
  }
}
