// "Do not show me in the tree." A relative asks and is hidden at once, or the owner does it. The owner
// decides, and the details are deleted when online/tools/private.ts has changed the archive.
// `veil` holds the real ids and names. It stays on the server and is never part of an answer.
import type { Context } from "hono";
import { z } from "zod";
import { isPrivate, privateEnglish, privateName, type Graph } from "../../src/graph.ts";
import type { Parts } from "../api/app.ts";
import { keyed } from "../api/crypto.ts";
import type { Tree } from "../api/levels.ts";
import { inHebrew } from "../changes/facts.ts";
import { parentsOf, world } from "../changes/rules.ts";
import type { Changes } from "../changes/store.ts";
import type { Pictures } from "../pictures/store.ts";
import { alonePhotos, isFull, maskTree, namesOf, papers, plain, scrubber, sharedPhotos, staying, withChildren, type Gone, type Scrub } from "./mask.ts";
import { openHidden, type Hidden, type Row } from "./store.ts";

export type Veil = {
  ids: Gone;
  scrub: Scrub;
  // The name of the one who wrote something, as others may read it.
  by: (account: string, name: string) => string;
};
const nobody = (g: Graph) => (inHebrew(g) ? privateName : privateEnglish);
const hour = 3_600_000;
const recordId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
const key = z.string().regex(recordId);
const tidy = (s: string) =>
  s.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
const papersInput = { keep: z.array(key).max(1000).default([]), remove: z.array(key).max(1000).default([]) };
const blank = { rev: 0, visible: false, account: "", name: "", note: "", close: false, keep: [], remove: [], members: [], names: [], marks: [] };

export function hidden(options: { storage: string; secret: string; changes: Changes; pictures: Pictures; store?: Hidden }) {
  const store = options.store || openHidden(options.storage);
  let accounts: Parts["store"] | undefined;
  const code = (kind: string, text: string) => keyed(options.secret, ["private-" + kind + "/1", text]).toString("hex");
  const aliasOf = (id: string) => (isPrivate(id) ? id : "private-" + code("person", id).slice(0, 16));
  const rename = (kind: string, id: string) => kind + "-" + code(kind, id).slice(0, 16);
  const mark = (name: string) => code("name", plain(name));
  const hides = (r: Row) => r.state === "approved" || r.state === "deleting" || (r.state === "waiting" && !r.visible);
  const asked = (rows: Row[]) => new Map(rows.filter((r) => r.person).map((r) => [r.person, r.at]));
  // The one who asked and the children who are hidden together with them.
  const group = (g: Graph, all: Set<string>, person: string) =>
    new Set([person, ...[...all].filter((id) => id !== person && parentsOf(g, id).has(person))]);
  const names = (g: Graph, ids: Set<string>) => g.people.filter((p) => ids.has(p.id)).flatMap(namesOf);

  async function veilOf(g: Graph): Promise<{ veil: Veil; keep: Set<string>; names: string[] } | undefined> {
    const [all, everyone] = await Promise.all([store.all(), accounts!.everyone()]);
    const rows = all.filter(hides),
      ids = withChildren(g, asked(rows));
    // While the deletion runs, the new archive may be here already, without these people.
    for (const r of rows) for (const m of r.members) ids.add(m.id);
    // Also accounts of people who were deleted from the archive earlier.
    const gone = everyone.filter((p) => p.tree && (ids.has(p.tree) || isPrivate(p.tree)));
    if (!rows.length && !gone.length) return;
    const more = [...rows.flatMap((r) => [r.name, ...r.names]), ...gone.map((p) => p.name)].filter(isFull),
      writers = new Set([...rows.map((r) => r.account), ...gone.map((p) => p.id)].filter(Boolean)),
      scrub = scrubber(g, ids, more);
    // A document stays only when it was decided so for everybody whom it is about.
    const no = new Set<string>(),
      yes = new Set<string>();
    for (const r of rows)
      if (r.state === "waiting") papers(g, group(g, ids, r.person), scrub).forEach((d) => no.add(d.id));
      else {
        r.keep.forEach((id) => yes.add(id));
        r.remove.forEach((id) => no.add(id));
      }
    return {
      veil: {
        ids: new Map([...ids].map((id) => [id, aliasOf(id)])),
        scrub,
        by: (account, name) => (writers.has(account) ? nobody(g) : name),
      },
      keep: new Set([...yes].filter((id) => !no.has(id))),
      names: more,
    };
  }
  return {
    store,
    // Runs after the accepted changes are in the tree and before the access rules look at it.
    async revise(tree: Tree): Promise<Tree> {
      const v = await veilOf(tree.graph);
      return v ? { ...maskTree(tree, v.veil.ids, { names: v.names, keep: v.keep, rename }), veil: v.veil } : tree;
    },
    busy: async () => (await store.all()).some((r) => r.state === "deleting"),
    // Whether somebody with this name asked not to appear.
    async knows(g: Graph, name: string) {
      if (!isFull(name)) return false;
      const rows = await store.all(),
        it = mark(name);
      if (rows.some((r) => r.marks.includes(it))) return true;
      const ids = withChildren(g, asked(rows.filter(hides)));
      return names(g, ids).some((n) => mark(n) === it);
    },
    extend: (parts: Parts) => {
      accounts = parts.store;
      routes(parts);
    },
  };

  function routes({ app, now, signedIn, locked, allow, archive, hasOwnerKey }: Parts) {
    const bad = (c: Context, error = "input", status: 400 | 403 | 404 | 409 | 429 | 503 = 400) => c.json({ error }, status);
    const body = (c: Context) => c.req.json().catch(() => undefined);
    const closed = (c: Context) => bad(c, "Unable to open this record.", 503);
    // The family with everybody in it.
    const whole = async () => {
      const tree = await archive();
      return tree && world(tree.graph, await options.changes.all()).shown;
    };
    const mine = (rows: Row[], s: { person: { id: string; tree: string } }) =>
      rows.find((r) => r.state !== "done" && !!s.person.tree && r.person === s.person.tree) || rows.find((r) => r.alias === s.person.tree);

    app.get("/hidden", async (c) => {
      const s = await signedIn(c);
      if (!s) return locked(c);
      const [rows, g] = await Promise.all([store.all(), whole()]);
      if (!g) return closed(c);
      const r = mine(rows, s),
        self = g.people.find((p) => p.id === s.person.tree);
      const at = r && r.state !== "declined" ? r.at : now(),
        others = rows.filter((x) => hides(x) && x !== r);
      const all = self && withChildren(g, new Map([...asked(others), [self.id, at]]));
      return c.json({
        owner: s.owner,
        linked: !!self || !!r,
        state: r?.state || "",
        visible: !!r?.visible,
        // The owner did it, so only the owner can take it back.
        byOwner: !!r && r.state !== "done" && r.account !== s.person.id,
        note: r?.note || "",
        close: !!r?.close,
        children: self && all ? g.people.filter((p) => p.id !== self.id && group(g, all, self.id).has(p.id)).map((p) => p.name) : [],
      });
    });
    app.post("/hidden/ask", async (c) => {
      const s = await signedIn(c);
      if (!s) return locked(c);
      if (!(await allow(c, "hidden", s.person.id, 20, hour))) return bad(c, "slow", 429);
      const data = z.strictObject({ close: z.boolean() }).safeParse(await body(c));
      if (!data.success) return bad(c);
      const g = await whole();
      if (!g) return closed(c);
      const person = s.person.tree;
      if (!person || isPrivate(person) || !g.people.some((p) => p.id === person)) return bad(c, "notLinked", 409);
      // The site cannot run without the account of its owner.
      if (s.owner && data.data.close) return bad(c, "self");
      const r = await store.change<"changed">(aliasOf(person), (old) =>
        old && old.state !== "declined"
          ? { error: "changed" }
          : {
              ...blank, alias: aliasOf(person), state: "waiting", visible: !!old, person, account: s.person.id,
              name: s.person.name, at: now(), close: data.data.close,
            },
      );
      return r && "error" in r ? bad(c, r.error, 409) : c.json({ ok: true });
    });
    app.post("/hidden/cancel", async (c) => {
      const s = await signedIn(c);
      if (!s) return locked(c);
      if (!(await allow(c, "hidden", s.person.id, 20, hour))) return bad(c, "slow", 429);
      if (!s.person.tree) return bad(c, "changed", 409);
      const r = await store.change<"changed">(aliasOf(s.person.tree), (old) =>
        !old || old.account !== s.person.id || !["waiting", "approved"].includes(old.state)
          ? { error: "changed" }
          // Asking again and again does not get around a refusal.
          : old.visible ? { ...old, state: "declined" } : "delete",
      );
      return r && "error" in r ? bad(c, r.error, 409) : c.json({ ok: true });
    });

    // What a request means, for the owner to see before the decision.
    const effect = async (g: Graph, rows: Row[], r: Pick<Row, "person" | "at" | "name" | "keep" | "remove">) => {
      const others = rows.filter((x) => hides(x) && x.person !== r.person),
        all = withChildren(g, new Map([...asked(others), [r.person, r.at]])),
        ids = group(g, all, r.person),
        name = (id: string) => g.people.find((p) => p.id === id)?.name || "";
      const tags = (await options.pictures.all()).filter((p) => p.state !== "deleting" && p.tags.some((t) => ids.has(t.person))),
        alone = tags.filter((p) => p.tags.every((t) => ids.has(t.person))).length;
      return {
        name: name(r.person),
        children: [...ids].filter((id) => id !== r.person).map(name),
        staying: staying(g, r.person, all, r.at),
        alone: alonePhotos(g, ids) + alone,
        shared: sharedPhotos(g, ids) + tags.length - alone,
        papers: papers(g, ids, scrubber(g, ids, [r.name].filter(isFull))).map((d) => ({
          ...d, decision: r.keep.includes(d.id) ? "keep" : r.remove.includes(d.id) ? "remove" : "",
        })),
      };
    };
    const undecided = (e: Awaited<ReturnType<typeof effect>>, d: { keep: string[]; remove: string[] }) =>
      e.papers.some((p) => d.keep.includes(p.id) === d.remove.includes(p.id));

    app.get("/owner/hidden", async (c) => {
      const [rows, g, everyone] = await Promise.all([store.all(), whole(), accounts!.everyone()]);
      if (!g) return closed(c);
      const items = [];
      for (const r of rows.filter((r) => ["waiting", "approved", "deleting"].includes(r.state)).sort((a, b) => a.at - b.at)) {
        const p = everyone.find((p) => p.id === r.account);
        items.push({
          id: r.alias, rev: r.rev, state: r.state, visible: r.visible, at: r.at, close: r.close, by: r.name, email: p?.email || "",
          ...(await effect(g, rows, r)),
        });
      }
      return c.json({ items });
    });
    app.post("/owner/hidden/decide", async (c) => {
      const data = z
        .strictObject({ id: key, rev: z.number().int(), to: z.enum(["approved", "declined"]), note: z.string().max(2000).transform(tidy).pipe(z.string().max(500)).default(""), ...papersInput })
        .safeParse(await body(c));
      if (!data.success) return bad(c);
      const { id, rev, to, note, keep, remove } = data.data,
        [rows, g] = await Promise.all([store.all(), whole()]),
        row = rows.find((r) => r.alias === id);
      if (!g) return closed(c);
      if (!row) return bad(c, "missing", 404);
      if (to === "approved" && row.person && undecided(await effect(g, rows, row), { keep, remove })) return bad(c, "papers", 409);
      const r = await store.change<"changed">(id, (old) => {
        if (!old || old.rev !== rev || !(to === "approved" ? ["waiting"] : ["waiting", "approved"]).includes(old.state)) return { error: "changed" };
        if (to === "approved") return { ...old, state: to, visible: false, keep, remove, note: "" };
        // Nobody asked, so there is nobody to tell.
        return old.account ? { ...old, state: to, note, keep: [], remove: [] } : "delete";
      });
      return r && "error" in r ? bad(c, r.error, 409) : c.json({ ok: true });
    });
    // The owner hides somebody without a request. Also somebody who has died.
    app.get("/owner/hidden/look/:id", async (c) => {
      const [rows, g] = await Promise.all([store.all(), whole()]);
      if (!g) return closed(c);
      const id = c.req.param("id");
      if (isPrivate(id) || !g.people.some((p) => p.id === id)) return bad(c, "missing", 404);
      return c.json(await effect(g, rows, { person: id, at: now(), name: "", keep: [], remove: [] }));
    });
    app.post("/owner/hidden/add", async (c) => {
      const data = z.strictObject({ person: key, ...papersInput }).safeParse(await body(c));
      if (!data.success) return bad(c);
      const { person, keep, remove } = data.data,
        [rows, g] = await Promise.all([store.all(), whole()]);
      if (!g) return closed(c);
      if (isPrivate(person) || !g.people.some((p) => p.id === person)) return bad(c, "missing", 404);
      const row: Row = { ...blank, alias: aliasOf(person), state: "approved", person, at: now(), keep, remove };
      if (undecided(await effect(g, rows, row), row)) return bad(c, "papers", 409);
      const r = await store.change<"changed">(row.alias, (old) => (old && old.state !== "declined" ? { error: "changed" } : row));
      return r && "error" in r ? bad(c, r.error, 409) : c.json({ ok: true, id: row.alias });
    });

    // The deletion. The archive is on the owner's computer, so its script leads: start, change and send the
    // archive, done. After the start nobody can take a request back.
    app.post("/owner/hidden/start", async (c) => {
      if (!hasOwnerKey(c)) return bad(c, "owner", 403);
      const g = await whole();
      if (!g) return closed(c);
      const rows = await store.all(),
        ready = rows.filter((r) => r.state === "approved"),
        all = withChildren(g, asked(rows.filter((r) => r.state === "approved" || r.state === "deleting")));
      for (const r of ready) {
        const ids = group(g, all, r.person);
        await store.change(r.alias, (old) =>
          old?.state !== "approved" || old.rev !== r.rev
            ? { error: "changed" }
            : {
                ...old, state: "deleting", members: [...ids].map((id) => ({ id, alias: aliasOf(id) })),
                names: [...new Set([...names(g, ids), old.name].filter(Boolean))],
                marks: [...new Set([...names(g, ids), old.name].filter(isFull).map(mark))],
              },
        );
      }
      const going = (await store.all()).filter((r) => r.state === "deleting"),
        no = new Set(going.flatMap((r) => r.remove));
      return c.json({
        members: going.flatMap((r) => r.members),
        names: [...new Set(going.flatMap((r) => r.names))],
        keep: [...new Set(going.flatMap((r) => r.keep))].filter((id) => !no.has(id)),
      });
    });
    // The archive could not be changed, so everything is as it was.
    app.post("/owner/hidden/stop", async (c) => {
      if (!hasOwnerKey(c)) return bad(c, "owner", 403);
      for (const r of await store.all())
        if (r.state === "deleting") await store.change(r.alias, (old) => (old?.state === "deleting" ? { ...old, state: "approved", members: [], names: [], marks: [] } : { error: "changed" }));
      return c.json({ ok: true });
    });
    // Every step can run again, so a deletion that stopped half way is completed the next time.
    app.post("/owner/hidden/done", async (c) => {
      if (!hasOwnerKey(c)) return bad(c, "owner", 403);
      const tree = await archive();
      if (!tree) return closed(c);
      const rows = (await store.all()).filter((r) => r.state === "deleting"),
        members = rows.flatMap((r) => r.members),
        there = new Set(tree.graph.people.map((p) => p.id));
      // The archive with the names has to be replaced first.
      if (members.some((m) => there.has(m.id) || !there.has(m.alias))) return bad(c, "archive", 409);
      const everyone = await accounts!.everyone(),
        ids: Gone = new Map(members.map((m) => [m.id, m.alias])),
        own = everyone.filter((p) => ids.has(p.tree)),
        writers = new Set([...rows.map((r) => r.account), ...own.map((p) => p.id)].filter(Boolean));
      const scrub = scrubber(tree.graph, [], [...rows.flatMap((r) => r.names), ...own.map((p) => p.name)]);
      const veil: Veil = { ids, scrub, by: (account, name) => (writers.has(account) ? nobody(tree.graph) : name) };
      await options.changes.forget(veil);
      await options.pictures.forget(veil, now());
      for (const p of own) {
        const close = rows.some((r) => r.close && r.account === p.id);
        await accounts!.change(p.id, (x) => (close ? "delete" : ids.has(x.tree) ? { ...x, tree: ids.get(x.tree)! } : undefined));
        if (close) await accounts!.endSessions(p.id);
      }
      for (const r of rows)
        await store.change(r.alias, (old) => (old ? { ...blank, alias: r.alias, rev: old.rev, state: "done", person: "", at: 0, marks: old.marks } : { error: "changed" }));
      return c.json({ people: members.length });
    });
  }
}
