import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../online/api/app.ts";
import { visitorAddress, visitorNetwork } from "../online/api/country.ts";
import { mail } from "../online/api/mail.ts";
import { readSettings, type Settings } from "../online/api/settings.ts";
import { openStore } from "../online/api/store.ts";
import { startEmulator } from "../online/tools/emulator.ts";
import { fiction } from "../online/tools/fiction.ts";
import { newSettings } from "../online/tools/local-settings.ts";
import { createLiveKey, liveKey, liveOrigin, setLiveOrigin } from "../online/tools/live.ts";
import { choose } from "../online/tools/owner.ts";
import { pack, upload } from "../online/tools/pack.ts";
import { home } from "../src/files.ts";

const ports = { site: 8850, blob: 8851, queue: 8852, table: 8853 };
const local = newSettings(ports);
const settings: Settings = readSettings({
  ...local,
  OWNER_EMAIL: local.OWNER_EMAIL + ", Second@example.test",
});
const minute = 60_000,
  password = "four quiet river stones";
let clock = Date.UTC(2026, 0, 1),
  visitor = 0,
  api: ReturnType<typeof createApi>,
  emulator: Awaited<ReturnType<typeof startEmulator>>;
before(async () => {
  emulator = await startEmulator(local.STORAGE_ACCOUNT_KEY, ports);
  api = createApi({
    settings,
    store: openStore(settings.storage),
    countries: join(
      home,
      "node_modules/@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb",
    ),
    now: () => clock,
    floor: 0,
  });
  await pack(fiction(), settings.storage);
});
after(() => emulator?.stop());

type Options = {
  cookie?: string;
  key?: string;
  headers?: Record<string, string>;
  ip?: string;
};
async function call(path: string, body?: object, o: Options = {}) {
  const res = await api.fetch(
    new Request(settings.origin + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(o.key
          ? { "X-Owner-Key": o.key }
          : { Origin: settings.origin, "X-Family": "1" }),
        ...(o.cookie && { Cookie: o.cookie }),
        // Each call comes from its own address unless the test says otherwise.
        "x-forwarded-for":
          (o.ip || "8.8.4." + (++visitor % 250)) + ", 10.0.0.1",
        ...o.headers,
      },
      ...(body && { body: JSON.stringify(body) }),
    }),
  );
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  const set = res.headers.get("set-cookie") || "";
  return {
    status: res.status,
    data,
    set,
    cookie: set.split(";")[0],
    headers: res.headers,
  };
}
const owner = { key: local.OWNER_KEY };
const waiting = async (email: string) =>
  (await call("owner/pending", undefined, owner)).data.items.find(
    (p: any) => p.email === email,
  );
async function approve(email: string) {
  const { id, at } = await waiting(email);
  const { data } = await call("owner/approve", { items: [{ id, at }] }, owner);
  return data.results[0].ticket.code as string;
}
const request = (email: string, name = "Ada Marin", about?: string) =>
  call("request", { email, name, about });
const signIn = (email: string, remember = false, secret = password) =>
  call("login", { email, password: secret, remember });
async function member(email: string) {
  await request(email);
  const code = await approve(email);
  assert.equal((await call("code", { email, code, password })).status, 200);
  return (await signIn(email)).cookie;
}
const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

test("nothing protected is readable without a login", async () => {
  for (const path of [
    "tree",
    "file/wedding",
    "owner/pending",
    "owner/people",
  ]) {
    const r = await call(path);
    assert.equal(r.status, 401, path);
    assert.deepEqual(r.data, { error: "signin" });
  }
  assert.deepEqual((await call("session")).data, {
    signedIn: false,
    owner: false,
  });
  const forged = "__Host-family=" + "a".repeat(64) + ".x";
  assert.equal((await call("tree", undefined, { cookie: forged })).status, 401);
});

test("request, approve, code, password, login, logout", async () => {
  const email = "ada@example.test";
  assert.equal((await request(" ADA@example.test ")).status, 200);
  const row = await waiting(email);
  assert.equal(row.country, "US");
  assert.equal(JSON.stringify(row).includes("8.8."), false);
  assert.equal((await signIn(email)).status, 401);
  const code = await approve(email);
  assert.match(code, /^\d{6}$/);
  assert.equal(
    (await call("code", { email, code, password: "short" })).data.error,
    "password",
  );
  assert.equal((await call("code", { email, code, password })).status, 200);
  assert.equal(
    (await call("code", { email, code, password })).status,
    400,
    "works once",
  );
  const brief = await signIn(email);
  for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"])
    assert.ok(brief.set.includes(part), part);
  assert.equal(/max-age|expires/i.test(brief.set), false);
  assert.match((await signIn(email, true)).set, /Max-Age=2592000/);
  const { cookie } = brief;
  assert.equal((await call("tree", undefined, { cookie })).status, 200);
  assert.equal(
    (await call("owner/pending", undefined, { cookie })).status,
    403,
  );
  assert.equal((await call("owner/remove", { email }, { cookie })).status, 403);
  await call("logout", {}, { cookie });
  assert.equal((await call("tree", undefined, { cookie })).status, 401);
});

test("sessions end after 12 hours, or 30 days when remembered", async () => {
  await member("time@example.test");
  const brief = (await signIn("time@example.test")).cookie,
    long = (await signIn("time@example.test", true)).cookie,
    start = clock,
    status = async (cookie: string) =>
      (await call("tree", undefined, { cookie })).status;
  try {
    clock = start + 12 * 60 * minute - 1;
    assert.equal(await status(brief), 200);
    clock = start + 12 * 60 * minute;
    assert.equal(await status(brief), 401);
    assert.equal(await status(long), 200);
    clock = start + 30 * 24 * 60 * minute;
    assert.equal(await status(long), 401);
  } finally {
    clock = start;
  }
});

test("a code expires after an hour and locks after five wrong tries", async () => {
  const late = "late@example.test";
  await request(late);
  const old = await approve(late);
  clock += 60 * minute;
  assert.equal(
    (await call("code", { email: late, code: old, password })).status,
    400,
  );
  const fresh = (await call("owner/code", { email: late }, owner)).data.ticket
    .code;
  if (fresh !== old)
    assert.equal(
      (await call("code", { email: late, code: old, password })).status,
      400,
    );
  assert.equal(
    (await call("code", { email: late, code: fresh, password })).status,
    200,
  );

  const guess = "guess@example.test";
  await request(guess);
  const code = await approve(guess);
  // In parallel, so that simultaneous guesses cannot share a try.
  const tries = await Promise.all(
    Array.from({ length: 5 }, () =>
      call("code", { email: guess, code: wrong(code), password }),
    ),
  );
  assert.ok(tries.every((r) => r.status === 400));
  assert.equal(
    (await call("code", { email: guess, code, password })).status,
    400,
  );
});

test("removal and a new password end open sessions at once", async () => {
  const gone = "gone@example.test",
    cookie = await member(gone);
  await call("owner/remove", { email: gone }, owner);
  assert.equal((await call("tree", undefined, { cookie })).status, 401);
  assert.equal((await signIn(gone)).status, 401);

  const again = "again@example.test",
    first = await member(again);
  await call("forgot", { email: again });
  assert.equal((await waiting(again)).kind, "reset");
  assert.equal(
    (await call("tree", undefined, { cookie: first })).status,
    200,
    "not locked out",
  );
  const next = "another quiet long river";
  await call("code", {
    email: again,
    code: await approve(again),
    password: next,
  });
  assert.equal((await call("tree", undefined, { cookie: first })).status, 401);
  assert.equal((await signIn(again)).status, 401);
  assert.equal((await signIn(again, false, next)).status, 200);
});

test("answers never tell whether an email is known", async () => {
  const known = "known@example.test",
    cookie = await member(known),
    stranger = "stranger@example.test";
  const alike = async (path: string, body: (email: string) => object) => {
    const [a, b] = [
      await call(path, body(known)),
      await call(path, body(stranger)),
    ];
    assert.deepEqual([a.status, a.data], [b.status, b.data], path);
  };
  await alike("login", (email) => ({
    email,
    password: "not the password",
    remember: false,
  }));
  await alike("forgot", (email) => ({ email }));
  await alike("code", (email) => ({ email, code: "123456", password }));
  await alike("request", (email) => ({ email, name: "Someone Else" }));
  assert.equal(await waiting("nobody@example.test"), undefined);
  assert.equal((await call("tree", undefined, { cookie })).status, 200);
  assert.equal(
    (await waiting(known)).name,
    "Ada Marin",
    "a request changes no known person",
  );
});

test("attempts are limited per visitor and per email, and a stranger locks nobody out", async () => {
  const email = "limit@example.test",
    cookie = await member(email);
  assert.ok(cookie);
  const from = (ip: string, secret = "not the password") =>
    call("login", { email, password: secret, remember: false }, { ip }).then((r) => r.status);
  // One IPv6 network is one visitor, whatever the rest of the address says.
  for (let i = 0; i < 10; i++) assert.equal(await from("2001:db8:1:2::" + i), 401);
  for (let i = 0; i < 5; i++) assert.equal(await from("2001:db8:1:2:a::" + i, password), 429);
  assert.equal(await from("9.9.9.1", password), 200);
  // Everybody together still has a limit: 10 tries and 2 good ones are already counted.
  for (let i = 0; i < 88; i += 4)
    await Promise.all([0, 1, 2, 3].map((n) => from("9.9.8." + (i + n)).then((r) => assert.equal(r, 401))));
  assert.equal(await from("9.9.9.2", password), 429);
  for (const [address, network] of [
    ["2001:0DB8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
    ["64:ff9b::1.2.3.4", "64:ff9b:0:0"],
    ["::ffff:1.2.3.4", "1.2.3.4"],
    ["1.2.3.4", "1.2.3.4"],
    ["", ""],
  ])
    assert.equal(visitorNetwork(address), network, address);
  // The visitor can invent the start of the header, but not the entry that Azure adds.
  const hops = { ipHops: 2 };
  assert.equal(
    visitorAddress("1.1.1.1, 9.9.9.9:4711, 10.0.0.1", hops),
    "9.9.9.9",
  );
  assert.equal(visitorAddress("nonsense", hops), "");
});

test("other sites and wrong keys cannot act", async () => {
  const body = { email: "x@example.test", name: "Ada Marin" };
  for (const headers of [
    { Origin: "https://evil.test" },
    { "X-Family": "" },
  ] as Record<string, string>[])
    assert.equal((await call("request", body, { headers })).status, 403);
  assert.equal(
    (await call("owner/pending", undefined, { key: "wrong" })).status,
    401,
  );
  assert.equal((await call("owner/start", {})).status, 401);
  assert.equal(
    (await call("request", { ...body, name: "<b>x</b>" })).status,
    400,
  );
  assert.equal((await call("request", { ...body, extra: 1 })).status, 400);
  assert.equal(
    (await call("login", { email: "x".repeat(50_000) })).status,
    413,
  );
});

test("a second owner manages access and cannot be removed", async () => {
  const cookie = await member("second@example.test"),
    other = await member("plain@example.test");
  assert.deepEqual((await call("session", undefined, { cookie })).data, {
    signedIn: true,
    owner: true,
  });
  assert.equal((await call("owner/people", undefined, { cookie })).status, 200);
  assert.equal(
    (await call("owner/people", undefined, { cookie: other })).status,
    403,
  );
  const removal = await call(
    "owner/remove",
    { email: "second@example.test" },
    owner,
  );
  assert.equal(removal.data.error, "self");
  assert.throws(() =>
    readSettings({ ...local, OWNER_EMAIL: "a@example.test,nonsense" }),
  );
});

test("the owner sees everything, a member what the link allows", async () => {
  const family = fiction(),
    total = family.graph.people.length,
    real = globalThis.fetch;
  family.graph.media.find((m) => m.id === "telegram")!.kind = "photo";
  // The upload tool talks to this API instead of the network.
  globalThis.fetch = ((url: string, init: RequestInit) =>
    url.startsWith(settings.origin)
      ? api.fetch(new Request(url, init))
      : real(url, init)) as typeof fetch;
  try {
    const site = { origin: settings.origin, key: local.OWNER_KEY };
    assert.equal((await upload(family, site)).people, total);
    await assert.rejects(upload(family, { ...site, key: "wrong" }));
  } finally {
    globalThis.fetch = real;
  }
  const status = async (path: string, cookie: string) =>
    (await call(path, undefined, { cookie })).status;
  const mine = (await signIn("second@example.test")).cookie;
  const all = (await call("tree", undefined, { cookie: mine })).data;
  assert.equal(all.admin, true);
  assert.equal(all.limited, undefined);
  assert.ok(all.graph.people.some((p: any) => p.summary));
  for (const path of ["file/wedding", "file/wedding?preview=1"])
    assert.equal(await status(path, mine), 200);

  const email = "plain@example.test",
    plain = (await signIn(email)).cookie,
    see = async () => (await call("tree", undefined, { cookie: plain })).data,
    link = (person: string, o: Options = owner, who = email) =>
      call("owner/link", { email: who, person }, o);
  const before = await see();
  assert.equal(before.limited.length, total);
  assert.equal(before.admin, undefined);
  assert.equal(await status("file/telegram", plain), 404);
  assert.equal((await link("marta", { cookie: plain })).status, 403);
  assert.equal(await status("owner/tree-people", plain), 403);
  assert.equal((await link("rosa")).data.error, "deceased");
  assert.equal((await link("nobody")).data.error, "person");
  assert.equal((await link("marta", owner, "x@example.test")).status, 404);

  assert.equal((await link("marta")).status, 200);
  const after = await see();
  assert.equal(after.graph.people.length, total);
  assert.ok(!after.limited.includes("marta") && !after.limited.includes("nina"));
  assert.deepEqual(after.limited.sort(), ["aldo", "clara", "eva", "luca"], "great-grandparents");
  for (const path of ["file/telegram", "file/telegram?preview=1"])
    assert.equal(await status(path, plain), 200);
  assert.equal(await status("file/wedding", plain), 200);
  assert.equal(await status("file/nothing", plain), 404);
  assert.equal(await status("file/tree.json", plain), 404);
  await member("twin@example.test");
  assert.equal((await link("marta", owner, "twin@example.test")).data.error, "taken");
  // A new password keeps the link, and ending it works at once.
  await call("forgot", { email });
  await approve(email);
  assert.ok(!(await see()).limited.includes("marta"));
  await link("");
  assert.equal((await see()).limited.length, total);

  assert.equal(
    (await call("owner/archive?name=tree.json", {}, { cookie: mine })).status,
    403,
  );
  assert.equal((await call("owner/archive?name=../x", {}, owner)).status, 400);
});

test("a visitor may say who they are, for the owner only", async () => {
  const email = "who@example.test";
  assert.equal((await request(email, "Ada Marin", "x".repeat(301))).status, 400);
  assert.equal((await request(email, "Ada Marin", " Rosa's\n\u202egrand\tdaughter ")).status, 200);
  assert.equal((await waiting(email)).about, "Rosa's grand daughter");
  await approve(email);
  const { items } = (await call("owner/people", undefined, owner)).data;
  assert.equal(items.find((p: any) => p.email === email).about, "Rosa's grand daughter");
});

test("a stale list approves nobody", async () => {
  await request("stale@example.test");
  const { id, at } = await waiting("stale@example.test");
  const { data } = await call(
    "owner/approve",
    { items: [{ id, at: at - 1 }] },
    owner,
  );
  assert.equal(data.results[0].error, "changed");
  assert.ok(await waiting("stale@example.test"));
  const items = ["a", "b", "c"].map((id) => ({ id }) as any);
  assert.deepEqual(choose(["2", "and", "3"], items), items.slice(1));
  assert.deepEqual(choose(["הכל"], items), items);
  for (const words of [["4"], ["2", "maybe"], []])
    assert.throws(() => choose(words, items));
});

test("an unreachable storage is an error, never a thank you", async () => {
  const broken = createApi({
    settings,
    store: openStore(
      newSettings({ site: 1, blob: 1, queue: 1, table: 1 }).STORAGE_CONNECTION,
    ),
    countries: "",
    floor: 0,
    log: () => {},
  });
  const res = await broken.request("http://x/api/request", {
    method: "POST",
    headers: { Origin: settings.origin, "X-Family": "1" },
    body: JSON.stringify({ email: "a@example.test", name: "Ada Marin" }),
  });
  assert.equal(res.status, 503);
});

test(
  "the owner key is stored encrypted",
  { skip: process.platform !== "win32" },
  () => {
    const file = join(mkdtempSync(join(tmpdir(), "owner-key-")), "key");
    const hash = createLiveKey(file);
    assert.equal(createLiveKey(file), hash, "an existing key is kept");
    assert.equal(liveKey(file).length, 43);
    assert.equal(readFileSync(file, "utf8").includes(liveKey(file)), false);
  },
);

test("without Windows the owner key is a file that only this user can read", { skip: process.platform === "win32" }, () => {
  const file = join(mkdtempSync(join(tmpdir(), "owner-key-")), "key");
  const hash = createLiveKey(file);
  assert.equal(createLiveKey(file), hash, "an existing key is kept");
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("the address of the real site is asked for, checked and remembered", () => {
  const file = join(mkdtempSync(join(tmpdir(), "site-")), "site.json");
  assert.throws(() => liveOrigin(file), /address of your site/);
  for (const bad of ["http://family.example.org", "family.example.org", "https://family.example.org/x", "https://a:b@family.example.org"])
    assert.throws(() => setLiveOrigin(bad, file), /address of the site only/);
  setLiveOrigin("https://family.example.org/", file);
  assert.equal(liveOrigin(file), "https://family.example.org");
});

test("the Azure template fills in every setting that the site asks for", () => {
  const template = JSON.parse(readFileSync(join(home, "infra/azure.json"), "utf8"));
  const values = template.resources.find((r: any) => r.name.includes("appsettings")).properties;
  const { OWNER_KEY, STORAGE_ACCOUNT_KEY, ...needed } = local;
  assert.deepEqual(Object.keys(values).sort(), [...Object.keys(needed), "SITE_LANGUAGE"].sort());
  const storage = template.resources.find((r: any) => r.type === "Microsoft.Storage/storageAccounts");
  assert.equal(storage.properties.allowBlobPublicAccess, false);
  // The Azure form saves a formula in a default value as plain text, so no secret may depend on one.
  for (const p of Object.values<any>(template.parameters))
    assert(!String(p.defaultValue ?? "").startsWith("["));
  assert.match(values.CODE_SECRET, /listKeys\(.*keys\[1\]/);
});

test("the mail text follows the language of the site", () => {
  const p = { name: "Ada", email: "ada@example.test", reset: false };
  for (const [language, word] of [["en", "Hello Ada"], ["he", "שלום Ada"]] as const) {
    const text = mail(p, "123456", "https://family.example.org", language).body;
    assert(text.startsWith(word) && text.includes("123456") && text.includes("https://family.example.org/#code"));
  }
  assert.equal(readSettings(local).language, "en");
  assert.throws(() => readSettings({ ...local, SITE_LANGUAGE: "xx" }), /SITE_LANGUAGE/);
});

test("bad settings are refused without showing their value", () => {
  assert.throws(
    () => readSettings({ ...local, CODE_SECRET: "tiny-secret" }),
    (e: Error & { setting?: string }) =>
      e.setting === "CODE_SECRET" && /CODE_SECRET/.test(e.message) && !e.message.includes("tiny"),
  );
  assert.throws(() =>
    readSettings({ ...local, SITE_ORIGIN: "http://example.org" }),
  );
});
