import {
  GetQueueUrlCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  CatalogueDraftConflict,
  readRestaurantDraft,
  writeDraft,
} from "../catalogue/draft-store";
import { previewCatalogue, emptyDraft } from "../catalogue/draft";
import type { OutletScope } from "../identity/outlet-session.guard";
import { withTenantScope } from "../identity/tenant-transaction";
import type {
  ApplyImport,
  ImportFormat,
  ImportState,
  ImportSuggestion,
  MenuImport,
} from "./import.dto";

export const importLimit = 5 * 1024 * 1024;

interface ImportRow {
  id: string;
  format: ImportFormat;
  state: ImportState;
  checksum: string;
  result: { rows: ImportSuggestion[]; message?: string } | null;
}

function formatOf(bytes: Buffer, filename: string): ImportFormat {
  if (bytes.toString("ascii", 0, 5) === "%PDF-") return "pdf";
  if (
    bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
    bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
  )
    return "photo";
  if (/\.csv$/i.test(filename) && !bytes.includes(0)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return "csv";
    } catch {
      throw new BadRequestException("Save the CSV as UTF-8.");
    }
  }
  throw new BadRequestException("Choose a menu CSV, PDF, JPEG or PNG.");
}

function response(row: ImportRow, warning?: string): MenuImport {
  return {
    id: row.id,
    format: row.format,
    state: row.state,
    rows: row.result?.rows ?? [],
    ...(warning || row.result?.message
      ? { message: warning || row.result?.message }
      : {}),
  };
}

async function current(client: PoolClient, scope: OutletScope) {
  const { rows } = await client.query<ImportRow>(
    `SELECT id, format, state, checksum, result FROM catalogue.menu_imports
     WHERE tenant_id = $1 AND outlet_id = $2 AND state <> 'superseded' FOR UPDATE`,
    [scope.tenantId, scope.outletId],
  );
  return rows[0];
}

@Injectable()
export class MenuImportService implements OnModuleDestroy {
  private readonly queue = new SQSClient({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint: process.env.SQS_ENDPOINT_URL || undefined,
    ...(process.env.SQS_ENDPOINT_URL && {
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
    }),
  });

  onModuleDestroy() {
    this.queue.destroy();
  }

  private async enqueue(row: ImportRow, scope: OutletScope) {
    if (row.state !== "queued" && row.state !== "processing")
      return response(row);
    try {
      const options = { abortSignal: AbortSignal.timeout(5000) };
      const { QueueUrl } = await this.queue.send(
        new GetQueueUrlCommand({
          QueueName: process.env.WORKER_QUEUE_NAME || "tastemate-dev-jobs",
        }),
        options,
      );
      await this.queue.send(
        new SendMessageCommand({
          QueueUrl,
          MessageBody: JSON.stringify({
            kind: "menu_import",
            job_id: row.id,
            tenant_id: scope.tenantId,
          }),
        }),
        options,
      );
      return response(row);
    } catch {
      return response(
        row,
        "Saved for processing. Start the worker and retry queue delivery.",
      );
    }
  }

  async upload(
    pool: Pool,
    scope: OutletScope,
    bytes: Buffer,
    filename: string,
  ) {
    const format = formatOf(bytes, filename);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    const row = await withTenantScope(pool, scope, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`menu-import/${scope.outletId}`],
      );
      const previous = await current(client, scope);
      if (previous?.checksum === checksum && previous.state !== "failed")
        return previous;
      if (previous)
        await client.query(
          "UPDATE catalogue.menu_imports SET state = 'superseded', source = NULL, claim = NULL, lease_until = NULL WHERE id = $1",
          [previous.id],
        );
      const id = randomUUID();
      await client.query(
        "INSERT INTO identity.worker_jobs (id, tenant_id, outlet_id, principal_id) VALUES ($1, $2, $3, $4)",
        [id, scope.tenantId, scope.outletId, scope.principalId],
      );
      await client.query(
        "INSERT INTO catalogue.menu_imports (id, tenant_id, outlet_id, checksum, format, source) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, scope.tenantId, scope.outletId, checksum, format, bytes],
      );
      return { id, format, state: "queued", checksum, result: null } as const;
    });
    return this.enqueue(row, scope);
  }

  async status(pool: Pool, scope: OutletScope) {
    return withTenantScope(pool, scope, async (client) => {
      const job = await current(client, scope);
      const { outletRevision } = await readRestaurantDraft(client, scope);
      return { current: job ? response(job) : null, outletRevision };
    });
  }

  async retry(pool: Pool, scope: OutletScope, id: string) {
    const job = await withTenantScope(pool, scope, (client) =>
      current(client, scope),
    );
    if (job?.id !== id) throw new NotFoundException("Import is unavailable.");
    return this.enqueue(job, scope);
  }

  async apply(pool: Pool, scope: OutletScope, id: string, input: ApplyImport) {
    try {
      return await withTenantScope(pool, scope, async (client) => {
        const job = await current(client, scope);
        if (job?.id !== id)
          throw new NotFoundException("Import is unavailable.");
        if (job.state === "applied") return response(job);
        if (job.state !== "ready" || !job.result)
          throw new ConflictException("Wait until the import is ready.");
        const { draft, outletRevision } = await readRestaurantDraft(
          client,
          scope,
        );
        if (outletRevision !== input.outletRevision)
          throw new CatalogueDraftConflict();

        const sourceRows = new Set(job.result.rows.map((item) => item.row));
        const selected = new Set<number>();
        const ids = new Set<string>();
        const names = new Set<string>();
        const normalize = (value: string) =>
          value.trim().toLowerCase().replace(/\s+/g, " ");
        const category = draft.categories[0] ?? {
          id: randomUUID(),
          name: "Menu",
        };
        if (!draft.categories.length) draft.categories.push(category);
        for (const row of input.rows) {
          if (!sourceRows.has(row.row) || selected.has(row.row))
            throw new BadRequestException(
              "Select each source row at most once.",
            );
          selected.add(row.row);
          const name = row.name.trim();
          const normal = normalize(name);
          const dishId = row.externalId
            ? `pos-${createHash("sha256").update(row.externalId).digest("hex")}`
            : `import-${id}-${row.row}`;
          if (ids.has(dishId) || names.has(normal))
            throw new BadRequestException(
              "Fix duplicate dish names or POS item IDs.",
            );
          ids.add(dishId);
          names.add(normal);
          const existing = draft.dishes.find((dish) => dish.id === dishId);
          if (
            draft.dishes.some(
              (dish) => dish.id !== dishId && normalize(dish.name) === normal,
            )
          )
            throw new BadRequestException(
              `A dish named "${name}" is already in the draft. Correct or deselect that row.`,
            );
          if (existing) {
            existing.name = name;
            existing.variants[0].pricePaise = row.pricePaise;
          } else {
            draft.dishes.push({
              id: dishId,
              name,
              categoryId: category.id,
              variants: [
                {
                  id: randomUUID(),
                  name: "Regular",
                  pricePaise: row.pricePaise,
                },
              ],
              addOns: [],
            });
          }
        }
        if (draft.dishes.length > 300)
          throw new BadRequestException("The draft can hold up to 300 dishes.");
        previewCatalogue(emptyDraft(), draft);
        await writeDraft(
          client,
          scope.tenantId,
          scope.outletId,
          { ...draft, standalone: true },
          outletRevision,
        );
        await client.query(
          "UPDATE catalogue.menu_imports SET state = 'applied' WHERE id = $1",
          [id],
        );
        return response({ ...job, state: "applied" });
      });
    } catch (error) {
      if (error instanceof CatalogueDraftConflict)
        throw new ConflictException(
          "The menu changed. Refresh before adding the selected dishes.",
        );
      throw error;
    }
  }
}
