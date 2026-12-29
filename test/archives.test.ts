import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archives, catalog, lookup } from "../src/archives.ts";
import { studyBatch } from "../src/study.ts";

const repo = "https://example.org/project";
const entry = (source: string, path: string) => ({
  source,
  url: "https://example.org/" + path,
  language: ["Italian"],
  notes: "Original scans",
  references: [repo + "/guide"],
});
const data = catalog.parse({
  metadata: {
    repositories: [{ url: repo, credit: "Example contributors" }],
    instructions_for_ai: "discard me",
  },
  general: [entry("Index", "index")],
  countries: {
    Italy: [
      entry("Città registers", "civil"),
      entry("Port of arrival", "port"),
    ],
  },
  regional_and_community: {
    "Passenger lists": [
      {
        ...entry("Manifests", "ships"),
        notes: null,
        url_note: "Check coverage",
      },
    ],
    "Passenger photos": [],
  },
});

test("directory pages interleave sections and carry the original references", () => {
  const options = { sections: ["ITALY", "lists", "Italy"], limit: 2 };
  const first = lookup(data, options);
  assert.equal(first.total, 3);
  assert.deepEqual(
    first.results.map((r) => r.source),
    ["Città registers", "Manifests"],
  );
  assert.deepEqual(first.credits, ["Example contributors"]);
  assert.deepEqual(first.results[0].references, [repo + "/guide"]);
  assert.equal(first.results[1].url_note, "Check coverage");
  assert.equal(first.nextOffset, 2);
  const last = lookup(data, { ...options, offset: first.nextOffset });
  assert.deepEqual(
    last.results.map((r) => r.source),
    ["Port of arrival"],
  );
  assert.equal(last.nextOffset, null);
  assert.equal(lookup(data, { ...options, query: "citta scans" }).total, 1);
  assert.equal(
    lookup(data, { sections: ["General"], query: "missing" }).total,
    0,
  );
  assert.ok(!("instructions_for_ai" in data.metadata));
});

test("reject ambiguous or unknown sections, unbounded pages and unknown questions", () => {
  for (const sections of [["passenger"], ["unknown"], []])
    assert.throws(() => lookup(data, { sections }));
  const sections = ["General"];
  assert.throws(() => lookup(data, { sections, limit: 21 }));
  assert.throws(
    () => lookup(data, { sections, question: "other" }),
    /Unknown research question/,
  );
});

test("surface unfinished work only for this question and keep distinct URLs on a portal", () => {
  const author = { by: "Example researcher", at: "2026-01-02T10:00:00Z" };
  const attempt = {
    ...author,
    question: "crossing",
    scope: "Book 1",
    query: "Example",
    method: "browse",
    result: "Scan 2",
    outcome: "partial",
  };
  const study = studyBatch.parse({
    questions: ["crossing", "other"].map((id) => ({
      ...author,
      id,
      question: "Which ship?",
      subjects: ["people:example"],
      state: "open",
      next: "Read scan 2",
    })),
    searches: [
      {
        ...attempt,
        id: "a",
        repository: "Another name",
        url: "https://example.org/civil/",
      },
      {
        ...attempt,
        id: "b",
        repository: "Manifests",
        url: "https://example.org/ships",
        outcome: "blocked",
      },
      { ...attempt, id: "c", repository: "PORT OF ARRIVAL", question: "other" },
      { ...attempt, id: "d", repository: "Citta registers" },
    ],
  });
  const page = lookup(
    data,
    { sections: ["Italy", "lists"], question: "crossing" },
    study,
  );
  assert.deepEqual(
    page.results.map((r) => [r.source, r.prior]),
    [
      ["Port of arrival", []],
      [
        "Città registers",
        [
          { id: "a", outcome: "partial" },
          { id: "d", outcome: "partial" },
        ],
      ],
      ["Manifests", [{ id: "b", outcome: "blocked" }]],
    ],
  );
});

test("offline lookups never download, and corrupt downloads cannot replace the cache", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ourfamily-directory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "directory.json");
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("{}"),
  );
  await assert.rejects(archives(["list"], path), /unavailable/);
  writeFileSync(path, "original");
  await assert.rejects(archives(['{"sections":["Italy"]}'], path), /checksum/);
  await assert.rejects(archives(["download", "private"], path), /Usage/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(archives(["download"], path), /checksum/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(readFileSync(path, "utf8"), "original");
});
