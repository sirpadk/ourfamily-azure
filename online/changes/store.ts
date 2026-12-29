// What relatives send about the family lives beside the archive, never in it: one table.
// Every write also updates one counter under an ETag condition, so two changes at the same moment
// are judged one after the other, each with the result of the other in view.
import { TableClient, odata, type TransactionAction } from "@azure/data-tables";
import { createHash } from "node:crypto";
import type { Field, Relation } from "./facts.ts";

export type State = "waiting" | "asked" | "research" | "accepted" | "rejected" | "done" | "undone" | "withdrawn";
export type Kind = "field" | "memory" | "person" | "hide" | "other";
export type Reason = "" | "notLinked" | "notYours" | "ownAccount" | "documented" | "conflict" | "decided" | "death" | "always";
export type Change = {
  id: string;
  kind: Kind;
  state: State;
  rev: number;
  // The person in the tree that it is about, or "".
  person: string;
  field: Field | "";
  value: string;
  how: string;
  // What was shown when it was sent or accepted.
  before: string;
  // What the archive itself said when it was accepted. Once the archive says something else, the archive wins.
  base: string;
  reason: Reason;
  // A new person: how they belong to `person`, the second parent and the date of birth.
  relation: Relation | "";
  other: string;
  born: string;
  account: string;
  by: string;
  at: number;
  // When it was accepted, and always later than the change before it.
  doneAt: number;
  // The owner accepted it, sent it or took it back. A later change of that detail then waits for the owner.
  decided: boolean;
  restored: boolean;
  talk: { at: number; owner: boolean; text: string }[];
  log: { at: number; by: string; what: string }[];
};
const P = "c",
  attempts = 30;
export const changeId = (account: string, key: string) =>
  "chg-" + createHash("sha256").update(account + "/" + key).digest("hex").slice(0, 32);
const status = (e: any) => e?.statusCode as number | undefined;
// One property of a table holds 32,000 characters, and a life story with its older version can be longer.
const size = 30_000;
const pack = (c: Change) => {
  const text = JSON.stringify(c);
  return Object.fromEntries(
    Array.from({ length: Math.ceil(text.length / size) }, (_, i) => ["data" + i, text.slice(i * size, (i + 1) * size)]),
  );
};
const unpack = (r: Record<string, string>): Change => {
  let text = "";
  for (let i = 0; r["data" + i] !== undefined; i++) text += r["data" + i];
  return JSON.parse(text);
};
export type Changes = ReturnType<typeof openChanges>;
export function openChanges(storage: string) {
  const table = TableClient.fromConnectionString(storage, "changes", {
    allowInsecureConnection: /(^|;)DefaultEndpointsProtocol=http;/i.test(storage),
    retryOptions: { maxRetries: 1, retryDelayInMs: 200 },
  });
  let ready: Promise<unknown> | undefined;
  const open = () =>
    (ready ??= table.createTable().catch((e) => {
      ready = undefined;
      throw e;
    }));
  async function all() {
    await open();
    const rows: Change[] = [];
    for await (const r of table.listEntities<any>({
      queryOptions: { filter: odata`PartitionKey eq ${P} and RowKey ge ${"chg-"} and RowKey lt ${"chg-~"}` },
    }))
      rows.push(unpack(r));
    return rows;
  }
  return {
    all,
    // `work` sees everything as it is and returns the rows to save. It may run again.
    async change<T>(work: (rows: Change[]) => { save: Change[]; answer: T }): Promise<T> {
      await open();
      for (let i = 1; i <= attempts; i++) {
        let etag: string | undefined;
        try {
          etag = (await table.getEntity(P, "0-count")).etag;
        } catch (e) {
          if (status(e) !== 404) throw e;
        }
        const { save, answer } = work(await all());
        if (!save.length) return answer;
        const count = { partitionKey: P, rowKey: "0-count", at: Date.now() };
        const actions: TransactionAction[] = [
          etag ? ["update", count, "Replace", { etag }] : ["create", count],
          ...save.map((c): TransactionAction => [
            "upsert",
            { partitionKey: P, rowKey: c.id, ...pack({ ...c, rev: c.rev + 1 }) },
            "Replace",
          ]),
        ];
        try {
          await table.submitTransaction(actions);
          return answer;
        } catch (e) {
          if (![404, 409, 412].includes(status(e)!)) throw e;
          await new Promise((r) => setTimeout(r, Math.random() * Math.min(20 * i, 250)));
        }
      }
      throw Error("Too many parallel changes");
    },
  };
}
