import { test } from "node:test";
import assert from "node:assert/strict";
import { layout, kinship } from "../web/family-layout.ts";
import { sample } from "../web/sample.ts";

for (const phone of [true, false]) {
  test(
    "keeps grandparent pairs on one row without overlaps on " +
      (phone ? "mobile" : "desktop"),
    () => {
      const { nodes, lines } = layout(sample, "rosa", phone);
      const rows = new Map<number, typeof nodes>();
      for (const n of nodes) rows.set(n.y, [...(rows.get(n.y) || []), n]);
      assert.deepEqual(
        [...rows.keys()].sort((a, b) => a - b).map((y) => rows.get(y)!.length),
        [4, 2, 3, 2],
      );
      for (const [y, row] of rows) {
        const xs = row.map((n) => n.x).sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++)
          assert(xs[i] - xs[i - 1] >= (phone ? 136 : 198));
      }
      assert(lines.some((l) => l.parts.some((p) => p.weak)));
    },
  );
}

import { fanLayout, fanBounds } from "../web/fan.tsx";

test("fan follows only parents, keeps uncertain links, and frames a single branch", () => {
  const { sectors, depth } = fanLayout(sample, "rosa");
  assert.equal(depth, 2);
  assert.equal(sectors.length, 7);
  assert.deepEqual(
    sectors.filter((s) => s.uncertain).map((s) => s.person.id),
    ["aldo"],
  );
  assert.equal(
    new Set(sectors.filter((s) => s.depth === 2).map((s) => s.color)).size,
    4,
  );
  const left = fanBounds(sectors, "/0/");
  assert.equal(left.right, 0);
  assert(left.left < 0);
  assert.equal(fanLayout(sample, "luca").sectors.length, 1);
});

test("shared ancestors get separate slots, and a loop cannot repeat an identity on one path", () => {
  const link = { ...sample.relationships[0], from: "luca", to: "ada" };
  const graph = {
    ...sample,
    relationships: [
      ...sample.relationships,
      link,
      { ...link, from: "rosa", to: "luca" },
    ],
  };
  const { sectors } = fanLayout(graph, "rosa");
  assert.equal(sectors.filter((s) => s.person.id === "luca").length, 2);
  assert.equal(sectors.filter((s) => s.person.id === "rosa").length, 1);
  assert.equal(new Set(sectors.map((s) => s.path)).size, sectors.length);
});

import { branchPreview, fanBands, labelThreshold } from "../web/fan.tsx";
test("mobile preview follows real branches and preserves uncertain relationships", () => {
  const graph = {
    ...sample,
    people: [...sample.people, { id: "older", name: "Older relative" }],
    relationships: [
      ...sample.relationships,
      {
        id: "new-parent",
        kind: "parent" as const,
        from: "older",
        to: "aldo",
        status: "possible" as const,
      },
    ],
  };
  const fan = fanLayout(graph, "rosa", true);
  const preview = branchPreview(fan)!;
  const grandparent = fan.sectors.find((s) => s.person.id === "aldo")!;
  assert.equal(preview.arcs.length, 1);
  assert.equal(preview.arcs[0].branch, grandparent.path);
  assert.equal(preview.arcs[0].uncertain, true);
  assert.equal(branchPreview(fanLayout(graph, "rosa")), null);
  assert.equal(branchPreview(fanLayout(sample, "rosa", true)), null);
  const bounds = fanBounds(fan.sectors, grandparent.path);
  assert(bounds.right > bounds.left && bounds.bottom > bounds.top);
  assert.deepEqual(
    fan.sectors.map((s) => s.person.id),
    fanLayout(graph, "rosa").sectors.map((s) => s.person.id),
  );
});

test("mobile fan opens one real generation per zoom step without changing its fitted bounds", () => {
  const graph = {
    ...sample,
    people: [
      ...sample.people,
      ...["A", "B", "C"].map((id) => ({ id, name: id })),
    ],
    relationships: [
      ...sample.relationships,
      ...["A", "B", "C"].map((id, i) => ({
        id,
        kind: "parent" as const,
        from: id,
        to: ["aldo", "A", "B"][i],
      })),
    ],
  };
  const layout = fanLayout(graph, "rosa", true);
  const preview = branchPreview(layout)!;
  const base = fanBounds(layout.sectors.filter((s) => s.depth <= 2));
  const initial = fanBands(preview, 0.5, 0.5);
  assert.equal(initial.at(-1)!.outer, -base.top + preview.padding);
  for (const i of [0, 1, 2, 3, 2, 1, 0]) {
    const bands = fanBands(preview, 0.5 * 1.25 ** i, 0.5);
    assert.equal(bands.filter((b) => b.progress >= labelThreshold).length, i);
    for (let j = 1; j < bands.length; j++) {
      assert.equal(bands[j].outer - bands[j].thickness, bands[j - 1].outer);
    }
    if (i === 3) assert.equal(bands.at(-1)!.outer, layout.radius);
    if (!i) assert.deepEqual(bands, initial);
  }
  const partial = fanBands(preview, 0.56, 0.5);
  assert.ok(
    partial[0].thickness > initial[0].thickness && partial[0].thickness < 112,
  );
  assert.equal(partial[1].progress, 0);
  assert.equal(fanBands(preview, 0.3, 0.2)[0].progress, 0);
  assert.deepEqual(fanBounds(layout.sectors.filter((s) => s.depth <= 2)), base);
});

test("classic tree preserves every generation and component when moving to a relative", () => {
  const graph = structuredClone(sample);
  let child = "luca";
  for (let i = 0; i < 10; i++) {
    const id = "ancestor-" + i;
    graph.people.push({ id, name: "Earlier generation " + i });
    graph.relationships.push({
      id: "line-" + i,
      kind: "parent",
      from: id,
      to: child,
    });
    child = id;
  }
  graph.people.push(
    { id: "relative", name: "A sibling" },
    { id: "unknown", name: "Unconnected" },
  );
  graph.relationships.push({
    id: "sibling",
    kind: "sibling",
    from: "paolo",
    to: "relative",
  });
  const { nodes, lines } = layout(graph, "rosa");
  assert.equal(nodes.length, graph.people.length);
  assert.deepEqual(
    new Set(nodes.map((n) => n.id)),
    new Set(graph.people.map((p) => p.id)),
  );
  assert.deepEqual(layout(graph, "relative").nodes, nodes);
  const row = (id: string) => nodes.find((n) => n.id === id)!.y;
  assert(row(child) < row("luca"));
  assert.equal(row("relative"), row("paolo"));
  assert.equal(nodes.find((n) => n.id === "relative")?.via?.id, "paolo");
  assert(!lines.some((l) => l.members.includes("unknown")));
  assert.equal(fanLayout(graph, "rosa").depth, 12);
});

test("a second partner and half siblings remain distinct with no invented partnership", () => {
  const g = structuredClone(sample);
  g.people.push(
    { id: "other", name: "Another partner" },
    { id: "child", name: "Child" },
  );
  g.relationships.push(
    { id: "next", kind: "partner", from: "rosa", to: "other" },
    { id: "first", kind: "parent", from: "rosa", to: "child" },
    { id: "second", kind: "parent", from: "other", to: "child" },
  );
  const { nodes, lines } = layout(g, "rosa");
  const at = (id: string) => nodes.find((n) => n.id === id)!;
  assert.equal(at("other").y, at("paolo").y);
  assert.equal(at("child").y, at("marta").y);
  const descent = lines.filter(
    (l) => l.members.includes("rosa") && l.members.length > 2,
  );
  const siblings = descent.find((l) => l.members.includes("marta"))!;
  assert(siblings.members.includes("nina"));
  assert(!siblings.members.includes("child"));
  assert(
    descent.some(
      (l) => l.members.includes("other") && l.members.includes("child"),
    ),
  );
  assert.equal(
    lines.filter((l) => l.parts.length === 1 && l.parts[0].path.includes(" H"))
      .length,
    g.relationships.filter((r) => r.kind === "partner").length,
  );
  assert(
    Math.abs(at("other").x - at("rosa").x) <
      Math.abs(at("other").x - at("paolo").x),
  );
});

test("an ancestor's other partner stands outside, with their children beside them", () => {
  const person = (id: string) => ({ id, name: id });
  const parent = (from: string, to: string) => ({ id: from + "-" + to, kind: "parent" as const, from, to });
  const pair = (from: string, to: string) => ({ id: from + "+" + to, kind: "partner" as const, from, to });
  const others = [pair("grandpa", "first"), ...["a", "b"].flatMap((c) => [parent("grandpa", c), parent("first", c)])],
    own = [pair("grandpa", "grandma"), ...["dad", "uncle"].flatMap((c) => [parent("grandpa", c), parent("grandma", c)])];
  // The same picture, whichever marriage was recorded first and whichever side the father stands on.
  for (const marriages of [[...others, ...own], [...own, ...others]])
    for (const couple of [pair("dad", "mum"), pair("mum", "dad")]) {
      const g = structuredClone(sample);
      g.root = "me";
      g.people = ["me", "dad", "mum", "uncle", "a", "b", "grandpa", "grandma", "first", "mumsister", "granny"].map(person);
      g.relationships = [
        couple, parent("dad", "me"), parent("mum", "me"),
        parent("granny", "mum"), parent("granny", "mumsister"), ...marriages,
      ];
      const { nodes } = layout(g, "me"),
        x = (id: string) => nodes.find((n) => n.id === id)!.x,
        side = Math.sign(x("dad") - x("mum")),
        out = (id: string) => side * x(id);
      assert(out("grandma") < out("grandpa") && out("grandpa") < out("first"));
      assert(out("dad") < out("uncle"));
      assert(out("uncle") < Math.min(out("a"), out("b")), "half siblings stay together");
    }
});

test("tracing distinguishes parents, children, siblings and co-parents", () => {
  const roles = kinship(sample, "rosa");
  assert.equal(roles.get("ada")?.title, "Parent");
  assert.equal(roles.get("ben")?.title, "Sibling");
  assert.equal(roles.get("marta")?.title, "Child");
  assert.equal(roles.get("paolo")?.title, "partner");
  assert.equal(roles.has("luca"), false);
  const noPartners = {
    ...sample,
    relationships: sample.relationships.filter((r) => r.kind !== "partner"),
  };
  assert.equal(kinship(noPartners, "rosa").get("paolo")?.title, "Co-parent");
});

test("sibling links point back to the connected family regardless of input direction", () => {
  const g = structuredClone(sample);
  for (const id of ["first", "next", "last"]) {
    g.people.push({ id, name: id });
    g.relationships.push({
      id: "s-" + id,
      kind: "sibling",
      from: id,
      to: "paolo",
    });
  }
  const { nodes } = layout(g, "rosa");
  assert.equal(nodes.find((n) => n.id === "paolo")?.via, undefined);
  for (const id of ["first", "next", "last"])
    assert.equal(nodes.find((n) => n.id === id)?.via?.id, "paolo");
});
