// Changes from relatives against the real Azurite emulator, with the invented family only.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createServer as netServer } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeTo } from "../online/api/levels.ts";
import { createApi } from "../online/api/app.ts";
import { sha256 } from "../online/api/crypto.ts";
import { openStore, personId } from "../online/api/store.ts";
import { changes, limits } from "../online/changes/api.ts";
import { newPersonId, read, write } from "../online/changes/facts.ts";
import { copyChanges } from "../online/tools/changes.ts";
import { fiction } from "../online/tools/fiction.ts";
import { prepare } from "../online/tools/pack.ts";
import { load } from "../src/files.ts";
import { groups, merge, empty, type Graph } from "../src/graph.ts";

const origin = "http://localhost:4321",
  ownerKey = "test-owner-key",
  names = Array.from({ length: 30 }, (_, i) => "changes" + i),
  secret = randomBytes(32).toString("base64");
let emulator: ChildProcess, ports: number[];
const freePort = () =>
  new Promise<number>((done) => {
    const s = netServer().listen(0, "127.0.0.1", () => {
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

// Dan and Lea are brother and sister, children of Marta. Kim is Marta's grandchild, Tom is far away.
const family = (() => {
  const g = fiction().graph as Graph;
  const more = {
    people: [
      { id: "lea", name: "Lea Serra", born: "12.3.1984" },
      { id: "dan", name: "Dan Serra", born: "1986" },
      { id: "kim", name: "Kim Serra" },
    ],
    relationships: [
      { id: "t1", from: "marta", to: "lea", kind: "parent" },
      { id: "t2", from: "marta", to: "dan", kind: "parent" },
      { id: "t3", from: "dan", to: "kim", kind: "parent" },
    ],
    places: [{ id: "haifa", name: "Haifa", aliases: ["חיפה"], lat: 32.8, lng: 35 }],
    events: [
      { id: "lea-birth", people: ["lea"], kind: "birth", date: "12.3.1984", year: 1984, text: "Lea was born in Haifa in 1984.", locations: [{ place: "haifa", role: "site" }], status: "reported" },
      { id: "dan-birth", people: ["dan"], kind: "birth", date: "1986", text: "Dan was born.", status: "documented" },
    ],
  };
  return merge(g, more);
})();
const places: Record<string, string> = { owner: "", lea: "lea", dan: "dan", kim: "kim", tom: "luca", noa: "" };
async function site() {
  const account = names[next++];
  const storage = `DefaultEndpointsProtocol=http;AccountName=${account};AccountKey=${secret};BlobEndpoint=http://127.0.0.1:${ports[0]}/${account};TableEndpoint=http://127.0.0.1:${ports[2]}/${account};`;
  const store = openStore(storage),
    feature = changes({ storage });
  const publish = (graph: Graph) =>
    store.write("owner/tree.json", Buffer.from(JSON.stringify(prepare({ ...fiction(), graph, files: new Map() }).tree)), "application/json");
  await publish(family);
  let clock = Date.UTC(2030, 0, 1);
  const settings = {
    origin, language: "en" as const, storage, owner: "owner@example.org", owners: ["owner@example.org"], codeSecret: "s".repeat(43),
    ownerKeyHash: sha256(ownerKey), ipHeader: "x-forwarded-for", ipHops: 1,
  };
  const api = createApi({
    settings, store, now: () => clock++, floor: 0, log: () => {},
    countries: join(import.meta.dirname, "../node_modules/@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb"),
    extend: feature.extend, dress: feature.dress, revise: feature.revise,
  });
  const cookies: Record<string, string> = {};
  const join_ = async (who: string, tree: string) => {
    const id = personId(who + "@example.org");
    await store.add({
      id, email: who + "@example.org", name: who + " account", about: "", tree, country: "", pending: "", pendingAt: 1,
      approvedAt: 5, tries: 0, used: true, password: "set", epoch: "e",
    });
    await store.addSession({ person: id, id: sha256(who), epoch: "e", expires: clock + 1e10 });
    cookies[who] = "__Host-family=" + id + "." + who;
  };
  for (const who of Object.keys(places)) await join_(who, places[who]);
  async function call(who: string, path: string, body?: unknown) {
    const res = await api.fetch(
      new Request(origin + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          ...(who === "key" ? { "X-Owner-Key": ownerKey } : { Cookie: cookies[who] || "", Origin: origin, "X-Family": "1" }),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: res.status, json: (await res.json()) as any };
  }
  const send = (who: string, more: object) => call(who, "changes/send", { key: randomBytes(16).toString("hex"), ...more });
  const set = async (who: string, person: string, field: string, value: string, how = "") => {
    const r = await send(who, { kind: "field", person, field, value, how });
    return r.json.state || r.json.error;
  };
  const seen = async (who: string, person: string, field: any) => read((await call(who, "tree")).json.graph, person, field);
  const queue = async () => (await call("owner", "owner/changes")).json.items as any[];
  const last = async () => (await queue()).filter((c) => !c.restored).at(-1);
  const decide = async (c: any, to: string, more = {}) => call("owner", "owner/changes/decide", { id: c.id, rev: c.rev, to, ...(c.kind === "field" && { current: c.current }), ...more });
  return { call, send, set, seen, queue, last, decide, publish, api, join: join_ };
}
let next = 0;

test("the invented family has the ties that these tests need", () => {
  assert.ok(closeTo(family, "lea").has("dan") && closeTo(family, "kim").has("marta"));
  assert.ok(!closeTo(family, "lea").has("luca"));
});
test("nobody sends, reads or decides without the right to", async () => {
  const s = await site();
  for (const path of ["changes", "changes/person/lea", "owner/changes"]) assert.equal((await s.call("nobody", path)).status, 401, path);
  for (const path of ["send", "answer", "withdraw", "undo"]) assert.equal((await s.call("nobody", "changes/" + path, {})).status, 401, path);
  assert.equal((await s.call("lea", "owner/changes")).status, 403);
  await s.set("lea", "dan", "job", "Baker");
  const c = await s.last();
  assert.equal((await s.call("lea", "owner/changes/decide", { id: c.id, rev: c.rev, to: "accepted" })).status, 403);
  // Somebody else's suggestion does not exist for Dan.
  for (const path of ["withdraw", "undo"]) assert.equal((await s.call("dan", "changes/" + path, { id: c.id, rev: c.rev })).status, 404);
  assert.equal((await s.call("dan", "changes/answer", { id: c.id, rev: c.rev, text: "x" })).status, 404);
  assert.deepEqual((await s.call("dan", "changes")).json.items, []);
  assert.deepEqual((await s.call("dan", "tree")).json.changes.waiting, []);
});
test("a relative changes their own card at once, and it can be taken back", async () => {
  const s = await site();
  assert.equal(await s.set("lea", "lea", "birthplace", "Safed", "my mother told me"), "accepted");
  assert.equal(await s.seen("dan", "lea", "birthplace"), "Safed");
  const t = (await s.call("dan", "tree")).json;
  assert.match(t.graph.events.find((e: any) => e.id === "lea-birth").text, /born in Safed/);
  assert.deepEqual(t.changes.told.map((x: any) => [x.person, x.field, x.by]), [["lea", "birthplace", "lea account"]]);
  assert.match(JSON.stringify(t.graph.sources), /my mother told me/);
  assert.equal(await s.set("lea", "lea", "birthplace", "Safed"), "same");
  assert.equal(await s.set("lea", "lea", "birthplace", "Acre"), "accepted");
  const [now, first] = (await s.call("lea", "changes")).json.items;
  assert.equal(first.undo, false, "only the newest version can be taken back");
  assert.equal((await s.call("lea", "changes/undo", { id: now.id, rev: now.rev })).status, 200);
  assert.equal(await s.seen("lea", "lea", "birthplace"), "Safed");
  assert.equal((await s.call("lea", "changes/undo", { id: now.id, rev: now.rev })).status, 409);
  const back = (await s.call("lea", "changes")).json.items.find((c: any) => c.id === first.id);
  await s.call("lea", "changes/undo", { id: back.id, rev: back.rev });
  assert.equal(await s.seen("lea", "lea", "birthplace"), "Haifa");
  assert.equal(await s.set("lea", "lea", "job", "Teacher"), "accepted");
  assert.equal(await s.set("lea", "lea", "job", ""), "accepted");
  assert.equal(await s.seen("dan", "lea", "job"), "");
});
test("documents, other relatives, siblings who differ and living parents wait for the owner", async () => {
  const s = await site();
  const why = async (who: string, person: string, field: string, value: string) => {
    const r = (await s.send(who, { kind: "field", person, field, value })).json;
    return r.state === "accepted" ? "" : r.reason;
  };
  assert.equal(await why("dan", "dan", "born", "1985"), "documented");
  assert.equal(await s.seen("dan", "dan", "born"), "1986");
  assert.equal(await why("lea", "dan", "job", "Baker"), "notYours");
  assert.equal(await why("lea", "lea", "died", "2020"), "death");
  assert.equal(await why("kim", "marta", "job", "Singer"), "notYours");
  assert.equal(await why("lea", "marta", "job", "Singer"), "");
  assert.equal(await why("dan", "marta", "job", "Nurse"), "conflict");
  assert.equal(await s.seen("kim", "marta", "job"), "Singer");
  const c = (await s.queue()).find((c) => c.value === "Nurse");
  assert.ok(c.differs.some((d: any) => d.by === "lea account" && d.value === "Singer"));
  assert.equal(await why("noa", "lea", "job", "x"), undefined);
  // Kim's parent Dan has an account, so he answers for himself.
  assert.equal(await why("kim", "dan", "job", "Pilot"), "ownAccount");
  // Once the owner has decided, the next change of that detail waits.
  await s.decide(c, "accepted");
  assert.equal(await s.seen("kim", "marta", "job"), "Nurse");
  assert.equal(await why("lea", "marta", "job", "Dancer"), "decided");
});
test("a step parent or an uncertain parent gives no rights", async () => {
  for (const change of [{ lineage: "step" }, { status: "possible" }]) {
    const s = await site(),
      g = structuredClone(family);
    Object.assign(g.relationships.find((r) => r.id === "t1")!, change);
    g.relationships.push({ id: "p", from: "marta", to: "dan", kind: "guardian" } as any);
    await s.publish(g);
    const r = await s.set("lea", "marta", "job", "Singer");
    assert.notEqual(r, "accepted");
  }
});
test("distant relatives send free text only and learn nothing", async () => {
  const s = await site();
  assert.equal(await s.set("tom", "lea", "job", "x"), "person");
  assert.equal((await s.call("tom", "changes/person/lea")).status, 404);
  assert.equal((await s.send("tom", { kind: "memory", person: "lea", value: "x" })).json.error, "person");
  assert.equal((await s.send("tom", { kind: "hide", person: "lea", field: "born" })).json.error, "person");
  assert.equal((await s.send("tom", { kind: "other", person: "lea", value: "She moved" })).json.state, "waiting");
  assert.equal((await s.send("noa", { kind: "other", value: "I have old letters" })).json.state, "waiting");
  await s.set("lea", "lea", "summary", "A private story");
  await s.set("lea", "lea", "birthplace", "Safed", "a private reason");
  const all = JSON.stringify([(await s.call("tom", "tree")).json, (await s.call("tom", "changes")).json]);
  assert.doesNotMatch(all, /private story|private reason|Safed/);
});
test("the owner accepts, rejects, asks and keeps for research, each only for what was on the screen", async () => {
  const s = await site();
  assert.equal(await s.set("lea", "dan", "job", "Baker", "he says so"), "waiting");
  assert.equal((await s.call("lea", "tree")).json.changes.waiting[0].value, "Baker");
  assert.equal(await s.seen("dan", "dan", "job"), "");
  let c = await s.last();
  assert.equal((await s.decide(c, "asked")).json.error, "empty");
  assert.equal((await s.decide(c, "asked", { note: "Since when?" })).status, 200);
  assert.equal((await s.decide(c, "accepted")).status, 409);
  let mine = (await s.call("lea", "changes")).json.items[0];
  assert.equal(mine.talk[0].text, "Since when?");
  assert.equal((await s.call("lea", "changes/answer", { id: mine.id, rev: mine.rev, text: "2010" })).status, 200);
  c = await s.last();
  assert.equal(c.state, "waiting");
  // Dan writes his own version while the owner is reading.
  assert.equal(await s.set("dan", "dan", "job", "Cook"), "accepted");
  assert.equal((await s.decide(c, "accepted")).status, 409);
  c = (await s.queue()).find((x) => x.id === c.id);
  assert.equal(c.current, "Cook");
  assert.equal((await s.decide(c, "accepted")).status, 200);
  assert.equal(await s.seen("kim", "dan", "job"), "Baker");
  c = (await s.queue()).find((x) => x.id === c.id);
  assert.equal((await s.call("lea", "changes/undo", { id: c.id, rev: c.rev })).status, 409, "the owner accepted it");
  assert.equal((await s.call("owner", "changes/undo", { id: c.id, rev: c.rev })).status, 200);
  assert.equal(await s.seen("kim", "dan", "job"), "Cook");
  await s.set("lea", "dan", "birthplace", "Acre");
  c = await s.last();
  await s.decide(c, "rejected", { note: "Haifa is on the certificate" });
  c = await s.last();
  assert.equal((await s.decide(c, "waiting")).status, 200, "a decision can be taken back");
  await s.decide(await s.last(), "research");
  assert.equal((await s.last()).state, "research");
  await s.decide(await s.last(), "accepted");
  assert.equal(await s.seen("lea", "dan", "birthplace"), "Acre");
});
test("a new suggestion replaces the older one, and one sent twice is saved once", async () => {
  const s = await site(),
    body = { key: "a".repeat(32), kind: "field", person: "dan", field: "job", value: "Baker" };
  await Promise.all([s.call("lea", "changes/send", body), s.call("lea", "changes/send", body)]);
  assert.equal((await s.queue()).length, 1);
  await s.set("lea", "dan", "job", "Cook");
  assert.deepEqual((await s.queue()).map((c) => c.state), ["withdrawn", "waiting"]);
  const c = await s.last();
  assert.equal((await s.call("lea", "changes/withdraw", { id: c.id, rev: c.rev })).status, 200);
  assert.equal((await s.decide(c, "accepted")).status, 409);
});
test("two children who write about their parent at the same moment do not both win", async () => {
  const s = await site();
  const r = await Promise.all([s.set("lea", "marta", "job", "Singer"), s.set("dan", "marta", "job", "Nurse")]);
  assert.deepEqual(r.sort(), ["accepted", "waiting"]);
});
test("a new person waits, then appears with the family ties and can be linked", async () => {
  const s = await site();
  const r = await s.send("lea", { kind: "person", person: "dan", relation: "child", value: "Eden Serra", born: "2026", other: "" });
  assert.equal(r.json.state, "waiting");
  const c = await s.last(),
    id = newPersonId(c.id);
  assert.ok(!(await s.call("lea", "tree")).json.graph.people.some((p: any) => p.id === id));
  await s.decide(c, "accepted");
  const t = (await s.call("kim", "tree")).json;
  assert.equal(t.graph.people.find((p: any) => p.id === id).name, "Eden Serra");
  assert.ok(t.graph.relationships.some((r: any) => r.from === "dan" && r.to === id && r.kind === "parent"));
  await s.join("eden", "");
  assert.equal((await s.call("owner", "owner/link", { email: "eden@example.org", person: id })).status, 200);
  assert.equal(await s.set("dan", id, "job", "Baby"), "waiting");
  const now = (await s.queue()).find((x) => x.id === c.id);
  await s.call("owner", "changes/undo", { id: now.id, rev: now.rev });
  assert.ok(!(await s.call("owner", "tree")).json.graph.people.some((p: any) => p.id === id));
});
test("memories show at once about oneself and parents, and otherwise wait", async () => {
  const s = await site();
  assert.equal((await s.send("lea", { kind: "memory", person: "marta", value: "She sang" })).json.state, "accepted");
  assert.equal((await s.send("kim", { kind: "memory", person: "marta", value: "She baked" })).json.state, "waiting");
  const notes = JSON.stringify((await s.call("dan", "tree")).json.graph.notes);
  assert.match(notes, /She sang/);
  assert.doesNotMatch(notes, /She baked/);
});
test("a hidden detail is gone for everybody but the owner", async () => {
  const s = await site();
  assert.equal((await s.send("dan", { kind: "hide", person: "lea", field: "born" })).json.error, "person");
  assert.equal((await s.send("lea", { kind: "hide", person: "lea", field: "born" })).json.state, "waiting");
  assert.equal(await s.seen("dan", "lea", "born"), "12.3.1984");
  await s.decide(await s.last(), "accepted");
  for (const who of ["dan", "tom", "lea"])
    assert.doesNotMatch(JSON.stringify((await s.call(who, "tree")).json.graph), /12\.3\.1984|in 1984/, who);
  assert.equal(await s.seen("owner", "lea", "born"), "12.3.1984");
  assert.ok(!(await s.call("dan", "changes/person/lea")).json.fields.some((f: any) => f.field === "born"));
  assert.equal(await s.set("dan", "lea", "born", "1983"), "person");
  assert.doesNotMatch(JSON.stringify((await s.call("dan", "changes")).json), /1984/);
});
test("a hidden detail is not told by the source of an earlier change either", async () => {
  const s = await site();
  // Kim has no birth event, so the source stands on the person.
  await s.set("kim", "kim", "born", "5.6.2010");
  await s.set("kim", "kim", "born", "7.6.2011");
  await s.set("kim", "kim", "aliases", "Kimmy");
  await s.set("kim", "kim", "summary", "First words");
  await s.set("kim", "kim", "summary", "Second words");
  const all = /[56]\.6\.201|7\.6\.2011|Kimmy|First words|Second words/;
  const graph = async (who: string) => JSON.stringify((await s.call(who, "tree")).json.graph);
  assert.match(await graph("dan"), all);
  for (const field of ["born", "aliases", "summary"]) {
    await s.send("kim", { kind: "hide", person: "kim", field });
    await s.decide(await s.last(), "accepted");
  }
  for (const who of ["dan", "lea", "kim", "noa"]) assert.doesNotMatch(await graph(who), all, who);
  assert.match(await graph("owner"), /7\.6\.2011/);
});
test("one relative cannot fill the list for everybody", async () => {
  const s = await site(),
    { each } = limits;
  try {
    limits.each = 2;
    for (const value of ["one", "two"]) {
      await s.send("lea", { kind: "other", value });
      const c = await s.last();
      assert.equal((await s.call("lea", "changes/withdraw", { id: c.id, rev: c.rev })).status, 200);
    }
    assert.equal((await s.send("lea", { kind: "other", value: "three" })).json.error, "quota");
    assert.equal((await s.send("dan", { kind: "other", value: "mine" })).json.state, "waiting");
    for (const value of ["a", "b", "c"]) assert.equal((await s.send("owner", { kind: "other", value })).json.state, "waiting");
  } finally {
    limits.each = each;
  }
});
test("nonsense is refused", async () => {
  const s = await site();
  assert.equal(await s.set("lea", "lea", "born", "long ago"), "year");
  assert.equal(await s.set("lea", "lea", "name", " "), "empty");
  assert.equal(await s.set("lea", "lea", "job", "x".repeat(300)), "long");
  assert.equal(await s.set("lea", "nobody", "job", "x"), "person");
  assert.equal(await s.set("lea", "lea", "id", "x"), "input");
  assert.equal(await s.set("lea", "lea", "job", "a\u202eb"), "accepted");
  assert.equal(await s.seen("lea", "lea", "job"), "a b");
});
test("a long life story keeps its older version", async () => {
  const s = await site(),
    g = structuredClone(family),
    old = "ישן ".repeat(4900).trim();
  g.people.find((p) => p.id === "lea")!.summary = old;
  await s.publish(g);
  assert.equal(await s.set("lea", "lea", "summary", "חדש ".repeat(1900)), "accepted");
  const [c] = (await s.call("lea", "changes")).json.items;
  assert.equal(c.before, old);
  await s.call("lea", "changes/undo", { id: c.id, rev: c.rev });
  assert.equal(await s.seen("lea", "lea", "summary"), old);
});
test("accepted changes reach the archive with their giver, and can still be taken back", async () => {
  const s = await site(),
    root = mkdtempSync(join(tmpdir(), "changes-"));
  const web: Server = createServer(async (req, res) => {
    const r = await s.api.fetch(new Request(origin + req.url, { headers: { "X-Owner-Key": req.headers["x-owner-key"] as string } }));
    res.writeHead(r.status).end(Buffer.from(await r.arrayBuffer()));
  });
  try {
    writeFileSync(join(root, "family.json"), JSON.stringify(fiction().config));
    for (const kind of groups) {
      mkdirSync(join(root, "a", kind), { recursive: true });
      for (const row of family[kind] as any[]) {
        const { filename: _, ...rest } = row;
        writeFileSync(join(root, "a", kind, row.id + ".json"), JSON.stringify(rest));
      }
    }
    writeFileSync(join(root, "a/family.json"), JSON.stringify(fiction().config));
    const archive = join(root, "a");
    await new Promise<void>((done) => web.listen(0, "127.0.0.1", done));
    const from = { origin: "http://127.0.0.1:" + (web.address() as any).port, key: ownerKey };
    await s.set("lea", "lea", "birthplace", "Safed", "mother");
    assert.equal(await s.set("lea", "marta", "born", "3.2.1954"), "waiting", "the letters tell the year");
    await s.decide(await s.last(), "accepted");
    await s.send("lea", { kind: "memory", person: "marta", value: "She sang" });
    await s.send("lea", { kind: "person", person: "lea", relation: "child", value: "Eden", born: "2026" });
    await s.decide(await s.last(), "accepted");
    const files = () => readdirSync(join(archive, "people")).length;
    const count = files(),
      dry = await copyChanges(archive, from, false);
    assert.equal(files(), count);
    assert.equal(dry.list.length, 4);
    const done = await copyChanges(archive, from, true);
    assert.ok(readFileSync(join(done.kept, "events/lea-birth.json"), "utf8").includes("haifa"));
    let { graph } = load(archive);
    assert.equal(read(graph, "lea", "birthplace"), "Safed");
    assert.equal(read(graph, "marta", "born"), "3.2.1954");
    assert.match(JSON.stringify(graph.sources), /lea account.*Haifa/);
    assert.deepEqual((await copyChanges(archive, from, true)).files, [], "a second run changes nothing");
    // The new archive goes up. The site shows the same, once.
    await s.publish(graph);
    const t = (await s.call("dan", "tree")).json.graph;
    assert.equal(read(t, "lea", "birthplace"), "Safed");
    assert.equal(t.people.filter((p: any) => p.name === "Eden").length, 1);
    assert.equal(t.notes.filter((n: any) => n.text === "She sang").length, 1);
    const c = (await s.call("lea", "changes")).json.items.find((c: any) => c.field === "birthplace");
    assert.equal((await s.call("lea", "changes/undo", { id: c.id, rev: c.rev })).status, 200);
    assert.equal(await s.seen("dan", "lea", "birthplace"), "Haifa");
    await copyChanges(archive, from, true);
    ({ graph } = load(archive));
    assert.equal(read(graph, "lea", "birthplace"), "Haifa");
    assert.doesNotMatch(JSON.stringify(graph.events.find((e) => e.id === "lea-birth")), /Safed|from-/);
    // Once somebody is in the archive, only the archive can take them out.
    const p = (await s.queue()).find((c) => c.kind === "person");
    assert.equal((await s.call("owner", "changes/undo", { id: p.id, rev: p.rev })).json.error, "archive");
  } finally {
    web.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("what the software writes into the archive follows the language of its title", () => {
  for (const [title, told, oral] of [["The Marin family", "Told by family: Ada", "Oral testimony"], ["משפחת מרין", "נמסר מהמשפחה: Ada", "עדות בעל פה"]]) {
    const g = empty(title);
    g.people = [{ id: "ada", name: "Ada" }];
    write(g, { id: "chg-1", person: "ada", field: "job", value: "Baker", before: "", how: "She told me", by: "Ada", at: 0 });
    assert.equal(g.sources[0].title, told);
    assert.equal(g.sources[0].kind, oral);
    assert.equal(/[\u0590-\u05ff]/.test(JSON.stringify([g.sources, g.events])), title !== "The Marin family");
  }
});
