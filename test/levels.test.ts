// What one member's answer may contain. Every hidden text carries a mark that must not arrive.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeTo, memberView, yearOnly, type Tree } from "../online/api/levels.ts";
import { batch, empty, merge } from "../src/graph.ts";
import { treeName } from "../web/names.ts";

const people = "greatgrandpa greatuncle grandpa mum dad uncle aunt nephew sisterhusband cousinchild halfmum inlaw me sister half spouse stepchild child childspouse grandchild greatgrandchild cousin maybe".split(" ");
const parent = (from: string, to: string, more = {}) => ({
  id: from + "-" + to, from, to, kind: "parent", note: "SECRET-" + from + "-" + to, ...more,
});
const graph = merge(empty("Family"), {
  root: "me",
  people: people.map((id) => ({
    id,
    name: "Name " + id,
    aliases: ["SECRET-" + id],
    born: "12.3.1950 SECRET-" + id,
    summary: "SECRET-" + id,
    question: "SECRET-" + id,
    sources: ["s-" + id, "shared"],
  })),
  relationships: [
    parent("greatgrandpa", "grandpa"), parent("greatgrandpa", "greatuncle"),
    parent("aunt", "cousin"), parent("cousin", "cousinchild"), parent("sister", "nephew"),
    parent("halfmum", "half"), parent("inlaw", "spouse"),
    { id: "wed3", from: "sister", to: "sisterhusband", kind: "partner" },
    parent("grandpa", "mum"), parent("grandpa", "uncle"), parent("uncle", "cousin"),
    parent("mum", "me"), parent("dad", "me"), parent("mum", "sister"), parent("dad", "sister"),
    parent("dad", "half"), parent("me", "child"), parent("child", "grandchild"),
    parent("grandchild", "greatgrandchild"),
    parent("me", "stepchild", { lineage: "step" }),
    parent("me", "maybe", { status: "possible" }),
    { id: "wed", from: "me", to: "spouse", kind: "partner" },
    { id: "wed2", from: "child", to: "childspouse", kind: "partner" },
  ],
  places: people.map((id) => ({ id: "p-" + id, name: "SECRET-" + id })),
  sources: [
    ...people.map((id) => ({ id: "s-" + id, title: "SECRET-" + id })),
    { id: "shared", title: "Register", citation: "SECRET-shared" },
  ],
  events: [
    ...people.map((id) => ({
      id: "e-" + id, kind: "residence", people: [id], text: "SECRET-" + id,
      locations: [{ place: "p-" + id, role: "site" }],
    })),
    { id: "birth-cousin", kind: "birth", people: ["cousinchild", "me"], roles: [{ person: "cousinchild", role: "child" }], text: "SECRET-cousinchild" },
    { id: "party", kind: "party", people: ["me", "greatuncle"], text: "A party", accounts: [{ person: "greatuncle", text: "SECRET-greatuncle" }] },
  ],
  media: [
    ...people.map((id) => ({ id: "m-" + id, kind: "document", people: [id], caption: "SECRET-" + id })),
    { id: "paper", kind: "document", people: ["me", "greatuncle"], caption: "SECRET-greatuncle" },
    { id: "photo", kind: "photo", people: ["me", "greatuncle"], caption: "Both of us" },
    { id: "loose", kind: "pdf", people: [], caption: "SECRET-loose" },
  ],
  notes: [
    { id: "n1", people: ["me", "greatuncle"], text: "SECRET-greatuncle" },
    { id: "n2", people: [], text: "SECRET-loose" },
  ],
});
const tree: Tree = {
  graph,
  attached: graph.media.map((m) => m.id),
  site: { start: "Tree" },
  mode: "host",
  english: { "SECRET-greatuncle": "SECRET-greatuncle", "A party": "Party" },
};
const marks = (v: unknown) => [...new Set(JSON.stringify(v).match(/SECRET-[a-z]+/g) || [])].sort();
const hidden = ["cousinchild", "greatgrandchild", "greatgrandpa", "greatuncle", "maybe", "stepchild"];
const full = people.filter((id) => !hidden.includes(id)).sort();

test("full level: at most two generations from the shared ancestor, with spouses", () => {
  assert.deepEqual([...closeTo(graph, "me")].sort(), full);
  assert.equal(closeTo(graph, "").size, 0);
  assert.equal(closeTo(graph, "nobody").size, 0);
  for (const a of people)
    for (const b of closeTo(graph, a))
      assert.ok(closeTo(graph, b).has(a), `${a} sees ${b}, so ${b} sees ${a}`);
});
test("a member gets no text about anybody else", () => {
  const v = memberView(tree, "me");
  // A note on a family tie between an open and a hidden person belongs to the open one.
  const rest = { ...v, graph: { ...v.graph, relationships: [] } };
  assert.deepEqual(marks(rest), full.map((id) => "SECRET-" + id));
  assert.ok(!v.graph.relationships.some((r) => r.note && hidden.includes(r.from) && hidden.includes(r.to)));
  assert.equal(v.graph.people.length, people.length, "the whole tree is there");
  assert.deepEqual(v.graph.people.find((p) => p.id === "greatuncle"), { id: "greatuncle", name: "Name greatuncle", born: "1950" });
  assert.deepEqual([...v.limited, ...full].sort(), [...people].sort());
  assert.ok(v.attached.includes("photo") && !v.attached.includes("paper") && !v.attached.includes("loose"));
  assert.deepEqual(v.english, { "A party": "Party" });
  assert.ok(batch.safeParse(v.graph).success, "still a valid archive");
  assert.doesNotThrow(() => merge(empty("x"), v.graph), "no reference to a hidden record");
});
test("without a link everybody is limited", () => {
  const v = memberView(tree, "");
  assert.deepEqual(marks(v), []);
  assert.equal(v.limited.length, people.length);
  assert.equal(v.graph.events.length + v.graph.media.length + v.graph.sources.length + v.attached.length, 0);
});
test("a private person is nowhere", () => {
  const copy = structuredClone(tree);
  copy.graph.people.find((p) => p.id === "sister")!.private = true;
  const text = JSON.stringify(memberView(copy, "me"));
  assert.ok(text.includes('"sisterhusband"'));
  assert.doesNotMatch(text, /"(Name )?sister"|SECRET-sister\b/);
});
test("the tree opens on the member and shows recorded married names", () => {
  assert.equal(memberView(tree, "sister").graph.root, "sister");
  assert.equal(memberView(tree, "").graph.root, "me");
  const copy = structuredClone(tree),
    far = copy.graph.people.find((p) => p.id === "greatuncle")!;
  far.names = [{ value: "SECRET", kind: "nickname" }, { value: "Name Later", kind: "שם נישואים", sources: ["shared"] }];
  assert.deepEqual(memberView(copy, "me").graph.people.find((p) => p.id === "greatuncle")!.names, [
    { value: "Name Later", kind: "שם נישואים" },
  ]);
  const name = (birth: string, married?: string) =>
    treeName({ id: "x", name: birth, ...(married && { names: [{ value: married, kind: "שם נישואים" }] }) });
  assert.equal(name("רוזה מרין", "רוזה סרה"), "רוזה סרה (מרין)");
  assert.equal(name("Anna Maria Marin", "Anna Maria Serra"), "Anna Maria Serra (Marin)");
  assert.equal(name("Rosa Marin"), "Rosa Marin");
  assert.equal(name("Rosa Marin", "Rosa Marin"), "Rosa Marin");
});
test("dates become years", () => {
  assert.equal(yearOnly("4.2.1977"), "1977");
  assert.equal(yearOnly("סביב 1895"), "c. 1895");
  assert.equal(yearOnly("before 1900"), "before 1900");
  assert.equal(yearOnly("1890–1895"), "c. 1890");
  assert.equal(yearOnly("in the summer"), undefined);
  assert.equal(yearOnly(), undefined);
});
test("a divorce reaches only those with full access to one of the two", () => {
  const g = merge(structuredClone(graph), {
    events: [
      { id: "div-far", kind: "divorce", people: ["greatuncle", "cousinchild"], text: "SECRET-divorce", date: "2018" },
      { id: "div-near", kind: "divorce", people: ["sister", "sisterhusband"], text: "Near", date: "2018" },
    ],
  });
  const seen = memberView({ ...tree, graph: g }, "me").graph.events.map((e) => e.id);
  assert.ok(seen.includes("div-near"));
  assert.ok(!seen.includes("div-far"));
  assert.ok(!memberView({ ...tree, graph: g }, "").graph.events.length);
});
