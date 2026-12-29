// People, sessions and counters live in Azure Tables, the archive in a private Blob container.
// Every change that must hold under parallel requests goes through an ETag condition.
import { TableClient, odata } from "@azure/data-tables";
import { BlobServiceClient } from "@azure/storage-blob";
import { sha256 } from "./crypto.ts";
export type Person = {
  id: string;
  email: string;
  name: string;
  // How the visitor explained who they are. Only the owner sees it.
  about: string;
  country: string;
  // Which request waits for the owner.
  pending: "" | "access" | "reset";
  pendingAt: number;
  // The current one-time code. The code itself is never stored.
  approvedAt: number;
  tries: number;
  used: boolean;
  password: string;
  // Replaced with every new password. Sessions of an older epoch are dead.
  epoch: string;
  // Who this account is in the family tree, chosen by the owner. Empty means not linked.
  tree: string;
};
export type Session = {
  person: string;
  id: string;
  epoch: string;
  expires: number;
};
export const personId = (email: string) => sha256(email);
const status = (e: any) => e?.statusCode as number | undefined;
const wait = (attempt: number) =>
  new Promise((r) => setTimeout(r, Math.random() * Math.min(20 * attempt, 200)));
const attempts = 25;
export const archiveContainer = "archive";
export function connect(storage: string) {
  const retryOptions = { maxRetries: 1, retryDelayInMs: 200 };
  const table = (name: string) =>
    TableClient.fromConnectionString(storage, name, {
      allowInsecureConnection: /(^|;)DefaultEndpointsProtocol=http;/i.test(storage),
      retryOptions,
    });
  return {
    people: table("people"),
    sessions: table("sessions"),
    limits: table("limits"),
    archive: BlobServiceClient.fromConnectionString(storage, {
      retryOptions: { maxTries: 2, retryDelayInMs: 200 },
    }).getContainerClient(archiveContainer),
  };
}
export type Store = ReturnType<typeof openStore>;
export function openStore(storage: string) {
  const { people, sessions, limits, archive } = connect(storage);
  let ready: Promise<unknown> | undefined;
  const open = () =>
    (ready ??= Promise.all(
      [people, sessions, limits].map((t) => t.createTable()),
    ).catch((e) => {
      ready = undefined;
      throw e;
    }));
  const toPerson = (row: any): Person => ({
    id: row.rowKey,
    email: row.email,
    name: row.name,
    about: row.about || "",
    country: row.country,
    pending: row.pending,
    pendingAt: row.pendingAt,
    approvedAt: row.approvedAt,
    tries: row.tries,
    used: row.used,
    password: row.password,
    epoch: row.epoch,
    tree: row.tree || "",
  });
  const toRow = ({ id, ...p }: Person) => ({ partitionKey: "p", rowKey: id, ...p });
  async function get(table: TableClient, partition: string, row: string) {
    await open();
    try {
      return await table.getEntity<any>(partition, row);
    } catch (e) {
      if (status(e) === 404) return;
      throw e;
    }
  }
  const person = async (id: string) => {
    const row = await get(people, "p", id);
    return row && toPerson(row);
  };
  // Runs `next` on the current row until its result is saved without a rival write in between.
  // `next` returns undefined to leave the row alone, or "delete".
  async function change(
    id: string,
    next: (p: Person) => Person | "delete" | undefined,
  ): Promise<Person | undefined> {
    for (let i = 1; i <= attempts; i++) {
      const row = await get(people, "p", id);
      if (!row) return;
      const before = toPerson(row),
        after = next(before);
      if (!after) return;
      try {
        if (after === "delete") {
          await people.deleteEntity("p", id, { etag: row.etag });
          return before;
        }
        await people.updateEntity(toRow(after), "Replace", { etag: row.etag });
        return after;
      } catch (e) {
        if (status(e) === 404) return;
        if (status(e) !== 412) throw e;
        await wait(i);
      }
    }
    throw Error("Too many parallel changes");
  }
  async function endSessions(person: string, keep = (_: Session) => false) {
    await open();
    for await (const s of sessions.listEntities<any>({
      queryOptions: { filter: odata`PartitionKey eq ${person}` },
    }))
      if (!keep(toSession(s)))
        await sessions.deleteEntity(s.partitionKey!, s.rowKey!).catch((e) => {
          if (status(e) !== 404) throw e;
        });
  }
  async function sweepLimits(now: number) {
    let left = 50;
    for await (const row of limits.listEntities<any>())
      if (row.ends < now) {
        await limits.deleteEntity(row.partitionKey!, row.rowKey!).catch(() => {});
        if (!--left) return;
      }
  }
  const toSession = (row: any): Session => ({
    person: row.partitionKey,
    id: row.rowKey,
    epoch: row.epoch,
    expires: row.expires,
  });
  return {
    person,
    change,
    // False when a row for this email is already there.
    async add(p: Person) {
      await open();
      try {
        await people.createEntity(toRow(p));
        return true;
      } catch (e) {
        if (status(e) === 409) return false;
        throw e;
      }
    },
    async everyone() {
      await open();
      const all: Person[] = [];
      for await (const row of people.listEntities<any>()) all.push(toPerson(row));
      return all;
    },
    async session(person: string, id: string) {
      const row = await get(sessions, person, id);
      return row && toSession(row);
    },
    async addSession({ person, id, ...rest }: Session) {
      await open();
      await sessions.createEntity({ partitionKey: person, rowKey: id, ...rest });
    },
    async endSession(person: string, id: string) {
      await open();
      await sessions.deleteEntity(person, id).catch((e) => {
        if (status(e) !== 404) throw e;
      });
    },
    endSessions,
    // Counts one attempt. False when the window is full, also when rivals never let us write.
    async allow(kind: string, who: string, max: number, windowMs: number, now: number) {
      await open();
      const slot = Math.floor(now / windowMs),
        rowKey = who + "-" + slot;
      for (let i = 1; i <= attempts; i++) {
        const row = await get(limits, kind, rowKey);
        if (row && row.count >= max) return false;
        try {
          if (row)
            await limits.updateEntity(
              { partitionKey: kind, rowKey, count: row.count + 1, ends: row.ends },
              "Replace",
              { etag: row.etag },
            );
          else {
            await limits.createEntity({
              partitionKey: kind,
              rowKey,
              count: 1,
              ends: (slot + 1) * windowMs,
            });
            // Each new counter clears finished ones, so none outlives the next visits by much.
            await sweepLimits(now).catch(() => {});
          }
          return true;
        } catch (e) {
          if (![404, 409, 412].includes(status(e)!)) throw e;
          await wait(i);
        }
      }
      return false;
    },
    async write(name: string, bytes: Buffer, type: string) {
      await archive.createIfNotExists();
      await archive
        .getBlockBlobClient(name)
        .uploadData(bytes, { blobHTTPHeaders: { blobContentType: type } });
    },
    async prune(prefix: string, keep: Set<string>) {
      let removed = 0;
      for await (const b of archive.listBlobsFlat({ prefix }))
        if (!keep.has(b.name)) {
          await archive.deleteBlob(b.name);
          removed++;
        }
      return removed;
    },
    async read(name: string) {
      const blob = archive.getBlobClient(name);
      try {
        const { contentType } = await blob.getProperties();
        return { type: contentType || "", bytes: await blob.downloadToBuffer() };
      } catch (e) {
        if (status(e) === 404) return;
        throw e;
      }
    },
  };
}
