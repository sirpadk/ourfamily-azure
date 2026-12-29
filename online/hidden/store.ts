// Who asked not to appear in the tree. One table, one row for each person, changed under an ETag condition.
import { TableClient, odata } from "@azure/data-tables";

export type Row = {
  // The id that everybody sees instead of the person. It is also the key of this row.
  alias: string;
  // waiting: asked. approved: waits for the archive. deleting: the archive is being changed, no way back.
  // declined: in the tree again. done: deleted, and nothing here tells who it was.
  state: "waiting" | "approved" | "deleting" | "declined" | "done";
  rev: number;
  // Asked again after the owner declined. Then nothing is hidden before the owner has approved.
  visible: boolean;
  person: string;
  // The account that asked, or "" when the owner did it.
  account: string;
  name: string;
  at: number;
  // What the owner wrote with a refusal.
  note: string;
  // The account goes as well.
  close: boolean;
  // Documents about this person: which ones stay as they are, and which ones go.
  keep: string[];
  remove: string[];
  // Everybody who is deleted with this request, fixed when the deletion starts.
  members: { id: string; alias: string }[];
  // The names, only while the deletion runs.
  names: string[];
  // Keyed hashes of the names, to notice when somebody adds the person again.
  marks: string[];
};
const P = "h",
  attempts = 25;
const status = (e: any) => e?.statusCode as number | undefined;
export type Hidden = ReturnType<typeof openHidden>;
export function openHidden(storage: string) {
  const table = TableClient.fromConnectionString(storage, "hidden", {
    allowInsecureConnection: /(^|;)DefaultEndpointsProtocol=http;/i.test(storage),
    retryOptions: { maxRetries: 1, retryDelayInMs: 200 },
  });
  let ready: Promise<unknown> | undefined;
  const open = () =>
    (ready ??= table.createTable().catch((e) => {
      ready = undefined;
      throw e;
    }));
  const entity = (r: Row) => ({ partitionKey: P, rowKey: r.alias, data: JSON.stringify(r) });
  return {
    async all() {
      await open();
      const rows: Row[] = [];
      for await (const r of table.listEntities<any>({ queryOptions: { filter: odata`PartitionKey eq ${P}` } })) rows.push(JSON.parse(r.data));
      return rows;
    },
    // `next` gets the row as it is, or undefined when there is none. It returns the new row, "delete", or a refusal.
    async change<E extends string>(alias: string, next: (r?: Row) => Row | "delete" | { error: E }): Promise<Row | undefined | { error: E }> {
      await open();
      for (let i = 1; i <= attempts; i++) {
        let old: { etag: string; data: Row } | undefined;
        try {
          const r = await table.getEntity<any>(P, alias);
          old = { etag: r.etag, data: JSON.parse(r.data) };
        } catch (e) {
          if (status(e) !== 404) throw e;
        }
        const got = next(old?.data);
        if (typeof got === "object" && "error" in got) return got;
        try {
          if (got === "delete") {
            if (old) await table.deleteEntity(P, alias, { etag: old.etag });
            return;
          }
          const row = { ...got, alias, rev: (old?.data.rev || 0) + 1 };
          if (old) await table.updateEntity(entity(row), "Replace", { etag: old.etag });
          else await table.createEntity(entity(row));
          return row;
        } catch (e) {
          if (![404, 409, 412].includes(status(e)!)) throw e;
          await new Promise((r) => setTimeout(r, Math.random() * Math.min(20 * i, 200)));
        }
      }
      throw Error("Too many parallel changes");
    },
  };
}
