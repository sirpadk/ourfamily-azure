import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { create, load, filtered, write } from "../src/files.ts";
import { merge, empty } from "../src/graph.ts";
import { application } from "../src/server.ts";
import { run } from "../src/cli.ts";
import { answer } from "../src/chat.ts";

function fixture(t: TestContext) {
  const tmp = mkdtempSync(join(tmpdir(), "archive-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, "family"),
    edition = join(tmp, "edition");
  const g = merge(empty("Demo"), {
    people: [
      {
        id: "a",
        name: "Ana",
        published: true,
        life: "deceased",
        question: "secret question",
      },
      { id: "b", name: "secret unknown" },
      { id: "c", name: "secret living", life: "living" },
    ],
    notes: [{ id: "n", text: "secret general", people: [] }],
    media: [
      {
        id: "photo",
        caption: "Picture",
        people: ["a"],
        filename: "secret.jpg",
      },
    ],
  });
  create(root, g);
  write(join(root, "documents", "photo", "secret.jpg"), "fictional");
  return { root, edition, g };
}
test("archive round trip, filename validation, no overwrite or symlinks", (t) => {
  const { root, g } = fixture(t);
  assert.equal(load(root).graph.people.length, 3);
  assert.throws(() => create(root, g), /overwrite/);
  const file = join(root, "people", "a.json");
  writeFileSync(file, JSON.stringify({ id: "a", name: "Ann" }));
  assert.equal(load(root).graph.people[0].name, "Ann");
  writeFileSync(file, JSON.stringify({ id: "x", name: "Ann" }));
  assert.throws(() => load(root), /Filename/);
  rmSync(file);
  symlinkSync(join(root, "people", "b.json"), file);
  assert.throws(() => load(root), /regular file/);
});
test("media requires explicit approval even with a legacy allowlist", (t) => {
  const { root, edition } = fixture(t);
  const a = load(root);
  assert.equal(filtered(a).media.length, 0);
  writeFileSync(
    join(root, "family.json"),
    JSON.stringify({ ...a.config, shareMedia: ["photo"] }),
  );
  assert.equal(filtered(load(root)).media.length, 0);
  writeFileSync(
    join(root, "media", "photo.json"),
    JSON.stringify({ ...a.graph.media[0], published: true }),
  );
  const updated = load(root);
  create(edition, filtered(updated), { edition: updated });
  const copy = load(edition);
  assert.doesNotMatch(JSON.stringify(copy.graph), /secret/);
  assert.equal(readFileSync(copy.files.get("photo")!, "utf8"), "fictional");
});
test("password gate, host and origin checks, privacy, reviewed contributions and logout", async (t) => {
  const { root, edition } = fixture(t);
  await run(["edition", root, edition]);
  const host = "127.0.0.1:8820",
    origin = "http://" + host,
    password = "a fictional passphrase";
  assert.throws(
    () => application(edition, "host", origin, undefined, {}),
    /FAMILY_PASSWORD/,
  );
  const app = application(edition, "host", origin, undefined, {
    FAMILY_PASSWORD: password,
  });
  const headers = {
    host,
    origin,
    "X-Family": "1",
    "Content-Type": "application/json",
    cookie: "",
  };
  const get = (path: string) => app.request(path, { headers });
  const post = (path: string, data: object = {}) =>
    app.request("/api/" + path, {
      headers,
      method: "POST",
      body: JSON.stringify(data),
    });
  assert.equal(
    (await app.request("/api/tree", { headers: { host: "other" } })).status,
    403,
  );
  assert.equal((await get("/api/tree")).status, 401);
  assert.equal((await get("/api/file/photo")).status, 401);
  assert.equal((await post("login", { password: "wrong" })).status, 401);
  const login = await post("login", { password });
  assert.equal(login.status, 200);
  headers.cookie = login.headers.get("set-cookie")!.split(";")[0];
  const tree = await get("/api/tree");
  assert.equal(tree.status, 200);
  assert.doesNotMatch(await tree.text(), /secret|study/);
  for (const path of [
    "/family.json",
    "/api/file/photo",
    "/documents/photo/secret.jpg",
  ])
    assert.equal((await get(path)).status, 404);
  assert.equal((await post("chat")).status, 404);
  headers.origin = "https://other.example";
  assert.equal((await post("propose")).status, 403);
  headers.origin = origin;
  assert.equal(
    (await post("propose", { person: "b", text: "memory", name: "Test" }))
      .status,
    400,
  );
  assert.equal(
    (await post("propose", { person: "a", text: "memory", name: "Test" }))
      .status,
    200,
  );
  assert.equal(load(edition).graph.notes.length, 0);
  const id = readdirSync(join(edition, ".inbox"))[0].slice(0, -5);
  await run(["accept", edition, id, root]);
  const note = load(root).graph.notes.find((n) => n.text === "memory")!;
  assert.equal(note.published, false);
  assert.equal(note.status, "reported");
  assert.equal(note.kind, "memory");
  assert.equal(filtered(load(root)).notes.length, 0);
  assert.equal((await post("logout")).status, 200);
  assert.equal((await get("/api/tree")).status, 401);
});
test("web search only sends the question, local answers use selected records", async (t) => {
  const { root } = fixture(t);
  const graph = filtered(load(root));
  for (const web of [false, true]) {
    const chunks = await answer(
      graph,
      { question: "arrival", web, history: [{ role: "user", text: "prior" }] },
      "fake",
      "test",
      async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.store, false);
        if (web) assert.equal(body.input, "arrival");
        else {
          assert.match(body.input, /Ana/);
          assert.doesNotMatch(body.input, /secret/);
        }
        return Response.json({
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Result" }],
            },
          ],
        });
      },
    );
    assert.deepEqual(chunks, [{ label: "Result" }]);
  }
});
