import { decades } from "../src/dates.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { empty, merge, project } from "../src/graph.ts";
import { Directory } from "../src/navigate.ts";
import { importGedcom } from "../src/gedcom.ts";
const demo = JSON.parse(readFileSync("test/study.json", "utf8"));
const graph = merge(empty("New"), demo.changes);
const study = demo.changes.study;
function temp(t: any) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-v2-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("resume research, inspect sources in both directions and distinguish alternatives from intervals", () => {
  const d = new Directory(graph);
  assert.equal(
    d.resume({ subject: "people:ana" }).result[0].recent[0].resume,
    "Scan 18",
  );
  assert.equal(
    d.find({ from: "sources:register", collection: "readings" }).result[0].ref,
    "readings:line",
  );
  assert.equal(
    d.find({ from: "readings:line", collection: "claims" }).result[0].ref,
    "claims:date",
  );
  assert.equal(
    d.find({ from: "claims:date", collection: "readings" }).total,
    2,
  );
  assert.equal(d.find({ from: "people:ana", collection: "events" }).total, 1);
  assert.deepEqual(decades(graph.events[0].when), ["1940s", "1950s"]);
  assert.equal(d.find({ year: 1949 }).total, 0);
  assert.equal(d.find({ year: 1950 }).total, 1);
  assert.equal(d.find({ search: "valparaiso" }).total, 1);
  assert.equal(d.find({ limit: 1 }).nextOffset, 1);
  assert.equal(
    d.find({ from: "people:ana", collection: "questions" }).total,
    1,
  );
  assert.ok(
    d
      .resume({ subject: "people:ana" })
      .result[0].readings.some((r) => r.ref === "readings:line"),
  );
  const shared = project(graph);
  assert(!JSON.stringify(shared).includes("Scan 18"));
  assert.equal(new Directory(shared).resume().total, 0);
  assert.equal(shared.study, undefined);
});
test("prevent unsupported conclusions, ambiguous IDs, circular tasks, weak negatives and rewritten history", () => {
  const change = (study: any) => merge(graph, { study });
  const log = study.searches[0];
  assert.throws(
    () => change({ searches: [{ ...log, id: "x", outcome: "negative" }] }),
    /control/,
  );
  assert.throws(
    () => change({ searches: [{ ...log, scope: "Other" }] }),
    /Immutable/,
  );
  assert.throws(
    () =>
      change({
        claims: [{ ...study.claims[0], id: "c2", state: "supported" }],
      }),
    /contrary/,
  );
  assert.throws(
    () =>
      change({
        claims: [{ ...study.claims[0], id: "c2", supporting: ["missing"] }],
      }),
    /Missing reading/,
  );
  assert.throws(() =>
    change({ questions: [{ ...study.questions[0], subjects: ["ana"] }] }),
  );
  assert.throws(
    () => change({ tasks: [{ ...study.tasks[0], dependsOn: ["next"] }] }),
    /cycle/,
  );
  assert.throws(
    () =>
      change({
        readings: [{ ...study.readings[0], id: "b", source: "letter" }],
      }),
    /Source not recorded/,
  );
  assert.throws(() => merge(graph, { version: 3 }));
  const c = {
    ...study.claims[0],
    id: "c2",
    supersedes: "date",
    value: "1948?",
  };
  const next = new Directory(change({ claims: [c] }));
  assert.equal(next.resume().result[0].claims[0].id, "c2");
  assert.equal(next.find({ collection: "claims" }).total, 2);
  assert.equal(next.find({ collection: "claims" }).result[0].superseded, true);
});
test("reject bad normalized dates, malformed roles and contradictory labels", () => {
  const event = demo.changes.events[0];
  const patch = (n: any) =>
    merge(graph, {
      events: [{ ...event, when: { original: "as given", normalized: n } }],
    });
  assert.throws(() => patch({ kind: "on", date: "1949-02-29" }));
  assert.throws(() => patch({ kind: "period", start: "1950", end: "1949" }));
  assert.throws(() =>
    merge(graph, {
      events: [{ ...event, roles: [{ person: "p", role: "witness" }] }],
    }),
  );
  assert.throws(() => merge(graph, { events: [{ ...event, date: "1950" }] }));
  assert.equal(
    new Directory(patch({ kind: "period", start: "1948", end: "1950" })).find({
      year: 1949,
    }).total,
    1,
  );
});
for (const version of ["5.5.1", "7.0"])
  test(
    "GEDCOM " + version + " preserves provenance and ambiguous parentage",
    () => {
      const file = Buffer.from(
        "0 HEAD\n1 GEDC\n2 VERS " +
          version +
          "\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Parent /Smith/\n0 @I2@ INDI\n1 NAME Child /Smith/\n1 BIRT\n2 DATE ABT 1910\n2 PLAC Trieste\n2 SOUR @S1@\n3 PAGE 12\n1 _CUSTOM unmapped\n0 @F@ FAM\n1 WIFE @I1@\n1 CHIL @I2@\n0 @S1@ SOUR\n1 TITL Birth index\n0 TRLR\n",
      );
      const { graph: g, unmapped } = importGedcom(file);
      assert.equal(g.events[0].when?.normalized?.kind, "about");
      assert.equal(g.events[0].sources?.length, 2);
      assert.equal(g.relationships[0].kind, "parent");
      assert.equal(g.relationships[0].lineage, undefined);
      assert.equal(g.people[1].life, "unknown");
      assert(unmapped.some((v) => v.tag === "_CUSTOM"));
      assert.equal(project(g).people.length, 0);
    },
  );
test("10,000 people are addressable with paged traversal and historical names", () => {
  const people = Array.from({ length: 10000 }, (_, i) => ({
    id: "p" + i,
    name: "Test " + i,
  }));
  const relationships = people.slice(1).map((p, i) => ({
    id: p.id,
    kind: "parent",
    from: "p" + Math.floor(i / 2),
    to: p.id,
  }));
  const d = new Directory(merge(empty("Load test"), { people, relationships }));
  assert.equal(
    d.find({ collection: "people", limit: 10, offset: 9990 }).nextOffset,
    null,
  );
  assert.equal(d.find({ from: "people:p0" }).total, 2);
  assert.equal(d.find({ ref: "people:p9999" }).total, 1);
});
