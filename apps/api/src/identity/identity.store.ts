import { createHash, randomBytes } from "node:crypto";
import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Pool, type PoolClient } from "pg";
import { verifyPassword } from "./password";
import { applyTenantScope, withTransaction } from "./tenant-transaction";

const expiresIn = 8 * 60 * 60;
const tokenHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

interface AdminRow {
  id: string;
  tenant_id: string;
  outlet_id: string;
  principal_id: string;
  disabled_at: Date | null;
}

async function outletScope(client: PoolClient, admin: AdminRow) {
  const scope = {
    principalId: admin.principal_id,
    tenantId: admin.tenant_id,
    outletId: admin.outlet_id,
  };
  await applyTenantScope(client, scope);
  const { rows } = await client.query<{ name: string }>(
    `SELECT name FROM identity.outlets
     WHERE tenant_id = $1 AND id = $2 AND identity.is_scoped_manager($1, $2, $3)`,
    [scope.tenantId, scope.outletId, scope.principalId],
  );
  return rows[0] ? { ...scope, outletName: rows[0].name } : null;
}

@Injectable()
export class IdentityStore implements OnModuleDestroy {
  private readonly pool = process.env.DATABASE_RUNTIME_URL
    ? new Pool({ connectionString: process.env.DATABASE_RUNTIME_URL })
    : null;
  private runtimeVerified = false;

  onModuleDestroy() {
    return this.pool?.end();
  }

  async database(): Promise<Pool> {
    const pool = this.pool;
    if (!pool)
      throw new ServiceUnavailableException(
        "Identity storage is not configured.",
      );
    if (!this.runtimeVerified) {
      const { rows } = await pool.query<{ restricted: boolean }>(
        `SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
                AND pg_has_role(current_user, 'tastemate_runtime', 'USAGE')
                AND NOT pg_has_role(current_user, 'tastemate_identity_lookup', 'MEMBER')
                AND NOT pg_has_role(current_user, 'tastemate_billing_operator', 'MEMBER')
                AND NOT pg_has_role(current_user, 'tastemate_platform_runtime', 'MEMBER')
                AS restricted
         FROM pg_roles WHERE rolname = current_user`,
      );
      if (!rows[0]?.restricted) {
        throw new ServiceUnavailableException(
          "Identity storage requires a restricted runtime login.",
        );
      }
      this.runtimeVerified = true;
    }
    return pool;
  }

  async signIn(username: string, password: string) {
    return withTransaction(await this.database(), async (client) => {
      await client.query(
        "SELECT set_config('tastemate.login_username', $1, true)",
        [username],
      );
      const { rows } = await client.query<
        AdminRow & { password_hash: string; locked: boolean }
      >(
        `SELECT id, tenant_id, outlet_id, principal_id, disabled_at, password_hash,
                coalesce(locked_until > now(), false) AS locked
         FROM identity.outlet_admins WHERE username = $1 FOR UPDATE`,
        [username],
      );
      const admin = rows[0];
      const valid = await verifyPassword(password, admin?.password_hash);
      if (!admin || admin.locked || admin.disabled_at) return null;
      if (!valid) {
        await client.query(
          `UPDATE identity.outlet_admins
           SET failed_attempts = CASE WHEN locked_until <= now() THEN 1 ELSE failed_attempts + 1 END,
               locked_until = CASE
                 WHEN locked_until <= now() THEN NULL
                 WHEN failed_attempts >= 4 THEN now() + interval '15 minutes'
                 ELSE NULL
               END, updated_at = now()
           WHERE id = $1`,
          [admin.id],
        );
        return null;
      }
      const scope = await outletScope(client, admin);
      if (!scope) return null;

      await client.query(
        "UPDATE identity.outlet_admins SET failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE id = $1",
        [admin.id],
      );
      const token = `tm_admin_${randomBytes(32).toString("base64url")}`;
      await client.query(
        "INSERT INTO identity.admin_sessions (admin_id, token_hash) VALUES ($1, $2)",
        [admin.id, tokenHash(token)],
      );
      return { token, expiresIn };
    });
  }

  async resolveSession(token: string) {
    return withTransaction(await this.database(), async (client) => {
      const hash = tokenHash(token);
      await client.query(
        "SELECT set_config('tastemate.admin_token_hash', $1, true)",
        [hash],
      );
      const session = await client.query<{ admin_id: string }>(
        "SELECT admin_id FROM identity.admin_sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()",
        [hash],
      );
      const adminId = session.rows[0]?.admin_id;
      if (!adminId) return null;
      await client.query(
        "SELECT set_config('tastemate.login_admin_id', $1, true)",
        [adminId],
      );
      const { rows } = await client.query<AdminRow>(
        "SELECT id, tenant_id, outlet_id, principal_id, disabled_at FROM identity.outlet_admins WHERE id = $1",
        [adminId],
      );
      const admin = rows[0];
      return admin && !admin.disabled_at ? outletScope(client, admin) : null;
    });
  }

  async signOut(token: string) {
    await withTransaction(await this.database(), async (client) => {
      const hash = tokenHash(token);
      await client.query(
        "SELECT set_config('tastemate.admin_token_hash', $1, true)",
        [hash],
      );
      await client.query(
        "UPDATE identity.admin_sessions SET revoked_at = now(), updated_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
        [hash],
      );
    });
  }
}
