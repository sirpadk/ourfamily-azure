// Pictures against the real Azurite emulator, with an invented family and generated images only.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { BlobServiceClient } from "@azure/storage-blob";
import { closeTo } from "../online/api/levels.ts";
import { fiction } from "../online/tools/fiction.ts";
import { prepare } from "../online/tools/pack.ts";
import { copyPictures } from "../online/tools/pictures.ts";
import type { Graph } from "../src/graph.ts";
import { createApi } from "../online/api/app.ts";
import { load } from "../src/files.ts";
import { openStore, personId } from "../online/api/store.ts";
import { sha256 } from "../online/api/crypto.ts";
import { pictures } from "../online/pictures/api.ts";
import { choices } from "../online/pictures/labels.ts";
import { limits } from "../online/pictures/limits.ts";
import { openPictures } from "../online/pictures/store.ts";
import { cleanJpeg } from "../online/pictures/jpeg.ts";

const origin = "http://localhost:4321",
  ownerKey = "test-owner-key",
  names = Array.from({ length: 30 }, (_, i) => "pictures" + i),
  secret = randomBytes(32).toString("base64");
let emulator: ChildProcess, ports: number[];
const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });
before(async () => {
  ports = [await freePort(), await freePort(), await freePort()];
  emulator = spawn(
    process.execPath,
    [
      join(import.meta.dirname, "../node_modules/azurite/dist/src/azurite.js"),
      "--inMemoryPersistence", "--silent", "--disableTelemetry",
      "--blobPort", "" + ports[0], "--queuePort", "" + ports[1], "--tablePort", "" + ports[2],
    ],
    { env: { ...process.env, AZURITE_ACCOUNTS: names.map((n) => n + ":" + secret).join(";") } },
  );
  let out = "";
  await new Promise<void>((done, fail) => {
    emulator.once("exit", () => fail(Error("The emulator stopped: " + out)));
    setTimeout(() => fail(Error("The emulator did not start: " + out)), 30_000).unref();
    emulator.stdout!.on("data", (d) => {
      out += d;
      if (/Table service is successfully listening/i.test(out)) done();
    });
    emulator.stderr!.on("data", (d) => (out += d));
  });
});
after(() => void emulator?.kill());

// Lea is Marta in the tree, Tom is Luca, far above her. Noa has an account but no place in the tree.
const places: Record<string, string> = { owner: "", lea: "marta", tom: "luca", noa: "" };
const family = fiction().graph,
  near = (who: string) => closeTo(family, places[who]);
// Somebody that only Lea, only Tom, or both have full access to.
const only = (yes: string, no: string) => [...near(yes)].find((id) => !near(no).has(id))!;
const forLea = only("lea", "tom"),
  forTom = only("tom", "lea");
const accounts = ["owner", "lea", "tom", "noa"];
const jpg = (width = 200, height = 150, color = "#a86") =>
  sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();
let next = 0;
async function site() {
  const account = names[next++];
  const storage = `DefaultEndpointsProtocol=http;AccountName=${account};AccountKey=${secret};BlobEndpoint=http://127.0.0.1:${ports[0]}/${account};TableEndpoint=http://127.0.0.1:${ports[2]}/${account};`;
  const store = openStore(storage),
    own = openPictures(storage);
  const world = { graph: structuredClone(family) as Graph };
  const publish = () => {
    const { tree } = prepare({ ...fiction(), graph: world.graph, files: new Map() });
    return store.write("owner/tree.json", Buffer.from(JSON.stringify(tree)), "application/json");
  };
  await publish();
  let clock = Date.UTC(2030, 0, 1);
  const settings = {
    origin, language: "en" as const, storage, owner: "owner@example.org", owners: ["owner@example.org"], codeSecret: "s".repeat(43),
    ownerKeyHash: sha256(ownerKey), ipHeader: "x-forwarded-for", ipHops: 1,
  };
  const feature = pictures({ storage, store: own });
  const api = createApi({
    settings, store, now: () => clock++, floor: 0, log: () => {},
    countries: join(import.meta.dirname, "../node_modules/@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb"),
    extend: feature.extend, dress: feature.dress,
  });
  const cookies: Record<string, string> = {};
  for (const who of accounts) {
    const id = personId(who + "@example.org");
    await store.add({
      id, email: who + "@example.org", name: who + " account", about: "", tree: places[who], country: "", pending: "", pendingAt: 1,
      approvedAt: 5, tries: 0, used: true, password: "set", epoch: "e",
    });
    await store.addSession({ person: id, id: sha256(who), epoch: "e", expires: clock + 1e10 });
    cookies[who] = "__Host-family=" + id + "." + who;
  }
  async function call(who: string, path: string, body?: unknown) {
    const form = body instanceof FormData;
    const res = await api.fetch(
      new Request(origin + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          ...(who === "key" ? { "X-Owner-Key": ownerKey } : { Cookie: cookies[who] || "", Origin: origin, "X-Family": "1" }),
          ...(body && !form ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
      }),
    );
    const bytes = Buffer.from(await res.arrayBuffer());
    let json: any;
    try {
      json = JSON.parse(bytes.toString());
    } catch {}
    return { status: res.status, json, bytes, headers: res.headers };
  }
  async function upload(who: string, more: { file?: Buffer; thumb?: Buffer; year?: string; text?: string; key?: string } = {}) {
    const form = new FormData();
    form.set("key", more.key ?? randomBytes(16).toString("hex"));
    form.set("year", more.year ?? "");
    form.set("text", more.text ?? "");
    form.set("file", new File([new Uint8Array(more.file ?? (await jpg()))], "a.jpg"));
    form.set("thumb", new File([new Uint8Array(more.thumb ?? (await jpg(80, 60)))], "t.jpg"));
    return call(who, "pictures/upload", form);
  }
  const approve = async (id: string) => {
    const p = (await call("owner", "owner/pictures")).json.items.find((p: any) => p.id === id);
    const r = await call("owner", "owner/pictures/decide", { id, rev: p.rev, to: "approved" });
    assert.equal(r.status, 200);
  };
  // An approved picture that both Lea and Tom may see.
  const shared = async (who = "lea", more = {}, on = [forLea, forTom]) => {
    const { id } = (await upload(who, more)).json.item;
    for (const person of on) assert.equal((await call(who, "pictures/tag", { id, person, ...spot })).status, 200);
    await approve(id);
    return id as string;
  };
  const list = async (who: string) => (await call(who, "pictures")).json;
  const portrait = async (who: string, person: string, picture: string) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ person, picture, x: 10, y: 10, w: 30, h: 40 })) form.set(k, "" + v);
    form.set("image", new File([new Uint8Array(await jpg(160, 160))], "p.jpg"));
    return call(who, "owner/pictures/portrait", form);
  };
  const blobs = async () => {
    const all: string[] = [];
    for await (const b of BlobServiceClient.fromConnectionString(storage).getContainerClient("pictures").listBlobsFlat()) all.push(b.name);
    return all;
  };
  const tree = async (who: string) => (await call(who, "tree")).json;
  return { call, upload, approve, shared, list, portrait, blobs, own, world, publish, tree, api, skip: (ms: number) => (clock += ms) };
}
const spot = { x: 10, y: 20, w: 15, h: 18 };

test("nobody reaches a picture without signing in", async () => {
  const s = await site();
  const id = await s.shared();
  for (const path of ["pictures", "pictures/file/" + id, "pictures/thumb/" + id, "file/" + id, "owner/pictures"])
    assert.equal((await s.call("nobody", path)).status, 401, path);
  for (const path of ["upload", "text", "tag", "untag", "delete"])
    assert.equal((await s.call("nobody", "pictures/" + path, { id })).status, 401, path);
  for (const path of ["decide", "words", "portrait", "portrait/clear"])
    assert.equal((await s.call("lea", "owner/pictures/" + path, { id })).status, 403, path);
  assert.equal((await s.call("lea", "owner/pictures/file/" + id)).status, 403);
  assert.equal((await s.call("lea", "owner/pictures/history")).status, 403);
});

test("a picture opens to the close family of those named on it, and to nobody else", async () => {
  const s = await site();
  const up = await s.upload("lea", { year: "ca.  1930", text: "At the\u202e harbour\r\n<b>1</b>" });
  assert.equal(up.status, 200);
  const { id, state, year, text } = up.json.item;
  assert.deepEqual([state, year, text], ["waiting", "ca. 1930", "At the  harbour\n<b>1</b>"]);
  const reads = ["pictures/file/" + id, "pictures/thumb/" + id];
  const sees = async (who: string, yes: boolean, inTree = yes) => {
    const tree = await s.tree(who);
    assert.equal((await s.list(who)).items.some((p: any) => p.id === id), yes, who + " list");
    assert.equal(tree.graph.media.some((m: any) => m.id === id), inTree, who + " tree");
    assert.equal(tree.attached.includes(id), inTree, who + " attached");
    for (const path of reads) assert.equal((await s.call(who, path)).status, yes ? 200 : 404, who + path);
    for (const path of ["file/" + id, "file/" + id + "?preview=1"])
      assert.equal((await s.call(who, path)).status, inTree ? 200 : 404, who + path);
  };
  const tag = (who: string, person: string) => s.call(who, "pictures/tag", { id, person, ...spot });
  assert.equal((await tag("lea", forLea)).status, 200);
  await sees("lea", true, false);
  await sees("owner", true, false);
  await sees("tom", false);
  await sees("noa", false);
  for (const [path, body] of [["text", { id, year: "", text: "x" }], ["tag", { id, person: "rosa", ...spot }], ["untag", { id, tag: "t" }], ["delete", { id }]] as const)
    assert.equal((await s.call("tom", "pictures/" + path, body)).status, 404, path);
  // The uploader changes something after the owner opened the page, so his approval does not count.
  const seen = (await s.call("owner", "owner/pictures")).json.items[0];
  await s.call("lea", "pictures/text", { id, year, text: "At the harbour" });
  assert.equal((await s.call("owner", "owner/pictures/decide", { id, rev: seen.rev, to: "approved" })).status, 409);
  await s.approve(id);
  // Approved, but only Lea's side of the family is on it.
  await sees("lea", true);
  await sees("tom", false);
  await sees("noa", false);
  // A new name opens it to that family at once.
  assert.equal((await tag("lea", forTom)).status, 200);
  await sees("tom", true);
  await sees("noa", false);
  const got = (await s.list("tom")).items[0];
  assert.deepEqual([got.state, got.mine, got.tags.map((t: any) => t.person)], ["approved", false, [forLea, forTom]]);
  assert.equal(got.tags[0].by, undefined);
  const row = (await s.tree("tom")).graph.media.find((m: any) => m.id === id);
  assert.deepEqual([row.caption, row.kind, row.people], ["At the harbour (ca. 1930)", "photo", [forLea, forTom]]);
  const file = await s.call("tom", reads[0]);
  assert.equal(file.headers.get("Content-Type"), "image/jpeg");
  assert.match(file.headers.get("Cache-Control")!, /private, no-store/);
  // Whoever takes the last name of his own family away closes the picture for himself.
  const out = await s.call("tom", "pictures/untag", { id, tag: got.tags[1].id });
  assert.deepEqual([out.status, out.json], [200, { closed: true }]);
  await sees("tom", false);
  // Without any name it stays with the uploader and the owner.
  await s.call("lea", "pictures/untag", { id, tag: got.tags[0].id });
  await sees("lea", true);
  await sees("owner", true);
  await sees("tom", false);
  // The owner can take the approval back.
  await tag("lea", forTom);
  const p = (await s.call("owner", "owner/pictures")).json.items[0];
  assert.equal((await s.call("key", "owner/pictures/decide", { id, rev: p.rev, to: "rejected" })).status, 200);
  await sees("tom", false);
  assert.equal((await s.list("lea")).items[0].state, "rejected");
});

test("a changed text of an approved picture waits, and the approved text stays", async () => {
  const s = await site();
  const id = await s.shared("lea", { year: "1930", text: "Old" });
  assert.equal((await s.call("tom", "pictures/text", { id, year: "1", text: "Mine" })).status, 403);
  await s.call("lea", "pictures/text", { id, year: "1931", text: "New" });
  const lea = (await s.list("lea")).items[0],
    tom = (await s.list("tom")).items[0];
  assert.deepEqual([lea.text, lea.next.text, lea.next.year], ["Old", "New", "1931"]);
  assert.deepEqual([tom.text, tom.year, "next" in tom], ["Old", "1930", false]);
  assert.equal((await s.call("owner", "owner/pictures/words", { id, at: 5, accept: true })).status, 409);
  await s.call("owner", "owner/pictures/words", { id, at: lea.next.at, accept: true });
  assert.deepEqual((await s.list("tom")).items[0].text, "New");
  await s.call("lea", "pictures/text", { id, year: "", text: "Third" });
  await s.call("owner", "owner/pictures/words", { id, at: (await s.list("lea")).items[0].next.at, accept: false });
  assert.deepEqual([(await s.list("lea")).items[0].text, (await s.list("lea")).items[0].next], ["New", undefined]);
  await s.call("owner", "pictures/text", { id, year: "", text: "Owner" });
  assert.equal((await s.list("tom")).items[0].text, "Owner");
  assert.equal((await s.call("lea", "pictures/text", { id, year: "", text: "x".repeat(limits.text + 1) })).status, 400);
});

test("the list of names holds what the tree shows and tells equal names apart", async () => {
  const s = await site();
  const add = (id: string, name: string, more = {}) => s.world.graph.people.push({ id, name, ...more } as any);
  add("dana1", "Dana Marin", { born: "about 1901" });
  add("dana2", "Dana Marin", { born: "3 May 1934", summary: "a long story" });
  add("dana3", "Dana Marin");
  add("secret", "Hidden Person", { private: true });
  await s.publish();
  const { people } = await s.list("tom");
  const danas = people.filter((p: any) => p.name === "Dana Marin");
  assert.deepEqual(danas.map((p: any) => p.label[1]), ["Dana Marin (1901)", "Dana Marin (1934)", "Dana Marin"]);
  assert.doesNotMatch(JSON.stringify(people), /May|story|"secret"/);
  assert.ok((await s.list("owner")).people.some((p: any) => p.id === "secret"));
  const all = choices(s.world.graph).map((p) => p.label[0]);
  assert.equal(new Set(all).size, all.length);
});

test("everybody who sees a picture can name the people on it, and every step is recorded", async () => {
  const s = await site();
  const id = await s.shared("lea", {}, []);
  await s.call("lea", "pictures/tag", { id, person: forLea, ...spot });
  await s.call("lea", "pictures/tag", { id, person: forTom, ...spot });
  add();
  await s.publish();
  const tag = (who: string, person: string, at = spot) => s.call(who, "pictures/tag", { id, person, ...at });
  function add() {
    s.world.graph.people.push({ id: "secret", name: "Hidden Person", private: true } as any);
  }
  // Several people name faces at the same moment and nobody's name is lost.
  const many = s.world.graph.people.filter((p) => !p.private && ![forLea, forTom].includes(p.id)).slice(0, 8);
  const done = await Promise.all(many.map((p, i) => tag(accounts[i % 3], p.id)));
  assert.deepEqual(done.map((r) => r.status), many.map(() => 200));
  const { tags } = (await s.list("tom")).items[0];
  assert.equal(tags.length, many.length + 2);
  assert.deepEqual([tags[0].x, tags[0].y, tags[0].w, tags[0].h], [10, 20, 15, 18]);
  assert.equal((await tag("tom", many[0].id)).json.error, "already");
  for (const wrong of ["ghost", "secret"]) assert.equal((await tag("tom", wrong)).json.error, "person");
  assert.equal((await tag("tom", many[0].id, { ...spot, x: 95 })).status, 400);
  assert.equal((await tag("tom", many[0].id, { ...spot, w: 0 })).status, 400);
  assert.equal((await s.call("tom", "pictures/tag", { id, person: many[0].id, name: "Free text", ...spot })).status, 400);
  // Two people remove the same name: one of them is told that it changed.
  const gone = await Promise.all(["lea", "tom"].map((who) => s.call(who, "pictures/untag", { id, tag: tags[0].id })));
  assert.deepEqual(gone.map((r) => r.status).sort(), [200, 409]);
  const log = (await s.call("owner", "owner/pictures/history")).json.items;
  assert.equal(log.filter((l: any) => l.what === "tag").length, many.length + 2);
  const out = log.find((l: any) => l.what === "untag");
  assert.deepEqual([out.person, out.tag, /lea|tom/.test(out.by)], [tags[0].person, tags[0].id, true]);
  // Somebody leaves the tree: the picture stays, the name is hidden, the owner is told.
  const left = tags[2].person;
  s.world.graph.people = s.world.graph.people.filter((p) => p.id !== left);
  s.world.graph.relationships = s.world.graph.relationships.filter((r) => r.from !== left && r.to !== left);
  s.world.graph.events = [];
  s.world.graph.media = [];
  await s.publish();
  assert.equal((await s.list("tom")).items[0].tags.some((t: any) => t.person === left), false);
  assert.equal((await s.call("tom", "pictures/untag", { id, tag: tags[2].id })).status, 409);
  const told = (await s.call("owner", "owner/pictures")).json.items[0].tags.filter((t: any) => t.gone);
  assert.deepEqual(told.map((t: any) => t.person), [left]);
});

test("only the uploader and the owner delete, and everything goes together", async () => {
  const s = await site();
  const id = await s.shared("lea"),
    other = await s.shared("lea");
  assert.equal((await s.portrait("owner", forLea, id)).status, 200);
  assert.equal((await s.call("tom", "pictures/delete", { id })).status, 403);
  assert.equal((await s.blobs()).length, 5);
  assert.deepEqual((await s.call("lea", "pictures/delete", { id })).json, { ok: true });
  assert.equal((await s.blobs()).length, 2);
  assert.deepEqual(await s.own.portraits(), []);
  assert.equal(await s.own.total(), 1);
  assert.equal((await s.call("lea", "pictures/delete", { id })).status, 404);
  // The files resist. The picture is gone for everybody at once and the rest follows later.
  const finish = s.own.finish;
  s.own.finish = async () => { throw Error("storage"); };
  assert.deepEqual((await s.call("owner", "pictures/delete", { id: other })).json, { ok: true, later: true });
  s.own.finish = finish;
  for (const who of ["lea", "owner"]) {
    assert.equal((await s.list(who)).items.length, 0);
    assert.equal((await s.call(who, "pictures/file/" + other)).status, 404);
  }
  assert.equal((await s.blobs()).length, 2);
  await s.call("owner", "owner/pictures");
  assert.deepEqual([await s.blobs(), await s.own.total()], [[], 0]);
});

test("wrong files are refused and leave nothing behind", async () => {
  const s = await site();
  const bad = async (more: object, status: number, error: string) => {
    const r = await s.upload("lea", more);
    assert.deepEqual([r.status, r.json.error], [status, error]);
  };
  await bad({ file: Buffer.from("<svg onload=alert(1)></svg>") }, 400, "format");
  await bad({ file: Buffer.from("GIF89a..............") }, 400, "format");
  await bad({ file: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic\0\0\0\0mif1heic")]) }, 400, "heic");
  await bad({ file: await jpg(limits.side + 1, 20) }, 413, "pixels");
  await bad({ thumb: await jpg(limits.thumbSide + 1, 20) }, 400, "format");
  await bad({ key: "x" }, 400, "input");
  await bad({ year: "y".repeat(limits.year + 1) }, 400, "input");
  assert.deepEqual([await s.blobs(), await s.own.total()], [[], 0]);
});

test("the limits hold when uploads arrive together", async () => {
  const s = await site();
  const { total, uploadsPerHour } = limits;
  try {
    limits.total = 3;
    const all = await Promise.all(Array.from({ length: 6 }, () => s.upload("lea")));
    assert.deepEqual(all.map((r) => r.status).sort(), [200, 200, 200, 409, 409, 409]);
    assert.equal((await s.blobs()).length, 6);
    // The same upload sent again after a lost answer is saved once.
    limits.total = 9;
    const key = "ab".repeat(16);
    const twice = await Promise.all([1, 2, 3].map(() => s.upload("tom", { key })));
    assert.equal(new Set(twice.map((r) => r.json.item.id)).size, 1);
    assert.deepEqual([await s.own.total(), (await s.blobs()).length], [4, 8]);
  } finally {
    Object.assign(limits, { total, uploadsPerHour });
  }
  s.skip(3_600_000);
  const fresh = await site();
  for (let i = 0; i < limits.uploadsPerHour; i++) assert.equal((await fresh.upload("lea", { key: "x" })).status, 400);
  assert.equal((await fresh.upload("lea")).status, 429);
  assert.equal((await fresh.upload("tom")).status, 200);
  fresh.skip(3_600_000);
  assert.equal((await fresh.upload("lea")).status, 200);
});

test("one relative cannot fill the site, also with uploads that arrive together", async () => {
  const s = await site(),
    { each } = limits;
  try {
    limits.each = 2;
    const all = await Promise.all(Array.from({ length: 4 }, () => s.upload("lea")));
    assert.deepEqual(all.map((r) => r.json.error || "ok").sort(), ["ok", "ok", "quota", "quota"]);
    assert.equal((await s.blobs()).length, 4);
    assert.equal((await s.upload("tom")).status, 200);
    for (let i = 0; i < 3; i++) assert.equal((await s.upload("owner")).status, 200);
  } finally {
    limits.each = each;
  }
});

test("portraits belong to the owner and go with the picture and the name", async () => {
  const s = await site();
  const id = (await s.upload("lea")).json.item.id;
  await s.call("lea", "pictures/tag", { id, person: forLea, ...spot });
  const seen = async (who: string) =>
    (await s.tree(who)).graph.media.find((m: any) => m.id.startsWith("r-") && m.people[0] === forLea)?.id;
  assert.equal((await s.portrait("lea", forLea, id)).status, 403);
  assert.equal((await s.portrait("owner", forLea, id)).json.error, "unapproved");
  assert.equal((await s.portrait("owner", "ghost", id)).json.error, "person");
  await s.approve(id);
  assert.equal((await s.portrait("owner", forTom, id)).json.error, "unapproved", "not named on it");
  assert.equal((await s.portrait("owner", forLea, id)).status, 200);
  const first = await seen("lea");
  assert.equal((await s.call("lea", "file/" + first + "?preview=1")).status, 200);
  // Tom knows only her name and years, so he gets no face either, even when he sees the picture.
  const { item } = (await s.call("lea", "pictures/tag", { id, person: forTom, ...spot })).json;
  assert.equal(await seen("tom"), undefined);
  assert.equal((await s.call("tom", "file/" + first)).status, 404);
  assert.equal((await s.call("nobody", "file/" + first)).status, 401);
  // One face per person in the tree.
  assert.equal((await s.tree("owner")).graph.media.filter((m: any) => m.kind === "portrait" && m.people[0] === forLea).length, 1);
  assert.equal((await s.portrait("key", forLea, id)).status, 200);
  assert.notEqual(await seen("lea"), first);
  assert.equal((await s.call("lea", "file/" + first)).status, 404);
  assert.equal((await s.blobs()).filter((n) => n.startsWith("portraits/")).length, 1);
  await s.call("lea", "pictures/untag", { id, tag: item.tags[0].id });
  assert.equal(await seen("lea"), undefined);
  await s.call("lea", "pictures/tag", { id, person: forLea, ...spot });
  assert.ok(await seen("lea"));
  assert.equal((await s.call("owner", "owner/pictures/portrait/clear", { person: forLea })).status, 200);
  assert.equal(await seen("owner"), undefined);
  // A portrait chosen while the picture is deleted never points to a missing picture.
  await Promise.all([s.portrait("owner", forLea, id), s.call("lea", "pictures/delete", { id })]);
  await s.call("owner", "owner/pictures");
  assert.deepEqual([await s.own.portraits(), await s.blobs()], [[], []]);
});

test("a saved picture holds no camera details", async () => {
  const s = await site();
  const file = await sharp(await jpg(120, 90))
    .withExif({ IFD0: { Make: "SecretCamera", Copyright: "Somebody" } })
    .jpeg()
    .toBuffer();
  assert.ok(file.includes("SecretCamera"));
  const { id } = (await s.upload("lea", { file: Buffer.concat([file, Buffer.from("hidden tail")]) })).json.item;
  const { bytes } = await s.call("lea", "pictures/file/" + id);
  assert.ok(!bytes.includes("SecretCamera") && !bytes.includes("hidden tail"));
  const [a, b] = await Promise.all([file, bytes].map((x) => sharp(x).raw().toBuffer()));
  assert.ok(a.equals(b), "the same picture");
  // Every shape that a browser can write.
  for (const more of [{ progressive: true }, { chromaSubsampling: "4:4:4" }]) {
    const x = await sharp(file).jpeg(more).toBuffer(),
      clean = cleanJpeg(x);
    assert.deepEqual([clean.width, clean.height], [120, 90]);
    assert.ok((await sharp(clean.bytes).raw().toBuffer()).equals(await sharp(x).raw().toBuffer()));
  }
  assert.throws(() => cleanJpeg(file.subarray(0, file.length - 40)), /format/);
});

test("approved pictures are copied to the archive and never sent back", async () => {
  const s = await site();
  const id = await s.shared("lea", { year: "1930", text: "Harbour" });
  await s.upload("lea");
  const root = mkdtempSync(join(tmpdir(), "pictures-"));
  const real = globalThis.fetch;
  try {
    const save = (name: string, value: object) => writeFileSync(join(root, name), JSON.stringify(value));
    save("family.json", { version: 2, title: "Marin" });
    mkdirSync(join(root, "people"));
    for (const p of [forLea, forTom]) save("people/" + p + ".json", { id: p, name: p });
    globalThis.fetch = (async (url: string, o: any) => s.api.fetch(new Request(url, { headers: o.headers }))) as any;
    const site = { origin, key: ownerKey };
    assert.deepEqual(await copyPictures(root, site), { added: 1, changed: 0, same: 0, gone: [] });
    assert.deepEqual(await copyPictures(root, site), { added: 0, changed: 0, same: 1, gone: [] });
    const row = JSON.parse(readFileSync(join(root, "media", id + ".json"), "utf8"));
    assert.deepEqual([row.caption, row.people], ["Harbour (1930)", [forLea, forTom]]);
    assert.deepEqual(readdirSync(join(root, "media")), [id + ".json"]);
    const saved = load(root);
    assert.ok(saved.files.has(id));
    assert.deepEqual(prepare(saved).attached, []);
    await s.call("owner", "pictures/text", { id, year: "1931", text: "Harbour" });
    assert.equal((await copyPictures(root, site)).changed, 1);
    await s.call("lea", "pictures/delete", { id });
    assert.deepEqual((await copyPictures(root, site)).gone, [id]);
    assert.ok(load(root).files.has(id), "the copy stays");
  } finally {
    globalThis.fetch = real;
    rmSync(root, { recursive: true, force: true });
  }
});
