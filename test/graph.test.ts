import assert from "node:assert/strict";
import { test } from "node:test";
import { empty, merge, project } from "../src/graph.ts";
const init = merge(empty("Family"), {
  people: [
    {
      id: "parent",
      name: "One",
      published: true,
      life: "deceased",
      sources: ["private", "memoir"],
    },
    { id: "child", name: "Two" },
    { id: "hidden", name: "Three", life: "deceased", private: true },
  ],
  relationships: [{ id: "r", from: "parent", to: "child", kind: "parent" }],
  places: [{ id: "port", name: "Port" }],
  sources: [
    { id: "private", title: "notes", private: true },
    { id: "memoir", title: "memoir", published: true },
  ],
  events: [
    {
      id: "wedding",
      published: true,
      people: ["parent"],
      kind: "marriage",
      text: "Married",
      locations: [{ place: "port", role: "site" }],
      accounts: [{ person: "child", text: "At noon" }],
    },
  ],
  media: [
    {
      id: "photo",
      published: true,
      people: ["parent"],
      events: ["wedding"],
      caption: "Portrait",
    },
    { id: "record", published: true, people: ["parent"], caption: "Index" },
  ],
});
test("merges preserve omitted keys and stable ids", () => {
  const b = { people: [{ id: "parent", name: "Updated" }] };
  const next = merge(init, b);
  assert.equal(next.people[0].life, "deceased");
  assert.equal(next.people.length, 3);
  assert.deepEqual(next, merge(next, b));
  assert.equal(init.people[0].name, "One");
});
test("strict projection omits cross-family references and private records", () => {
  const safe = project(init);
  assert.deepEqual(
    safe.people.map((x) => x.id),
    ["parent"],
  );
  assert.deepEqual(safe.people[0].sources, ["memoir"]);
  assert.equal(safe.sources.length, 1);
  assert.deepEqual(
    [safe.relationships, safe.places, safe.events],
    [[], [], []],
  );
  assert.deepEqual(
    project(init).media.map((m) => m.id),
    ["record"],
  );
  assert.equal(project(init).people.length, 1);
  assert.deepEqual(merge(empty("x"), safe), safe);
});
test("reject cycles, duplicates, missing references and bad URLs", () => {
  for (const change of [
    {
      relationships: [{ id: "q", from: "child", to: "parent", kind: "parent" }],
    },
    {
      relationships: [{ id: "s", from: "parent", to: "child", kind: "parent" }],
    },
    {
      people: [
        { id: "p", name: "duplicate" },
        { id: "p", name: "name" },
      ],
    },
    { relationships: [{ id: "l", from: "p", to: "child", kind: "sibling" }] },
    { sources: [{ id: "s", title: "x", url: "javascript:alert(1)" }] },
    { places: [{ id: "p", name: "A", lat: 95, lng: 0 }] },
  ])
    assert.throws(() => merge(init, change));
});
test("member snapshots strip original filenames, private notes and hidden places", () => {
  const g = merge(init, {
    media: [
      {
        id: "photo",
        published: true,
        filename: "live-name.jpg",
        people: ["parent"],
        caption: "Portrait",
      },
    ],
    notes: [
      { id: "private", people: [], private: true, text: "inbox only" },
      { id: "general", published: true, people: [], text: "shared" },
    ],
    places: [{ id: "port", name: "Port", private: true }],
  });
  const snapshot = project(g);
  assert.equal(snapshot.events.length, 0);
  assert.equal(snapshot.notes.length, 1);
  assert.equal(snapshot.notes[0].id, "general");
  assert(!JSON.stringify(snapshot).includes("live-name"));
  assert(
    !JSON.stringify(
      project(
        merge(init, {
          media: [
            {
              id: "record",
              published: true,
              filename: "live-name.jpg",
              caption: "Index",
              people: ["parent"],
            },
          ],
        }),
      ),
    ).includes("live-name"),
  );
});
