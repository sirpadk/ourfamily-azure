import { test } from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  sortedRows,
  forEvent,
  normalize,
  formatOf,
} from "../web/catalog.ts";
import { merge, empty } from "../src/graph.ts";
import { sample } from "../web/sample.ts";
import { application } from "../src/server.ts";
import { create, load } from "../src/files.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const graph = merge(
  empty("test"),
  JSON.parse(JSON.stringify(sample, (_, v) => (v === "" ? undefined : v))),
);
test("sources are searchable by translation, repository, place and people, including separate citations", () => {
  const { files, citations } = catalog(graph, ["letter"]);
  const letter = files.find((f) => f.id === "letter")!;
  assert(letter.available);
  assert(letter.search.includes("three music books"));
  assert(letter.search.includes("box 2"));
  assert(letter.search.includes("trieste"));
  assert(letter.search.includes(normalize("Áda Bellini")));
  assert.deepEqual(
    citations.filter((c) => !c.linked).map((c) => c.id),
    ["interview"],
  );
  assert.equal(
    citations.find((c) => c.id === "card")?.ids.includes("ben"),
    true,
  );
  assert.equal(sortedRows(files, "new")[0].year, 1975);
  assert.equal(sortedRows(files, "old")[0].year, 1921);
  assert.equal(sortedRows(files, "title")[0].id, "letter");
  assert.equal(formatOf({ ...letter.media!, filename: "TEST.PDF" }), "PDF");
});
test("documents from a shared collection stay with their own events", () => {
  const event = graph.events.find((e) => e.year === 1948)!;
  assert.deepEqual(
    graph.media.filter((m) => forEvent(m, event)).map((m) => m.id),
    ["letter"],
  );
});
test("hosted thumbnails require a login and approved files, preview does not disclose the original filename", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "sources-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = join(folder, "archive");
  const approved = structuredClone(graph);
  for (const r of [
    ...approved.people,
    ...approved.places,
    ...approved.events,
    ...approved.sources,
  ])
    r.published = true;
  approved.media.find((m) => m.id === "letter")!.published = true;
  create(root, approved, { fictional: true });
  const a = load(root);
  writeFileSync(
    join(root, "family.json"),
    JSON.stringify({
      ...a.config,
      site: { start: "Sources", language: "he" },
    }),
  );
  const host = "127.0.0.1:8820",
    origin = "http://" + host,
    password = "test family site password";
  const app = application(root, "host", origin, undefined, {
    FAMILY_PASSWORD: password,
  });
  const headers = {
    host,
    origin,
    cookie: "",
    "Content-Type": "application/json",
    "X-Family": "1",
  };
  const preview = (id: string) =>
    app.request("/api/file/" + id + "?preview=1", { headers });
  const locked = await app.request("/api/tree", { headers });
  assert.equal(locked.status, 401);
  assert.equal(locked.headers.get("X-Family-Language"), "he");
  assert.equal((await preview("letter")).status, 401);
  const login = await app.request("/api/login", {
    headers,
    method: "POST",
    body: JSON.stringify({ password }),
  });
  headers.cookie = login.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await preview("concert")).status, 404);
  const res = await preview("letter");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/webp");
  assert.match(res.headers.get("Cache-Control")!, /no-store/);
  const data = await (await app.request("/api/tree", { headers })).json();
  assert.equal(data.site.start, "Sources");
  assert.equal(data.site.language, "he");
  assert.deepEqual(data.attached, ["letter"]);
  assert.equal(data.graph.media[0].filename, "original.jpg");
});

test("reader-facing transcriptions are searchable independently of translations", () => {
  const copy = merge(empty("test"), {
    media: [
      {
        id: "page",
        caption: "Original",
        people: [],
        transcription: "Manuscript",
        translation: "English text",
      },
    ],
  });
  const [page] = catalog(copy, []).files;
  assert(page.search.includes("manuscript"));
  assert(page.search.includes("english text"));
});
