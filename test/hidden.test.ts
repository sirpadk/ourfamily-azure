// People who asked not to appear in the tree, against the real Azurite emulator, with an invented family only.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { createServer as netServer } from "node:net";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { BlobServiceClient } from "@azure/storage-blob";
import sharp from "sharp";
import { createApi } from "../online/api/app.ts";
import { sha256 } from "../online/api/crypto.ts";
import { features } from "../online/api/features.ts";
import { openStore, personId } from "../online/api/store.ts";
import { isMinor, mask, withChildren } from "../online/hidden/mask.ts";
import { deletePrivate, finishPrivate } from "../online/tools/private.ts";
import { fiction } from "../online/tools/fiction.ts";
import { pack, prepare } from "../online/tools/pack.ts";
import { collections, folder, load } from "../src/files.ts";
import { empty, isPrivate, merge, privateEnglish, type Graph } from "../src/graph.ts";

const origin = "http://localhost:4321",
  ownerKey = "test-owner-key",
  names = Array.from({ length: 20 }, (_, i) => "hidden" + i),
  secret = randomBytes(32).toString("base64"),
  today = Date.UTC(2030, 5, 15);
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

// Oren and Gila are divorced. Their children: Tal is 10, Shir is an adult, Roni's age is not known.
// Oren's father Meir has died, and Dov is Oren's brother.
const family = (() => {
  const g: any = merge(empty("Levana"), {
    people: [
      { id: "oren-levana", name: "Oren Levana", names: [{ value: "אורן לבנה", kind: "hebrew" }], born: "3.4.1985", summary: "Oren plays the oud.", sources: ["oren-letter"] },
      { id: "gila", name: "Gila Marom", born: "1987", summary: "Gila was married to Oren and lives in Haifa." },
      { id: "tal", name: "Tal Levana", born: "2.2.2020" },
      { id: "shir", name: "Shir Levana", born: "2008" },
      { id: "roni", name: "Roni Levana" },
      { id: "meir", name: "Meir Levana", born: "1950", died: "2010" },
      { id: "dov", name: "Dov Levana", born: "1983", summary: "Brother of Oren Levana." },
    ],
    relationships: [
      { id: "oren-gila", from: "oren-levana", to: "gila", kind: "partner", note: "Oren met Gila in Acre" },
      ...["tal", "shir", "roni"].flatMap((c) => [
        { id: "oren-" + c, from: "oren-levana", to: c, kind: "parent" },
        { id: "gila-" + c, from: "gila", to: c, kind: "parent" },
      ]),
      { id: "meir-oren", from: "meir", to: "oren-levana", kind: "parent" },
      { id: "meir-dov", from: "meir", to: "dov", kind: "parent" },
    ],
    places: [
      { id: "acre", name: "Acre", lat: 32.9, lng: 35.1 },
      { id: "haifa", name: "Haifa", lat: 32.8, lng: 35 },
    ],
    events: [
      { id: "oren-birth", people: ["oren-levana"], kind: "birth", date: "3.4.1985", year: 1985, text: "Oren was born in Acre.", locations: [{ place: "acre", role: "site" }] },
      { id: "oren-gila-wedding", people: ["oren-levana", "gila"], kind: "marriage", year: 2007, text: "Oren and Gila married.", locations: [{ place: "haifa", role: "site" }] },
      { id: "oren-gila-divorce", people: ["oren-levana", "gila"], kind: "divorce", year: 2022, text: "Oren and Gila divorced." },
      { id: "trip", people: ["oren-levana", "dov"], kind: "other", year: 2001, text: "Dov and Oren walked to the sea." },
    ],
    sources: [
      { id: "oren-letter", title: "A letter from Oren Levana" },
      { id: "book", title: "The town book" },
    ],
    media: [
      { id: "oren-alone", kind: "portrait", caption: "Oren", people: ["oren-levana"] },
      { id: "brothers", kind: "photo", caption: "Dov with Oren", people: ["oren-levana", "dov"] },
      { id: "decree", kind: "document", caption: "Court paper of Oren Levana", people: ["oren-levana", "gila"], sources: ["oren-letter"] },
      { id: "list", kind: "document", caption: "School list", transcription: "Pupils: Dov Levana, Oren Levana", people: ["dov"] },
      { id: "sea", kind: "photo", caption: "The sea", people: ["dov"] },
    ],
    notes: [
      { id: "n1", people: ["oren-levana"], text: "Oren likes figs." },
      { id: "n2", people: ["dov", "oren-levana"], text: "Dov taught Oren to swim." },
    ],
    study: {
      questions: [
        { id: "q-oren", question: "Where did Oren study?", subjects: ["people:oren-levana"], by: "x", at: "2026-01-01T00:00:00Z", state: "open", next: "Ask" },
        { id: "q-dov", question: "Where did Dov study?", subjects: ["people:dov"], by: "x", at: "2026-01-01T00:00:00Z", state: "open", next: "Ask" },
      ],
    },
  });
  for (const m of g.media) m.filename = m.id + ".jpg";
  return g as Graph;
})();
const places: Record<string, string> = { owner: "", oren: "oren-levana", gila: "gila", dov: "dov" };
let next = 0;
async function site(graph = family) {
  const account = names[next++];
  const storage = `DefaultEndpointsProtocol=http;AccountName=${account};AccountKey=${secret};BlobEndpoint=http://127.0.0.1:${ports[0]}/${account};TableEndpoint=http://127.0.0.1:${ports[2]}/${account};`;
  const store = openStore(storage);
  const files = new Map(graph.media.map((m) => [m.id, join(import.meta.dirname, "fixtures/coast.jpg")]));
  await store.write("owner/tree.json", Buffer.from(JSON.stringify(prepare({ ...fiction(), graph, files: new Map() }).tree)), "application/json");
  let clock = today;
  const settings = {
    origin, storage, owner: "owner@example.org", owners: ["owner@example.org"], codeSecret: "s".repeat(43),
    language: "en" as const, ownerKeyHash: sha256(ownerKey), ipHeader: "x-forwarded-for", ipHops: 1,
  };
  const api = createApi({
    settings, store, now: () => clock++, floor: 0, log: () => {},
    countries: join(import.meta.dirname, "../node_modules/@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb"),
    ...features(settings),
  });
  const cookies: Record<string, string> = {};
  for (const [who, tree] of Object.entries(places)) {
    const id = personId(who + "@example.org");
    await store.add({
      id, email: who + "@example.org", name: who === "oren" ? "Oren Levana" : who + " account", about: "", tree, country: "", pending: "", pendingAt: 1,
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
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text };
  }
  const tree = async (who: string) => (await call(who, "tree")).json;
  const requests = async () => (await call("owner", "owner/hidden")).json.items as any[];
  const decide = async (to: string, more: object = {}, i = 0) => {
    const r = (await requests())[i];
    return call("owner", "owner/hidden/decide", { id: r.id, rev: r.rev, to, ...more });
  };
  const send = (who: string, more: object) => call(who, "changes/send", { key: randomBytes(16).toString("hex"), ...more });
  const picture = async (who: string, on: string[], text = "") => {
    const image = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#a86" } }).jpeg().toBuffer();
    const form = new FormData();
    form.set("key", randomBytes(16).toString("hex"));
    form.set("year", "");
    form.set("text", text);
    form.set("file", new File([new Uint8Array(await image(200, 150))], "a.jpg"));
    form.set("thumb", new File([new Uint8Array(await image(80, 60))], "t.jpg"));
    const { id } = (await call(who, "pictures/upload", form)).json.item;
    for (const person of on) assert.equal((await call(who, "pictures/tag", { id, person, x: 10, y: 20, w: 15, h: 18 })).status, 200);
    const { rev } = (await call("owner", "owner/pictures")).json.items.find((p: any) => p.id === id);
    assert.equal((await call("owner", "owner/pictures/decide", { id, rev, to: "approved" })).status, 200);
    return id as string;
  };
  const blobs = async () => {
    const all: string[] = [];
    for await (const b of BlobServiceClient.fromConnectionString(storage).getContainerClient("pictures").listBlobsFlat()) all.push(b.name);
    return all;
  };
  return { call, tree, requests, decide, send, picture, blobs, api, store, storage, files };
}
const says = /oren|אורן/i;
const own = (t: any) => t.graph.people.filter((p: any) => isPrivate(p.id));

test("under 18 only counts when it is certain", () => {
  const age = (born: string, more: object = {}) => isMinor(merge(empty("x"), { people: [{ id: "a", name: "A", ...(born && { born }), ...more }] }), { id: "a", name: "A", born, ...more } as any, today);
  for (const [born, minor] of [
    ["2020", true], ["2.2.2020", true], ["16.6.2012", true], ["2012-06-16", true], ["15.6.2012", false], ["2012", false], ["2011", false],
    ["about 2020", false], ["בערך 2020", false], ["2018-2020", false], ["?", false], ["", false], ["2031", false],
  ] as const) assert.equal(age(born), minor, born);
  assert.equal(age("2020", { died: "2025" }), false);
});

test("children follow only when every living parent asked", () => {
  const hidden = (...ids: string[]) => [...withChildren(family, new Map(ids.map((id) => [id, today])))].sort();
  assert.deepEqual(hidden("oren-levana"), ["oren-levana"]);
  assert.deepEqual(hidden("oren-levana", "gila"), ["gila", "oren-levana", "tal"]);
  // Asked before the 18th birthday: the child stays private later on too.
  assert.ok(withChildren(family, new Map([["oren-levana", today], ["gila", today + 9 * 365 * 864e5]])).has("tal") === false);
  const dead = structuredClone(family);
  dead.people.find((p) => p.id === "gila")!.died = "2025";
  assert.ok(withChildren(dead, new Map([["oren-levana", today]])).has("tal"));
  dead.relationships = dead.relationships.filter((r) => r.from !== "gila");
  assert.ok(withChildren(dead, new Map([["oren-levana", today]])).has("tal"));
});

test("only the place in the family is left", () => {
  const g = mask(family, new Map([["oren-levana", "private-0123456789abcdef"]]), { rename: (kind, id) => kind + "-" + sha256(id).slice(0, 8) });
  assert.doesNotMatch(JSON.stringify(g), says);
  assert.deepEqual(own({ graph: g }), [{ id: "private-0123456789abcdef", name: privateEnglish }]);
  assert.equal(g.relationships.length, family.relationships.length);
  assert.equal(g.events.filter((e) => e.kind === "divorce" && e.people.includes("private-0123456789abcdef")).length, 1);
  assert.ok(!g.events.some((e) => (e.kind === "marriage" || e.kind === "divorce") && (e.year || e.locations)));
  assert.deepEqual(g.media.map((m) => m.id).sort(), ["brothers", "sea"]);
  assert.match(g.notes.find((n) => n.id === "n2")!.text, /^Dov taught Private person to swim/);
  assert.deepEqual([g.sources.map((s) => s.id), g.places.map((p) => p.id)], [["book"], []]);
  assert.deepEqual(g.study?.questions?.map((q) => q.id), ["q-dov"]);
  // A grandfather with the same name keeps it.
  const same = structuredClone(family);
  same.people.find((p) => p.id === "meir")!.name = "Oren Levana";
  assert.match(JSON.stringify(mask(same, new Map([["oren-levana", "private-0123456789abcdef"]]), { rename: (k, id) => k + sha256(id).slice(0, 8) })), /"name":"Oren Levana"/);
});

test("somebody who asks disappears at once for everybody, and can change their mind", async () => {
  const s = await site();
  const alone = await s.picture("oren", ["oren-levana"], "me"),
    both = await s.picture("dov", ["oren-levana", "dov"], "Oren and Dov");
  assert.equal((await s.send("oren", { kind: "field", person: "oren-levana", field: "job", value: "Baker", how: "me" })).status, 200);
  const before = Object.fromEntries(await Promise.all(["owner", "gila", "dov"].map(async (w) => [w, await s.tree(w)])));
  const look = (await s.call("oren", "hidden")).json;
  assert.deepEqual([look.linked, look.state, look.children], [true, "", []]);
  assert.equal((await s.call("oren", "hidden/ask", { close: false })).status, 200);
  assert.equal((await s.call("oren", "hidden/ask", { close: false })).status, 409);
  for (const who of ["owner", "gila", "dov", "oren"]) {
    const r = await s.call(who, "tree"),
      [p] = own(r.json);
    assert.doesNotMatch(r.text, says, who);
    assert.doesNotMatch(r.text, /Baker|1985|"veil"/, who);
    assert.deepEqual(Object.keys(p).sort(), ["id", "name"], who);
    assert.equal(r.json.graph.relationships.filter((x: any) => x.from === p.id || x.to === p.id).length, 5, who);
    for (const path of ["changes", "pictures"]) assert.doesNotMatch((await s.call(who, path)).text, says, who + " " + path);
    for (const id of ["oren-alone", "decree"]) assert.equal((await s.call(who, "file/" + id)).status, 404, who + id);
    assert.equal((await s.call(who, "pictures/file/" + alone)).status, 404, who);
  }
  for (const path of ["owner/changes", "owner/pictures", "owner/tree-people", "owner/pictures/history"])
    assert.doesNotMatch((await s.call("owner", path)).text, says, path);
  // Still a close relative, who sees the brother's shared picture.
  assert.ok((await s.tree("oren")).graph.people.find((p: any) => p.id === "dov").summary);
  assert.ok((await s.call("dov", "pictures")).json.items.some((p: any) => p.id === both));
  for (const person of ["oren-levana", own(await s.tree("dov"))[0].id])
    assert.notEqual((await s.send("dov", { kind: "field", person, field: "born", value: "1985", how: "x" })).status, 200);
  // The owner sees what it means.
  const [r] = await s.requests();
  assert.deepEqual([r.state, r.name, r.children, r.email, r.alone, r.shared], ["waiting", "Oren Levana", [], "oren@example.org", 2, 2]);
  assert.deepEqual(r.papers.map((d: any) => d.id).sort(), ["decree", "list"]);
  assert.deepEqual(r.staying, [{ name: "Tal Levana", why: "parent" }, { name: "Roni Levana", why: "unknown" }]);
  assert.equal((await s.decide("approved")).json.error, "papers");
  assert.equal((await s.decide("approved", { keep: ["list"], remove: ["decree"] })).status, 200);
  assert.ok((await s.tree("dov")).graph.media.some((m: any) => m.id === "list"));
  // Even after the approval.
  assert.equal((await s.call("gila", "hidden/cancel", {})).status, 409);
  assert.equal((await s.call("oren", "hidden/cancel", {})).status, 200);
  for (const who of ["owner", "gila", "dov"]) assert.deepEqual(await s.tree(who), before[who], who);
  assert.equal((await s.call("oren", "hidden")).json.state, "");
});

test("a refusal brings the person back with an explanation, and asking again does not hide", async () => {
  const s = await site();
  await s.call("oren", "hidden/ask", { close: true });
  assert.equal((await s.decide("declined", { note: "Call me first" })).status, 200);
  const { state, note } = (await s.call("oren", "hidden")).json;
  assert.deepEqual([state, note], ["declined", "Call me first"]);
  assert.equal(own(await s.tree("dov")).length, 0);
  assert.equal((await s.call("oren", "hidden/ask", { close: false })).status, 200);
  assert.equal(own(await s.tree("dov")).length, 0);
  assert.equal((await s.call("oren", "hidden/cancel", {})).status, 200);
  assert.equal((await s.call("oren", "hidden")).json.state, "declined");
  await s.call("oren", "hidden/ask", { close: false });
  await s.decide("approved", { keep: ["decree", "list"] });
  assert.equal(own(await s.tree("dov")).length, 1);
});

test("both parents hide a child who is a minor, and one refusal brings the child back", async () => {
  const s = await site();
  await s.call("oren", "hidden/ask", { close: false });
  assert.deepEqual((await s.call("gila", "hidden")).json.children, ["Tal Levana"]);
  await s.call("gila", "hidden/ask", { close: false });
  assert.equal(own(await s.tree("dov")).length, 3);
  assert.doesNotMatch((await s.call("owner", "tree")).text, /Tal Levana|Gila/);
  await s.decide("declined", {}, 1);
  const t = await s.tree("dov");
  assert.equal(own(t).length, 1);
  assert.match(JSON.stringify(t), /Tal Levana/);
});

test("only the owner reaches the decisions, and only the owner key starts a deletion", async () => {
  const s = await site();
  for (const path of ["hidden", "owner/hidden"]) assert.equal((await s.call("nobody", path)).status, 401, path);
  assert.equal((await s.call("nobody", "hidden/ask", { close: false })).status, 401);
  assert.equal((await s.call("dov", "owner/hidden")).status, 403);
  for (const path of ["decide", "add", "start", "stop", "done"]) assert.equal((await s.call("dov", "owner/hidden/" + path, {})).status, 403, path);
  for (const path of ["start", "stop", "done"]) assert.equal((await s.call("owner", "owner/hidden/" + path, {})).status, 403, path);
  assert.equal((await s.call("owner", "hidden/ask", { close: false })).json.error, "notLinked");
});

test("the owner hides somebody who has died, and a relative cannot bring the name back unseen", async () => {
  const s = await site();
  const look = (await s.call("owner", "owner/hidden/look/meir")).json;
  assert.equal(look.name, "Meir Levana");
  assert.equal((await s.call("owner", "owner/hidden/add", { person: "meir" })).status, 200);
  assert.doesNotMatch((await s.call("dov", "tree")).text, /Meir/);
  const sent = await s.send("dov", { kind: "person", person: "dov", relation: "child", value: "meir  levana", born: "2020" });
  assert.equal(sent.status, 200);
  const c = (await s.call("owner", "owner/changes")).json.items[0];
  assert.deepEqual([c.state, c.private], ["waiting", true]);
  const accept = (more = {}) => s.call("owner", "owner/changes/decide", { id: c.id, rev: c.rev, to: "accepted", ...more });
  assert.equal((await accept()).json.error, "private");
  assert.equal((await accept({ anyway: true })).status, 200);
  // Taken back by the owner.
  assert.equal((await s.decide("declined")).status, 200);
  assert.match((await s.call("dov", "tree")).text, /Meir/);
});

test("after the approval the details are deleted from the archive and the site for good", async () => {
  const s = await site(),
    root = mkdtempSync(join(tmpdir(), "private-test-")),
    archive = join(root, "archive");
  const web = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    const r = await s.api.fetch(
      new Request(origin + req.url, { method: req.method, headers: req.headers as any, ...(req.method === "POST" && { body: Buffer.concat(parts) }) }),
    );
    res.writeHead(r.status, { "Content-Type": "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  try {
    const put = (path: string, value: unknown) => {
      mkdirSync(join(archive, path, ".."), { recursive: true });
      writeFileSync(join(archive, path), JSON.stringify(value, null, 2) + "\n");
    };
    for (const k of Object.keys(collections) as (keyof typeof collections)[])
      for (const row of ((family as any)[k] || (family.study as any)?.[k] || []) as any[]) put(join(folder(k), row.id + ".json"), row);
    for (const m of family.media) {
      mkdirSync(join(archive, "documents", m.id), { recursive: true });
      copyFileSync(s.files.get(m.id)!, join(archive, "documents", m.id, m.filename!));
    }
    put("family.json", { version: family.version, title: family.title, root: "oren-levana" });
    put("translations/en.json", { version: 1, language: "en", strings: { "אורן לבנה": "Oren Levana", "דב": "Dov" } });
    writeFileSync(join(archive, "originals.txt"), "A paper about Oren Levana");
    mkdirSync(join(root, "old-copy"));
    writeFileSync(join(root, "old-copy/a.json"), '{"name":"Oren Levana"}');
    const all = () => readdirSync(archive, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => relative(archive, join(f.parentPath, f.name))).sort();
    const state = () => all().map((f) => f + sha256(readFileSync(join(archive, f)).toString("base64")));
    await new Promise<void>((done) => web.listen(0, "127.0.0.1", done));
    const from = { origin: "http://127.0.0.1:" + (web.address() as any).port, key: ownerKey };
    const alone = await s.picture("oren", ["oren-levana"], "me"),
      both = await s.picture("dov", ["oren-levana", "dov"], "Oren and Dov");
    await s.send("oren", { kind: "memory", person: "meir", value: "Meir was my father, says Oren Levana" });
    await s.call("oren", "hidden/ask", { close: true });
    // Not approved yet: nothing happens to the archive.
    const first = state();
    const { copyChanges } = await import("../online/tools/changes.ts");
    await assert.rejects(deletePrivate(archive, from), /online:changes/);
    await copyChanges(archive, from, true);
    for (const f of readdirSync(root)) if (/-before-/.test(f)) rmSync(join(root, f), { recursive: true });
    assert.notDeepEqual(state(), first);
    const waiting = state();
    assert.equal((await deletePrivate(archive, from)).people, 0);
    assert.deepEqual(state(), waiting);
    await s.decide("approved", { keep: ["list"], remove: ["decree"] });
    // A broken archive: everything stays, and the request can still be cancelled.
    writeFileSync(join(archive, "people/broken.json"), "{}");
    await assert.rejects(deletePrivate(archive, from));
    rmSync(join(archive, "people/broken.json"));
    assert.deepEqual(state(), waiting);
    assert.equal((await s.requests())[0].state, "approved");

    const r = await deletePrivate(archive, from);
    assert.equal(r.people, 1);
    assert.deepEqual([r.inside.sort(), r.copies], [["originals.txt", r.inside.find((f) => /media/.test(f))].filter(Boolean).sort(), [join("old-copy", "a.json")]]);
    const { graph, files } = load(archive);
    const kept = graph.media.find((m) => m.caption === "School list")!;
    assert.ok(kept && files.has(kept.id));
    assert.equal(graph.media.length, 3);
    for (const f of all().filter((f) => f !== "originals.txt" && !f.includes("list"))) {
      assert.doesNotMatch(f, says);
      if (f.endsWith(".json")) assert.doesNotMatch(readFileSync(join(archive, f), "utf8"), says, f);
    }
    assert.match(graph.root!, /^private-/);
    assert.equal((await s.call("oren", "hidden/cancel", {})).status, 409);
    await assert.rejects(finishPrivate(from), /online:pack/);
    // Interrupted and started again: nothing more to do.
    const ready = state();
    assert.equal((await deletePrivate(archive, from)).people, 0);
    assert.deepEqual(state(), ready);

    // Copying changes home now would write the name again.
    await assert.rejects(copyChanges(archive, from, true), /409/);
    const loaded = load(archive);
    await pack({ ...loaded, config: loaded.config }, s.storage);
    assert.doesNotMatch((await s.call("dov", "tree")).text.replace("Pupils: Dov Levana, Oren Levana", ""), says);
    assert.equal((await finishPrivate(from)).people, 1);
    assert.equal((await finishPrivate(from)).people, 0);
    assert.equal((await s.call("oren", "tree")).status, 401);
    assert.ok(!(await s.store.everyone()).some((p) => p.name === "Oren Levana"));
    for (const path of ["tree", "changes", "pictures", "owner/changes", "owner/pictures", "owner/pictures/history", "owner/hidden", "owner/people", "owner/tree-people"]) {
      const text = (await s.call("owner", path)).text.replace("Pupils: Dov Levana, Oren Levana", "");
      assert.doesNotMatch(text, says, path);
    }
    assert.equal(own(await s.tree("dov")).length, 1);
    // Each picture is two files, and only the shared picture is left.
    assert.equal((await s.blobs()).length, 2);
    assert.deepEqual((await s.call("dov", "pictures")).json.items.map((p: any) => p.id), [both]);
    assert.equal((await s.call("owner", "owner/pictures/file/" + alone)).status, 404);
    // The name is noticed when somebody writes it again.
    await s.send("dov", { kind: "person", person: "dov", relation: "child", value: "Oren Levana", born: "2020" });
    assert.equal((await s.call("owner", "owner/changes")).json.items.find((c: any) => c.kind === "person").private, true);
  } finally {
    web.close();
    rmSync(root, { recursive: true, force: true });
  }
});
