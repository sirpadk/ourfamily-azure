import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { merge, empty, project } from "../src/graph.ts";
import { create, filtered, load, write, verifyFiles } from "../src/files.ts";
import { Directory } from "../src/navigate.ts";
import { buildSite } from "../src/static.ts";
import { run } from "../src/cli.ts";

const family = merge(empty("Atlas"), {
  people: [
    {
      id: "one",
      name: "A",
      life: "living",
      published: true,
      question: "hidden question",
    },
    { id: "two", name: "B", published: true },
    { id: "hidden", name: "C", life: "deceased" },
    { id: "veto", name: "D", published: true, private: true },
  ],
  sources: [{ id: "s", title: "hidden citation" }],
  places: [{ id: "town", name: "Town", published: true }],
  events: [
    {
      id: "work",
      kind: "work",
      text: "Worked here",
      people: [],
      accounts: [{ person: "one", text: "Context" }],
      published: true,
      sources: ["s"],
    },
    {
      id: "birth",
      kind: "birth",
      text: "hidden birthday",
      people: ["one"],
      published: false,
    },
    {
      id: "mixed",
      kind: "record",
      text: "hidden participants",
      people: ["one", "hidden"],
      published: true,
    },
  ],
  media: [
    { id: "hidden", caption: "hidden PDF", people: [] },
    {
      id: "crop",
      caption: "Clipping",
      people: [],
      published: true,
      derivedFrom: { media: "hidden", page: 4, region: [0, 40, 60, 50] },
    },
  ],
  study: {
    organizations: [
      {
        id: "press",
        name: "Printing house",
        kind: "shop",
        published: true,
        events: ["work", "mixed"],
        connections: [
          { person: "one", role: "Printer" },
          { person: "hidden", role: "Owner" },
        ],
      },
      { id: "secret", name: "hidden shop", kind: "shop" },
    ],
    identifiers: [
      {
        id: "other",
        subject: "people:one",
        system: "test",
        value: "hidden identifier",
      },
    ],
  },
});
test("publication is explicit and independent of life status, with private dependencies explained", () => {
  const warnings: string[] = [];
  const g = project(family, warnings);
  assert.deepEqual(
    g.people.map((p) => p.id),
    ["one", "two"],
  );
  assert.deepEqual(
    g.events.map((e) => e.id),
    ["work"],
  );
  assert.deepEqual(g.study?.organizations?.[0].events, ["work"]);
  assert.equal(g.study?.organizations?.[0].connections?.length, 1);
  assert.equal(g.media[0].derivedFrom, undefined);
  assert.doesNotMatch(JSON.stringify(g), /hidden|secret|veto/);
  assert.match(warnings.join("\n"), /people:veto withheld/);
  assert.match(warnings.join("\n"), /events:mixed withheld.*people:hidden/);
  assert.match(warnings.join("\n"), /events:work has no published citations/);
  assert.match(warnings.join("\n"), /living people: one/);
  assert.deepEqual(project(g), g);
});
test("derived files link in both directions, with cycle, page and missing parent validation", () => {
  const dir = new Directory(family);
  assert.equal(
    dir.find({ from: "media:hidden", collection: "media" }).result[0].ref,
    "media:crop",
  );
  const derive = (media: string, page = 1) =>
    merge(family, {
      media: [{ ...family.media[0], derivedFrom: { media, page } }],
    });
  assert.throws(() => derive("crop"), /cycle/);
  assert.throws(() => derive("unavailable"), /Missing original/);
  assert.throws(() => derive("crop", 0), /page/);
});
test("hash recording is repeatable and verification refuses modified or missing files", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "seal-"));
  t.after(() => rmSync(tmp, { force: true, recursive: true }));
  const dir = join(tmp, "test");
  create(
    dir,
    merge(family, { media: [{ ...family.media[1], filename: "page.jpg" }] }),
  );
  await assert.rejects(run(["validate", dir]), /Missing files/);
  const path = join(dir, "documents/crop/page.jpg");
  write(path, "original bytes");
  assert.deepEqual(verifyFiles(load(dir), dir), ["crop"]);
  assert.deepEqual(verifyFiles(load(dir), dir), []);
  assert.equal(filtered(load(dir)).media[0].sha256?.length, 64);
  writeFileSync(path, "different bytes");
  assert.throws(() => verifyFiles(load(dir), dir), /Checksum mismatch/);
  assert.throws(() => filtered(load(dir)), /Checksum mismatch/);
});
test("static website has permanent relative routes, reviewed assets only and no server actions", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "published-"));
  t.after(() => rmSync(tmp, { force: true, recursive: true }));
  const dir = join(tmp, "test"),
    dest = join(tmp, "tree");
  await run(["init", dir, "--example"]);
  const media = join(dir, "media/press.json");
  writeFileSync(
    media,
    JSON.stringify({
      ...JSON.parse(readFileSync(media, "utf8")),
      published: false,
    }),
  );
  const person = join(dir, "people/rosa.json");
  writeFileSync(
    person,
    JSON.stringify({
      ...JSON.parse(readFileSync(person, "utf8")),
      name: "</title><script>x</script>",
    }),
  );
  const redirects = join(tmp, "redirects.json");
  write(redirects, { "p/123/": "person/rosa/" });
  await buildSite(dir, dest, "https://example.org/tree/", redirects);
  const data = JSON.parse(readFileSync(join(dest, "tree.json"), "utf8"));
  assert.equal(data.site.contributions, false);
  assert.equal(data.ai, false);
  assert.doesNotMatch(
    JSON.stringify(data),
    /passengers|Scan 18|Fictional port archive/,
  );
  assert.equal(existsSync(join(dest, "files/press")), false);
  assert.ok(existsSync(join(dest, "files/letter/preview.webp")));
  assert.ok(existsSync(join(dest, "organization/marin-press/index.html")));
  const html = readFileSync(join(dest, "person/rosa/index.html"), "utf8");
  assert.match(html, /base href="..\/..\/"/);
  assert.match(html, /https:\/\/example.org\/tree\/person\/rosa\//);
  assert.doesNotMatch(html, /<script>x/);
  assert.match(
    readFileSync(join(dest, "p/123/index.html"), "utf8"),
    /refresh.*person\/rosa/,
  );
  await assert.rejects(buildSite(dir, dest), /overwrite/);
  writeFileSync(redirects, JSON.stringify({ "p/123/": "media/press/" }));
  await assert.rejects(
    buildSite(dir, join(tmp, "bad"), undefined, redirects),
    /published page/,
  );
});
