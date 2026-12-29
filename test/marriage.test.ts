import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { create, load } from "../src/files.ts";
import { merge, empty } from "../src/graph.ts";
import { application } from "../src/server.ts";
import { couples, coupleImages, divorceLabel, weddingYear } from "../web/marriage.tsx";
import { layout } from "../web/family-layout.ts";

const demo = () =>
  merge(empty("Demo"), {
    root: "kid",
    people: ["ana", "ben", "kid", "cy", "di"].map((id) => ({ id, name: id })),
    relationships: [
      { id: "p1", from: "ana", to: "ben", kind: "partner" },
      { id: "p2", from: "cy", to: "di", kind: "partner" },
      { id: "k1", from: "ana", to: "kid", kind: "parent" },
      { id: "k2", from: "ben", to: "kid", kind: "parent" },
    ],
    events: [
      {
        id: "wed",
        people: ["ana", "ben"],
        kind: "marriage",
        text: "Married.",
        when: {
          original: "1945-07-16",
          normalized: { kind: "on", date: "1945-07-16" },
        },
      },
    ],
  });
test("every couple gets a ring, and only a known date gets a year", () => {
  const g = demo();
  const { nodes } = layout(g, "kid");
  const [a, b] = couples(g, nodes, 236);
  assert.equal(weddingYear(a.event), 1945);
  assert.deepEqual(a.children, ["kid"]);
  assert.equal(a.stem, "");
  assert.equal(b.event, undefined);
  assert.equal(weddingYear(b.event), undefined);
  assert.notEqual(b.stem, "");
  const parent = nodes.find((n) => n.id === "ana")!,
    child = nodes.find((n) => n.id === "kid")!;
  assert.ok(a.y > parent.y + 44 && a.y < child.y - 44);
  const wide = {
    ...a.event!,
    when: {
      original: "1950s",
      normalized: { kind: "between" as const, start: "1950", end: "1959" },
    },
  };
  assert.equal(weddingYear(wide), undefined);
});
test("a divorce crosses the line, unless it is uncertain or they married again", () => {
  const divorce = (more = {}, year = "1960") => ({
    id: "div", people: ["ben", "ana"], kind: "divorce", text: "Divorced.",
    when: { original: "c. " + year, normalized: { kind: "about", date: year } }, ...more,
  });
  const pair = (...events: object[]) => {
    const g = merge(demo(), { events });
    return couples(g, layout(g, "kid").nodes, 236);
  };
  const [a, b] = pair(divorce());
  assert.equal(divorceLabel(a.divorce!), "Divorced c. 1960");
  assert.equal(b.divorce, undefined, "only this couple");
  assert.deepEqual(a.children, ["kid"], "the child still hangs from both");
  assert.equal(a.bar.y, a.y - 60);
  assert.equal(pair(divorce({ status: "possible" }))[0].divorce, undefined);
  const again = { id: "wed2", people: ["ana", "ben"], kind: "marriage", year: 1965, text: "Again." };
  assert.equal(pair(divorce(), again)[0].divorce, undefined);
  const undated = pair({ id: "div", people: ["ana", "ben"], kind: "divorce", text: "Divorced." })[0];
  assert.equal(divorceLabel(undated.divorce!), "Divorced");
});
test("photos are saved by the private site only, and replace no original", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "photos-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, "family");
  create(root, demo());
  const origin = "http://127.0.0.1:8820";
  const app = application(root, "serve", origin, undefined, {});
  const image = await sharp({
    create: { width: 9, height: 9, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const post = (fields: Record<string, string>, bytes = image, from = origin) => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(bytes)], "x.png"));
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    return app.request(origin + "/api/media", {
      method: "POST",
      headers: { Host: "127.0.0.1:8820", Origin: from, "X-Family": "1" },
      body,
    });
  };
  const wedding = { people: "ana,ben", event: "wed", caption: "W", kind: "photo" };
  assert.equal((await post(wedding, image, "https://evil.test")).status, 403);
  assert.equal((await post(wedding, Buffer.from("no"))).status, 400);
  assert.equal((await post({ ...wedding, people: "nobody" })).status, 400);
  assert.equal(load(root).graph.media.length, 0);
  assert.equal((await post(wedding)).status, 200);
  const a = load(root);
  const { nodes } = layout(a.graph, "kid");
  const c = couples(a.graph, nodes, 236);
  const files = new Set(a.files.keys());
  assert.equal(coupleImages(a.graph, c[0], files).length, 1);
  assert.equal(coupleImages(a.graph, c[1], files).length, 0);
  const face = { people: "ana", caption: "F", kind: "portrait" };
  const one = (await (await post(face)).json()).id;
  const two = (await (await post(face)).json()).id;
  const kind = (id: string) =>
    load(root).graph.media.find((m) => m.id === id)!.kind;
  assert.equal(kind(one), "photo");
  assert.equal(kind(two), "portrait");
  const r = await app.request(origin + "/api/portrait", {
    method: "POST",
    headers: {
      Host: "127.0.0.1:8820",
      Origin: origin,
      "X-Family": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: one }),
  });
  assert.equal(r.status, 200);
  assert.equal(kind(one), "portrait");
  assert.equal(kind(two), "photo");
  assert.ok(readdirSync(root).every((f) => !f.endsWith(".tmp")));
});
