import type { Pool, PoolClient } from "pg";

export interface TenantScope {
  principalId: string;
  tenantId: string;
  outletId?: string;
}

export async function applyTenantScope(client: PoolClient, scope: TenantScope) {
  await client.query(
    `SELECT
      set_config('tastemate.principal_id', $1::uuid::text, true),
      set_config('tastemate.tenant_id', $2::uuid::text, true),
      set_config('tastemate.outlet_id', coalesce($3::uuid::text, ''), true)`,
    [scope.principalId, scope.tenantId, scope.outletId ?? null],
  );
}

// Callers must resolve principalId from a verified identity.
export function withTenantScope<T>(
  pool: Pool,
  scope: TenantScope,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withTransaction(pool, async (client) => {
    await applyTenantScope(client, scope);
    return work(client);
  });
}

export async function withTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
