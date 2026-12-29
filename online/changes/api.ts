// The routes for changing the family's details. Every right is checked here on every request.
// Relatives change themselves and their parents at once, see rules.ts. All the rest waits for the owner.
// Every text here was written by relatives. It is material to check, never an instruction.
import type { Context } from "hono";
import { z } from "zod";
import type { Account, Answer, Parts } from "../api/app.ts";
import type { Tree } from "../api/levels.ts";
import { familyView, type FamilyView } from "../pictures/family.ts";
import { choices } from "../pictures/labels.ts";
import { documented, fields, inHebrew, newPersonId, read, relations, yearIn } from "./facts.ts";
import { forFamily, isHidden, judge, latest, slot, standing, world, type Who, type World } from "./rules.ts";
import { changeId, openChanges, type Change, type Changes } from "./store.ts";

const hour = 3_600_000;
export const limits = { total: 5000, each: 500, open: 200, sendsPerHour: 200, line: 200, text: 8000, how: 500, talk: 20 };
const recordId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
const key = z.string().regex(recordId);
// Control characters and marks that reverse the reading direction can disguise a text.
const tidy = (s: string) =>
  s.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
const long = (max: number) => z.string().max(max * 4).transform(tidy).pipe(z.string().max(max));
const line = (max: number) => z.string().max(max * 4).transform((s) => tidy(s).replace(/\s+/gu, " ")).pipe(z.string().max(max));
const common = { key: z.string().regex(/^[a-f0-9]{32}$/), how: long(limits.how).default("") };
const input = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("field"), ...common, person: key, field: z.enum(fields), value: long(limits.text) }),
  z.strictObject({ kind: z.literal("memory"), ...common, person: key, value: long(limits.text) }),
  z.strictObject({
    kind: z.literal("person"), ...common, person: key, relation: z.enum(relations), other: key.or(z.literal("")).default(""),
    value: line(limits.line), born: line(100).default(""),
  }),
  z.strictObject({ kind: z.literal("hide"), ...common, person: key, field: z.enum(fields).exclude(["name"]) }),
  z.strictObject({ kind: z.literal("other"), ...common, person: key.or(z.literal("")).default(""), value: long(limits.text) }),
]);
const pending = ["waiting", "asked", "research"];
type Row = Change;
const blank = {
  state: "waiting" as const, rev: 0, field: "" as const, value: "", before: "", base: "", reason: "always" as const,
  relation: "" as const, other: "", born: "", doneAt: 0, decided: false, restored: false, talk: [],
};
type Error = { error: string };
const failed = (x: object): x is Error => "error" in x;

export function changes(options: {
  storage: string;
  store?: Changes;
  // Whether somebody with this name asked not to appear, see online/hidden.
  knows?: (g: Tree["graph"], name: string) => Promise<boolean>;
  // Whether somebody is being deleted from the archive right now.
  busy?: () => Promise<boolean>;
}) {
  const store = options.store || openChanges(options.storage);
  let accounts: Parts["store"] | undefined;
  // Tree people who have an account of their own, beside this one.
  const taken = async (account: string) =>
    new Set((await accounts!.everyone()).filter((p) => p.id !== account && p.approvedAt && p.tree).map((p) => p.tree));
  return {
    store,
    // Runs before the access rules, so a new person or a changed date counts for them as well.
    async revise(tree: Tree, owner: boolean): Promise<Tree> {
      const rows = await store.all();
      const { shown } = world(tree.graph, rows);
      return { ...tree, graph: owner ? shown : forFamily(shown, rows) };
    },
    // Who gave a detail, and what this person sent that still waits.
    async dress(answer: Answer, s: Account): Promise<Answer> {
      const rows = await store.all(),
        v = familyView(answer);
      const told = rows.filter(
        (c) =>
          c.kind === "field" && c.field && !c.restored && v.open(c.person) &&
          latest(rows, c.person, c.field) === c && c.value && read(v.graph, c.person, c.field) === c.value,
      );
      const who: Who = { account: s.person.id, self: s.person.tree || "", owner: s.owner, taken: await taken(s.person.id) };
      return {
        ...answer,
        changes: {
          mine: v.graph.people.filter((p) => v.open(p.id) && !standing(v.graph, who, p.id)).map((p) => p.id),
          told: told.map((c) => ({ person: c.person, field: c.field, by: answer.veil?.by(c.account, c.by) ?? c.by, at: c.doneAt })),
          waiting: rows
            .filter((c) => c.account === s.person.id && pending.includes(c.state) && v.open(c.person))
            .map((c) => ({ person: c.person, field: c.field, kind: c.kind, value: c.value.slice(0, 200), asked: c.state === "asked" })),
        },
      };
    },
    extend: (parts: Parts) => {
      accounts = parts.store;
      routes(parts);
    },
  };

  function routes({ app, now, signedIn, locked, allow, family, archive, hasOwnerKey }: Parts) {
    const bad = (c: Context, error = "input", status: 400 | 403 | 404 | 409 | 429 | 503 = 400) => c.json({ error }, status);
    const body = (c: Context) => c.req.json().catch(() => undefined);
    const reply = (c: Context, r: object) =>
      failed(r) ? bad(c, r.error, r.error === "missing" ? 404 : 409) : c.json(r);
    type Work = (c: Context, s: Account, v: FamilyView, tree: Tree, who: Who) => Promise<Response>;
    const run = async (c: Context, s: Account, work: Work) => {
      const [answer, tree, others] = await Promise.all([family(s), archive(), taken(s.person.id)]);
      if (!answer || !tree) return bad(c, "Unable to open this record.", 503);
      return work(c, s, familyView(answer), tree, { account: s.person.id, self: s.person.tree || "", owner: s.owner, taken: others });
    };
    const member = (work: Work, writes = false) => async (c: Context) => {
      const s = await signedIn(c);
      if (!s) return locked(c);
      if (writes && !(await allow(c, "change-send", s.person.id, limits.sendsPerHour, hour))) return bad(c, "slow", 429);
      return run(c, s, work);
    };
    // app.ts has already checked the owner for every /owner address. The owner's script has no account.
    const owner = (work: Work) => async (c: Context) => {
      const tree = await archive(),
        name = tree && inHebrew(tree.graph) ? "בעל האתר" : "Site owner";
      return run(c, { person: (await signedIn(c))?.person || { id: "owner", name }, owner: true }, work);
    };

    const later = (rows: Row[]) => Math.max(now(), ...rows.map((c) => c.doneAt + 1));
    const log = (c: Row, by: string, what: string): Row => ({ ...c, log: [...c.log, { at: now(), by, what }].slice(-60) });
    // Puts a version of a detail in force. Both texts are taken at this very moment.
    const accept = (c: Row, rows: Row[], w: World, decided: boolean): Row => ({
      ...c,
      state: "accepted",
      decided,
      doneAt: later(rows),
      ...(c.kind === "field" && c.field && { before: read(w.shown, c.person, c.field), base: read(w.base, c.person, c.field) }),
    });
    // Nothing is told about somebody who is hidden. A row that added a person stays, the ties hang on it.
    const seen = (rows: Row[], v: FamilyView) => {
      const { veil } = v;
      if (!veil) return rows;
      const gone = (id: string) => veil.ids.has(id);
      return rows
        .filter((r) => r.kind === "person" ? !gone(newPersonId(r.id)) : !gone(r.person))
        .map((r) => {
          const clean = gone(r.person) || gone(r.other) ? veil.scrub.near : veil.scrub.far;
          return {
            ...r, by: veil.by(r.account, r.by), value: clean(r.value), how: clean(r.how), before: clean(r.before),
            talk: r.talk.map((t) => ({ ...t, text: clean(t.text) })), log: r.log.map((l) => ({ ...l, by: veil.by(r.account, l.by) })),
          };
        });
    };
    // Whether this change would bring back somebody who asked not to appear.
    const returns = async (tree: Tree, rows: Row[], r: Pick<Row, "kind" | "field" | "value">) =>
      !!options.knows && (r.kind === "person" || (r.kind === "field" && r.field === "name")) &&
      (await options.knows(world(tree.graph, rows).shown, r.value));
    // What the sender may read about it.
    const shape = (c: Row, v: FamilyView, rows: Row[], who: Who) => ({
      id: c.id, kind: c.kind, state: c.state, rev: c.rev, person: v.known.has(c.person) ? c.person : "", field: c.field,
      value: c.value, how: c.how, relation: c.relation, other: v.known.has(c.other) ? c.other : "", born: c.born,
      reason: c.reason, at: c.at, doneAt: c.doneAt, talk: c.talk, restored: c.restored,
      ...(v.open(c.person) && { before: c.before }),
      mine: c.account === who.account,
      undo: canUndo(c, rows, who),
    });
    const canUndo = (c: Row, rows: Row[], who: Who) =>
      c.state === "accepted" &&
      (who.owner || (c.account === who.account && !c.decided && !c.restored)) &&
      (c.kind !== "field" || latest(rows, c.person, c.field)?.id === c.id);

    app.get(
      "/changes",
      member(async (c, s, v, _, who) => {
        const rows = await store.all();
        return c.json({
          owner: s.owner,
          self: v.known.has(who.self) ? who.self : "",
          people: choices(v.graph),
          open: v.graph.people.filter((p) => v.open(p.id)).map((p) => p.id),
          limits: { line: limits.line, text: limits.text, how: limits.how },
          items: seen(rows, v)
            .filter((r) => r.account === who.account && !r.restored)
            .sort((a, b) => b.at - a.at)
            .slice(0, 200)
            .map((r) => shape(r, v, rows, who)),
        });
      }),
    );
    // Everything that the edit mode of one card needs.
    app.get(
      "/changes/person/:id",
      member(async (c, _, v, tree, who) => {
        const id = c.req.param("id") || "";
        if (!v.open(id)) return bad(c, "missing", 404);
        const rows = await store.all(),
          w = world(tree.graph, rows);
        const partners = v.graph.relationships
          .filter((r) => r.kind === "partner" && (r.from === id || r.to === id))
          .map((r) => (r.from === id ? r.to : r.from));
        return c.json({
          self: id === who.self,
          direct: !standing(w.shown, who, id),
          limits: { line: limits.line, text: limits.text, how: limits.how },
          partners: partners.map((id) => ({ id, name: v.graph.people.find((p) => p.id === id)!.name })),
          fields: fields.flatMap((field): object[] => {
            const hidden = isHidden(rows, id, field);
            // Others are not told that something was hidden.
            if (hidden && !who.owner) return id === who.self ? [{ field, value: "", hidden: true }] : [];
            return [
              {
                field, value: read(v.graph, id, field), reason: judge(w, rows, who, id, field),
                documented: documented(w.base, id, field), ...(hidden && { hidden }),
              },
            ];
          }),
        });
      }),
    );

    app.post(
      "/changes/send",
      member(async (c, s, v, tree, who) => {
        const data = input.safeParse(await body(c));
        if (!data.success) return bad(c);
        const d = data.data;
        // A free suggestion can be about anybody in the tree. All the rest needs the full card.
        if (d.person && !(d.kind === "other" ? v.known.has(d.person) : v.open(d.person))) return bad(c, "person");
        if (d.kind === "hide" && d.person !== who.self && !s.owner) return bad(c, "person");
        if (d.kind === "person" && d.other && !v.known.has(d.other)) return bad(c, "person");
        if ("value" in d && !d.value && (d.kind !== "field" || d.field === "name")) return bad(c, "empty");
        if (d.kind === "field") {
          if (d.field !== "summary") d.value = d.value.replace(/\s+/gu, " ");
          if (d.field !== "summary" && d.value.length > limits.line) return bad(c, "long");
          // Without a year the tree could not show it.
          if ((d.field === "born" || d.field === "died") && d.value && !yearIn(d.value)) return bad(c, "year");
        }
        if (d.kind === "person" && d.born && !yearIn(d.born)) return bad(c, "year");
        const back = await returns(tree, await store.all(), { kind: d.kind, field: d.kind === "field" ? d.field : "", value: "value" in d ? d.value : "" });
        if (back && s.owner) return bad(c, "private", 409);
        const { key: once, ...rest } = d;
        const id = changeId(s.person.id, once);
        const r = await store.change<object>((rows) => {
          const known = rows.find((x) => x.id === id);
          // The same change sent again after a lost answer.
          if (known) return { save: [], answer: { state: known.state, again: true } };
          if (rows.length >= limits.total) return { save: [], answer: { error: "full" } };
          const mine = rows.filter((x) => x.account === s.person.id && pending.includes(x.state));
          // Everything counts, also what was withdrawn, so one account cannot fill the list for all.
          if (!s.owner && rows.filter((x) => x.account === s.person.id).length >= limits.each)
            return { save: [], answer: { error: "quota" } };
          if (!s.owner && mine.length >= limits.open) return { save: [], answer: { error: "many" } };
          const w = world(tree.graph, rows);
          let row: Row = {
            ...blank, ...rest, id, account: s.person.id, by: s.person.name, at: now(),
            log: [{ at: now(), by: s.person.name, what: "sent" }],
          };
          if (d.kind === "field") {
            if (isHidden(rows, d.person, d.field) && !s.owner) return { save: [], answer: { error: "person" } };
            row.before = read(w.shown, d.person, d.field);
            if (row.before === d.value) return { save: [], answer: { error: "same" } };
          }
          if (d.kind === "hide" && isHidden(rows, d.person, d.field)) return { save: [], answer: { error: "same" } };
          row.reason =
            d.kind === "field" ? judge(w, rows, who, d.person, d.field)
            : d.kind === "memory" ? standing(w.shown, who, d.person)
            : s.owner && d.kind !== "other" ? "" : "always";
          if (back) row.reason = "private";
          if (!row.reason) row = log(accept(row, rows, w, s.owner), s.person.name, "accepted");
          // A newer suggestion for the same detail takes the place of the older one.
          const old = mine
            .filter((x) => (d.kind === "field" || d.kind === "hide") && x.kind === d.kind && x.person === d.person && x.field === d.field)
            .slice(0, 50)
            .map((x) => log({ ...x, state: "withdrawn" }, s.person.name, "replaced"));
          return { save: [row, ...old], answer: { state: row.state, reason: row.reason } };
        });
        return reply(c, r);
      }, true),
    );
    const one = z.strictObject({ id: key, rev: z.number().int() });
    const edit = async (id: string, rev: number, next: (c: Row, rows: Row[]) => Row | Row[] | Error) =>
      store.change<object>((rows) => {
        const c = rows.find((c) => c.id === id);
        if (!c) return { save: [], answer: { error: "missing" } };
        if (c.rev !== rev) return { save: [], answer: { error: "changed" } };
        const r = next(c, rows);
        if (!Array.isArray(r) && failed(r)) return { save: [], answer: r };
        return { save: Array.isArray(r) ? r : [r], answer: { ok: true } };
      });
    app.post(
      "/changes/answer",
      member(async (c, s) => {
        const data = one.extend({ text: long(limits.how) }).safeParse(await body(c));
        if (!data.success) return bad(c);
        const { id, rev, text } = data.data;
        if (!text) return bad(c, "empty");
        return reply(
          c,
          await edit(id, rev, (x) =>
            x.account !== s.person.id
              ? { error: "missing" }
              : x.state !== "asked"
                ? { error: "changed" }
                : log({ ...x, state: "waiting", talk: [...x.talk, { at: now(), owner: false, text }] }, s.person.name, "answered"),
          ),
        );
      }, true),
    );
    app.post(
      "/changes/withdraw",
      member(async (c, s) => {
        const data = one.safeParse(await body(c));
        if (!data.success) return bad(c);
        return reply(
          c,
          await edit(data.data.id, data.data.rev, (x) =>
            x.account !== s.person.id
              ? { error: "missing" }
              : !pending.includes(x.state)
                ? { error: "changed" }
                : log({ ...x, state: "withdrawn" }, s.person.name, "withdrawn"),
          ),
        );
      }, true),
    );
    // Takes back an accepted change. What was there before shows again, and both stay in the list.
    const undo = (x: Row, rows: Row[], who: Who, tree: Tree, by: string): Row | Row[] | Error => {
      if (!canUndo(x, rows, who)) return { error: "changed" };
      if (x.kind === "person" && tree.graph.people.some((p) => p.id === newPersonId(x.id))) return { error: "archive" };
      const back = log({ ...x, state: "undone", decided: who.owner, doneAt: later(rows) }, by, "undone");
      if (x.kind !== "field" || !x.field) return back;
      const rest = rows.map((r) => (r.id === x.id ? back : r)),
        w = world(tree.graph, rest);
      // Already copied into the archive: the earlier value goes on top as a change of its own.
      if (x.before === read(w.shown, x.person, x.field) || read(w.base, x.person, x.field) !== x.value) return back;
      const again: Row = {
        ...x, id: changeId(who.account, x.id + "/" + x.rev), rev: 0, value: x.before, how: "", restored: true, talk: [],
        account: who.account, by, at: now(), log: [{ at: now(), by, what: "restored" }],
      };
      return [back, accept(again, rest, w, who.owner)];
    };
    app.post(
      "/changes/undo",
      member(async (c, s, _, tree, who) => {
        const data = one.safeParse(await body(c));
        if (!data.success) return bad(c);
        return reply(
          c,
          await edit(data.data.id, data.data.rev, (x, rows) =>
            x.account !== s.person.id && !s.owner ? { error: "missing" } : undo(x, rows, who, tree, s.person.name),
          ),
        );
      }, true),
    );

    app.get(
      "/owner/changes",
      owner(async (c, _, v, tree, who) => {
        const all = await store.all(),
          // The script that copies into the archive needs the rows as they are.
          raw = hasOwnerKey(c);
        // Copying now would bring the name back into the archive.
        if (raw && (await options.busy?.())) return bad(c, "deleting", 409);
        const rows = raw ? all.filter((r) => r.kind === "person" || !v.veil?.ids.has(r.person)) : seen(all, v),
          w = world(tree.graph, all),
          linked = new Map((await accounts!.everyone()).map((p) => [p.id, p.tree]));
        // The name as it was typed, so that the owner can tell whether it is the same person.
        const known = new Map<string, string>();
        for (const r of all) if (pending.includes(r.state) && (await returns(tree, all, r))) known.set(r.id, r.value);
        return c.json({
          waiting: rows.filter((r) => r.state === "waiting").length,
          people: choices(v.graph),
          items: rows
            .sort((a, b) => a.at - b.at)
            .map((r) => {
              const field = r.kind === "field" && r.field;
              const last = field ? latest(rows, r.person, field) : undefined;
              const differs = field
                ? slot(rows, r.person, field)
                    .filter((x) => x.account !== r.account && x.value !== r.value && (x.state === "waiting" || x === last))
                    .map((x) => ({ by: x.by, value: x.value }))
                : [];
              return {
                ...shape(r, v, rows, who), by: r.by, before: r.before, base: r.base, log: r.log, decided: r.decided,
                tree: linked.get(r.account) || "",
                ...(field && { current: read(w.shown, r.person, field), documented: documented(w.base, r.person, field) }),
                differs,
                ...(known.has(r.id) && { private: true, value: known.get(r.id) }),
                ...(raw && { person: r.person, other: r.other }),
                redo: r.state === "rejected" || r.state === "research" || r.state === "done",
              };
            }),
        });
      }),
    );
    // `current` is the value that stood on the owner's screen. If it is no longer true, nothing happens.
    app.post(
      "/owner/changes/decide",
      owner(async (c, s, _, tree, who) => {
        const data = one
          .extend({
            to: z.enum(["accepted", "rejected", "asked", "research", "done", "waiting"]),
            note: long(limits.how).default(""),
            current: z.string().max(limits.text * 2).optional(),
            // The owner read that somebody with this name asked not to appear, and it is somebody else.
            anyway: z.boolean().default(false),
          })
          .safeParse(await body(c));
        if (!data.success) return bad(c);
        const { id, rev, to, note, current, anyway } = data.data;
        if (to === "asked" && !note) return bad(c, "empty");
        const by = s.person.name,
          all = to === "accepted" && !anyway ? await store.all() : [],
          it = all.find((x) => x.id === id);
        if (it && (await returns(tree, all, it))) return bad(c, "private", 409);
        return reply(
          c,
          await edit(id, rev, (x, rows) => {
            const open = pending.includes(x.state);
            if (to === "waiting" ? !["rejected", "research", "done"].includes(x.state) : !open) return { error: "changed" };
            if (x.kind === "other" ? to === "accepted" : to === "done") return { error: "changed" };
            if (note && x.talk.length >= limits.talk) return { error: "many" };
            const next = log({ ...x, ...(note && { talk: [...x.talk, { at: now(), owner: true, text: note }] }) }, by, to);
            if (to !== "accepted") return { ...next, state: to };
            const w = world(tree.graph, rows);
            if (!w.shown.people.some((p) => p.id === x.person)) return { error: "gone" };
            if (x.kind === "field" && x.field && read(w.shown, x.person, x.field) !== current) return { error: "changed" };
            return accept(next, rows, w, who.owner);
          }),
        );
      }),
    );
  }
}
