import { parsePosCsv, posColumns } from "./pos-csv";

const outlet = "6828bcf5-6b48-4ae8-8d43-aa77f94be00f";
const csv = (...rows: string[]) =>
  Buffer.from([posColumns.join(","), ...rows].join("\r\n"));

describe("POS export validation", () => {
  it("normalizes timestamps and deduplicates quoted replayed rows", () => {
    const parsed = parsePosCsv(
      csv(
        `${outlet},e1,o1,l1,"DOSA-Regular",completed,2026-12-15T00:00:00+05:30,2,27000`,
        `${outlet},e1,o1,l1,DOSA-Regular,completed,2026-12-14T18:30:00Z,2,27000`,
      ),
      outlet,
    );
    expect(parsed).toMatchObject({
      rowCount: 2,
      events: [
        {
          event_key: "e1",
          pos_item_id: "DOSA-Regular",
          occurred_at: "2026-12-14T18:30:00.000Z",
        },
      ],
    });
    expect(parsed.events).toHaveLength(1);
  });

  it("rejects buyer columns, foreign outlets, and invalid calendar dates", () => {
    expect(() =>
      parsePosCsv(Buffer.from(`${posColumns.join(",")},buyer_phone\n`), outlet),
    ).toThrow("only its nine columns");
    expect(() =>
      parsePosCsv(
        csv(
          "f1fc8f06-933a-425b-ab36-f454a290ec25,e1,o1,l1,DOSA,completed,2026-12-14T18:30:00Z,1,10000",
        ),
        outlet,
      ),
    ).toThrow("outlet ID");
    expect(() =>
      parsePosCsv(
        csv(`${outlet},e1,o1,l1,DOSA,completed,2026-02-30T18:30:00Z,1,10000`),
        outlet,
      ),
    ).toThrow("timestamp");
  });
});
