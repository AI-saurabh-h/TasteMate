import { BadRequestException } from "@nestjs/common";

export const posUploadLimit = 512 * 1024;
export const posKey = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
export const posColumns = [
  "outlet_id",
  "event_id",
  "order_id",
  "line_id",
  "pos_item_id",
  "status",
  "occurred_at",
  "quantity",
  "amount_paise",
] as const;

const maxRows = 5000;
const timestamp =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;
const date = /^\d{4}-\d{2}-\d{2}$/;

export function validSalesDate(value: string) {
  if (!date.test(value) || value.startsWith("0000-")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function field(value: string) {
  const clean = value.trim();
  return clean.startsWith('"') && clean.endsWith('"')
    ? clean.slice(1, -1)
    : clean;
}

function integer(value: string, max: number) {
  if (!/^\d{1,11}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed <= max ? parsed : null;
}

export interface SalesEvent {
  event_key: string;
  order_key: string;
  line_key: string;
  pos_item_id: string;
  status: "completed" | "refund" | "void";
  occurred_at: string;
  quantity: number;
  amount_paise: number;
}

// The export contains fixed, scalar fields. Their validation excludes commas,
// line breaks and arbitrary buyer fields before anything is queued.
export function parsePosCsv(bytes: Buffer, outletId: string) {
  let contents: string;
  try {
    contents = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new BadRequestException("Save the export as a UTF-8 CSV.");
  }
  const [header, ...lines] = contents.split(/\r?\n/);
  const names = header.split(",").map(field);
  if (
    names.length !== posColumns.length ||
    posColumns.some((name) => !names.includes(name))
  )
    throw new BadRequestException(
      "Use the sales CSV template with only its nine columns.",
    );
  const indexes = posColumns.map((name) => names.indexOf(name));

  const events = new Map<string, SalesEvent>();
  let rowCount = 0;
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    if (++rowCount > maxRows)
      throw new BadRequestException(
        "Split exports into files of at most 5,000 events.",
      );
    const values = line.split(",").map(field);
    const error = (message: string) =>
      new BadRequestException(`Row ${index + 2}. ${message}`);
    if (values.length !== posColumns.length)
      throw error("The row must have nine fields.");
    const [outlet, event, order, itemLine, item, status, time, units, amount] =
      indexes.map((position) => values[position]);
    if (outlet.toLowerCase() !== outletId.toLowerCase())
      throw error("The outlet ID does not match this restaurant.");
    if (![event, order, itemLine, item].every((value) => posKey.test(value)))
      throw error(
        "Use stable event, order, line and POS item IDs without spaces.",
      );
    if (status !== "completed" && status !== "refund" && status !== "void")
      throw error("Status must be completed, refund or void.");
    if (!timestamp.test(time) || !validSalesDate(time.slice(0, 10)))
      throw error("Use an ISO timestamp with a timezone offset or Z.");
    const occurredAt = new Date(time).toISOString();
    if (!validSalesDate(occurredAt.slice(0, 10)))
      throw error("The timestamp is outside the supported calendar.");
    const quantity = integer(units, 10000);
    const money = integer(amount, 10_000_000_000);
    if (
      quantity === null ||
      money === null ||
      (status === "completed" ? quantity === 0 : quantity === 0 && money === 0)
    )
      throw error(
        "Use a valid quantity and nonnegative integer amount in paise.",
      );
    const record: SalesEvent = {
      event_key: event,
      order_key: order,
      line_key: itemLine,
      pos_item_id: item,
      status,
      occurred_at: occurredAt,
      quantity,
      amount_paise: money,
    };
    const previous = events.get(event);
    if (previous && JSON.stringify(previous) !== JSON.stringify(record))
      throw error("The same event ID appears with different details.");
    events.set(event, record);
  }
  if (!rowCount)
    throw new BadRequestException("Include at least one sales event.");
  return { rowCount, events: [...events.values()] };
}
