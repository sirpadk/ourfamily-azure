// Pictures live beside the archive, never in it: one table and one private container.
// A picture, its history line, the portraits and the total count share one partition, so a change
// is saved completely or not at all, under an ETag condition.
import { TableClient, odata, type TransactionAction } from "@azure/data-tables";
import { BlobServiceClient } from "@azure/storage-blob";
import { createHash, randomBytes } from "node:crypto";
import type { Veil } from "../hidden/api.ts";

export type State = "waiting" | "approved" | "rejected" | "deleting";
export type Words = { year: string; text: string };
export type Tag = {
  id: string;
  person: string;
  // Percentages of the picture: the left and top edge, the width and the height.
  x: number;
  y: number;
  w: number;
  h: number;
  account: string;
  by: string;
  at: number;
};
export type Picture = Words & {
  id: string;
  state: State;
  // Goes up with every change. An approval counts only for the version that the owner saw.
  rev: number;
  account: string;
  by: string;
  at: number;
  // Random for every attempt, so a repeated upload can never replace a file that was approved.
  file: string;
  size: number;
  sha256: string;
  thumbSha256: string;
  width: number;
  height: number;
  tags: Tag[];
  // A newer text of an approved picture, waiting for the owner.
  next?: Words & { at: number };
};
export type Portrait = {
  person: string;
  picture: string;
  // The file of the cut-out, under portraits/.
  file: string;
  sha256: string;
  // The chosen square, in percentages of the picture's width and height.
  x: number;
  y: number;
  w: number;
  h: number;
  at: number;
};
export type Step = { at: number; account: string; by: string; what: string; person?: string; tag?: string };
export const picturesContainer = "pictures";
export const newId = (kind: string) => kind + "-" + randomBytes(16).toString("hex");
export const hash = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const status = (e: any) => e?.statusCode as number | undefined;
const attempts = 25;
const wait = (i: number) => new Promise((r) => setTimeout(r, Math.random() * Math.min(20 * i, 200)));
const P = "p";
const row = (key: string, data: object) => ({ partitionKey: P, rowKey: key, data: JSON.stringify(data) });
export type Pictures = ReturnType<typeof openPictures>;

export function openPictures(storage: string) {
  const retryOptions = { maxRetries: 1, retryDelayInMs: 200 };
  // The table and the private container are created on first use.
  const table = TableClient.fromConnectionString(storage, "pictures", {
    allowInsecureConnection: /(^|;)DefaultEndpointsProtocol=http;/i.test(storage),
    retryOptions,
  });
  const blobs = BlobServiceClient.fromConnectionString(storage, {
    retryOptions: { maxTries: 2, retryDelayInMs: 200 },
  }).getContainerClient(picturesContainer);
  let ready: Promise<unknown> | undefined;
  const open = () =>
    (ready ??= Promise.all([table.createTable(), blobs.createIfNotExists()]).catch((e) => {
      ready = undefined;
      throw e;
    }));
  async function get<T>(key: string): Promise<{ etag: string; data: T } | undefined> {
    await open();
    try {
      const r = await table.getEntity<any>(P, key);
      return { etag: r.etag, data: JSON.parse(r.data) };
    } catch (e) {
      if (status(e) === 404) return;
      throw e;
    }
  }
  async function list<T>(kind: "a" | "l" | "r", under = "") {
    await open();
    const from = kind + "~" + under,
      all: T[] = [];
    // "~" is the last plain character, so this is the range of one kind, or of one picture.
    for await (const r of table.listEntities<any>({
      queryOptions: { filter: odata`PartitionKey eq ${P} and RowKey ge ${from} and RowKey lt ${from + "~~"}` },
    }))
      all.push(JSON.parse(r.data));
    return all;
  }
  // Runs `work` until its transaction is saved with no rival write in between.
  // `work` returns the actions and the answer, or no actions when there is nothing to save.
  async function together<T>(work: () => Promise<{ actions: TransactionAction[]; answer: T }>) {
    for (let i = 1; i <= attempts; i++) {
      const { actions, answer } = await work();
      if (!actions.length) return answer;
      try {
        await table.submitTransaction(actions);
        return answer;
      } catch (e) {
        if (![404, 409, 412].includes(status(e)!)) throw e;
        await wait(i);
      }
    }
    throw Error("Too many parallel changes");
  }
  const put = (key: string, data: object, etag?: string): TransactionAction =>
    etag ? ["update", row(key, data), "Replace", { etag }] : ["create", row(key, data)];
  // The library sends no condition with a deletion inside a transaction. So a deletion always goes
  // together with a conditional update of the count, and it never stands alone.
  const remove = (key: string): TransactionAction => ["delete", { partitionKey: P, rowKey: key }];
  const line = (picture: string, step: Step): TransactionAction =>
    put("l~" + picture + "~" + String(step.at).padStart(15, "0") + "-" + randomBytes(4).toString("hex"), {
      picture,
      ...step,
    });
  const bytes = async (name: string) => {
    try {
      return await blobs.getBlobClient(name).downloadToBuffer();
    } catch (e) {
      if (status(e) === 404) return;
      throw e;
    }
  };
  const upload = (name: string, content: Buffer, type: string) =>
    blobs.getBlockBlobClient(name).uploadData(content, {
      blobHTTPHeaders: { blobContentType: type },
      conditions: { ifNoneMatch: "*" },
    });
  const count = async () => (await get<{ count: number }>("c")) || { etag: undefined, data: { count: 0 } };
  const files = (p: Picture) => ["files/" + p.file, "thumbs/" + p.file];

  const store = {
    bytes,
    all: () => list<Picture>("a"),
    portraits: async () => (await list<Portrait>("r")).filter((r) => r.picture),
    history: () => list<Step & { picture: string }>("l"),
    picture: async (id: string) => (await get<Picture>("a~" + id))?.data,
    total: async () => (await count()).data.count,

    // Saves a new picture. "full" when the site holds the most pictures it may hold, "exists" when
    // the same upload was already saved and only its answer got lost, "quota" when this account has
    // reached its own share.
    async add(p: Picture, file: Buffer, thumb: Buffer, max: number, each = Infinity) {
      await open();
      const [f, t] = files(p);
      type Result = "ok" | "full" | "quota" | "exists";
      let result: Result | undefined;
      try {
        await upload(f, file, "image/jpeg");
        await upload(t, thumb, "image/jpeg");
        return (result = await together<Result>(async () => {
          if (await get("a~" + p.id)) return { actions: [], answer: "exists" };
          const c = await count();
          if (c.data.count >= max) return { actions: [], answer: "full" };
          // Read after the count, whose condition fails when another upload was faster.
          if (each < Infinity && (await store.all()).filter((x) => x.account === p.account).length >= each)
            return { actions: [], answer: "quota" };
          return {
            actions: [
              put("c", { count: c.data.count + 1 }, c.etag),
              put("a~" + p.id, p),
              line(p.id, { at: p.at, account: p.account, by: p.by, what: "upload" }),
            ],
            answer: "ok",
          };
        }));
      } finally {
        // After an unclear failure the record decides. If it cannot be read, tidy() cleans up later.
        const saved = result === "ok" ? p : await store.picture(p.id).catch(() => p);
        if (saved?.file !== p.file)
          for (const name of files(p)) await blobs.getBlobClient(name).deleteIfExists().catch(() => {});
      }
    },
    // Changes one picture. `next` returns the new version and what happened, or a refusal.
    change: <E extends string>(
      id: string,
      next: (p: Picture) => { picture: Picture; step?: Step } | E,
    ): Promise<Picture | E | "missing"> =>
      together<Picture | E | "missing">(async () => {
        const old = await get<Picture>("a~" + id);
        if (!old || old.data.state === "deleting") return { actions: [], answer: "missing" };
        const got = next(old.data);
        if (typeof got === "string") return { actions: [], answer: got };
        const picture = { ...got.picture, rev: old.data.rev + 1 };
        return {
          actions: [put("a~" + id, picture, old.etag), ...(got.step ? [line(id, got.step)] : [])],
          answer: picture,
        };
      }),

    // Marks the picture first, so that it is gone for everybody at once, then removes the files,
    // then the records. When a step fails, `finish` can be run again and nothing comes back.
    async finish(id: string) {
      const old = await get<Picture>("a~" + id);
      if (!old) return;
      if (old.data.state !== "deleting") throw Error("Not marked for deletion");
      const mine = (await list<Portrait>("r")).filter((r) => r.picture === id);
      for (const name of [...files(old.data), ...mine.map((r) => "portraits/" + r.file)])
        await blobs.getBlobClient(name).deleteIfExists();
      await together(async () => {
        if (!(await get("a~" + id))) return { actions: [], answer: null };
        const c = await count(),
          actions = [remove("a~" + id), put("c", { count: Math.max(0, c.data.count - 1) }, c.etag)];
        for (const r of mine) {
          const now = await get<Portrait>("r~" + r.person);
          // An empty row instead of a deletion, because this one can carry a condition.
          if (now?.data.picture === id) actions.push(put("r~" + r.person, { person: r.person, picture: "" }, now.etag));
        }
        return { actions, answer: null };
      });
    },
    // One portrait per person. "changed" when the picture is not approved or no longer names them.
    async setPortrait(r: Portrait, image: Buffer, step: Step) {
      await open();
      let old = "",
        result = "";
      try {
        await upload("portraits/" + r.file, image, "image/jpeg");
        result = await together<"ok" | "changed">(async () => {
          const p = await get<Picture>("a~" + r.picture),
            before = await get<Portrait>("r~" + r.person);
          if (p?.data.state !== "approved" || !p.data.tags.some((t) => t.person === r.person)) return { actions: [], answer: "changed" };
          old = before?.data.file || "";
          return {
            actions: [
              put("r~" + r.person, r, before?.etag),
              // Written unchanged, only to fail when the picture is deleted at the same moment.
              put("a~" + r.picture, p.data, p.etag),
              line(r.picture, step),
            ],
            answer: "ok",
          };
        });
        return result as "ok" | "changed";
      } finally {
        const name = result === "ok" ? old : result ? r.file : "";
        if (name) await blobs.getBlobClient("portraits/" + name).deleteIfExists().catch(() => {});
      }
    },
    async clearPortrait(person: string, step: Step) {
      const old = await together<Portrait | undefined>(async () => {
        const r = await get<Portrait>("r~" + person);
        if (!r?.data.picture) return { actions: [], answer: undefined };
        return {
          actions: [put("r~" + person, { person, picture: "" }, r.etag), line(r.data.picture, step)],
          answer: r.data,
        };
      });
      if (old) await blobs.getBlobClient("portraits/" + old.file).deleteIfExists().catch(() => {});
      return !!old;
    },
    // Somebody was deleted. Pictures of them alone go with their files, and their name leaves all the others.
    async forget({ ids, scrub, by }: Veil, now: number) {
      const gone = (id?: string) => !!id && ids.has(id),
        writer = (x: { account: string; by: string }) => by(x.account, x.by);
      for (const p of await store.all()) {
        const touched = p.tags.some((t) => gone(t.person)),
          alone = touched && p.tags.every((t) => gone(t.person)),
          clean = touched ? scrub.near : scrub.far;
        const next: Picture = {
          ...p, by: writer(p), year: clean(p.year), text: clean(p.text), ...(p.next && { next: { ...p.next, year: clean(p.next.year), text: clean(p.next.text) } }),
          tags: p.tags.filter((t) => !gone(t.person)).map((t) => ({ ...t, by: writer(t) })),
          ...(alone && { state: "deleting" as const }),
        };
        if (alone || JSON.stringify(next) !== JSON.stringify(p)) await store.change<"never">(p.id, (now) => ({ picture: now.rev === p.rev ? next : { ...now, tags: now.tags.filter((t) => !gone(t.person)) } }));
        if (alone) await store.finish(p.id);
      }
      await open();
      for await (const r of table.listEntities<any>({ queryOptions: { filter: odata`PartitionKey eq ${P}` } })) {
        const data = JSON.parse(r.data);
        if (r.rowKey!.startsWith("r~") && gone(data.person)) {
          if (data.file) await blobs.getBlobClient("portraits/" + data.file).deleteIfExists();
          await table.deleteEntity(P, r.rowKey!, { etag: r.etag });
        } else if (r.rowKey!.startsWith("l~")) {
          const next = { ...data, by: writer(data), ...(gone(data.person) && { person: ids.get(data.person) }) };
          if (JSON.stringify(next) !== r.data) await table.updateEntity(row(r.rowKey!, next), "Replace", { etag: r.etag });
        }
      }
      await store.tidy(now);
    },
    // Completes deletions that stopped half way and removes files that no record knows.
    async tidy(now: number) {
      await open();
      const all = await store.all();
      for (const p of all) if (p.state === "deleting") await store.finish(p.id);
      const old: string[] = [];
      for await (const b of blobs.listBlobsFlat())
        // A file of an upload that is still running has no record yet.
        if (now - +b.properties.lastModified > 24 * 3_600_000) old.push(b.name);
      if (!old.length) return 0;
      const known = new Set([
        ...(await store.all()).flatMap(files),
        ...(await store.portraits()).map((r) => "portraits/" + r.file),
      ]);
      const stray = old.filter((name) => !known.has(name));
      for (const name of stray) await blobs.getBlobClient(name).deleteIfExists();
      return stray.length;
    },
  };
  return store;
}
