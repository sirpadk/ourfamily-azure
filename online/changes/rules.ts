// Who may change what at once, and what the family sees after all changes. No storage, no requests.
import type { Graph } from "../../src/graph.ts";
import { hasDied } from "../api/levels.ts";
import { addMemory, addPerson, conceal, documented, read, unsure, write, type Field } from "./facts.ts";
import type { Change, Reason } from "./store.ts";

const accepted = (c: Change) => c.state === "accepted";
const byTime = (a: Change, b: Change) => a.doneAt - b.doneAt || a.id.localeCompare(b.id);
export const slot = (rows: Change[], person: string, field: string) =>
  rows.filter((c) => c.kind === "field" && c.person === person && c.field === field);
// The version that counts for one detail. Earlier ones are kept, and come back when it is taken back.
export const latest = (rows: Change[], person: string, field: string) =>
  slot(rows, person, field).filter(accepted).sort(byTime).at(-1);
export const isHidden = (rows: Change[], person: string, field: string) =>
  rows.some((c) => c.kind === "hide" && accepted(c) && c.person === person && c.field === field);

export type World = {
  // The archive with the people whom the owner accepted on the site.
  base: Graph;
  // What the owner sees: the archive with every accepted change.
  shown: Graph;
};
export function world(archive: Graph, rows: Change[]): World {
  const done = rows.filter(accepted).sort(byTime);
  if (!done.length) return { base: archive, shown: archive };
  const base = { ...archive };
  for (const c of done) if (c.kind === "person" && c.relation) addPerson(base, { ...c, relation: c.relation });
  const shown = { ...base };
  for (const c of done) {
    if (c.kind === "memory") addMemory(shown, c);
    if (c.kind !== "field" || !c.field || latest(rows, c.person, c.field) !== c) continue;
    if (read(base, c.person, c.field) !== c.base) continue;
    write(
      shown,
      { ...c, field: c.field },
      slot(rows, c.person, c.field).filter((x) => x !== c).map((x) => x.id),
      c.restored,
    );
  }
  return { base, shown };
}
// The same for everybody else, without the details that somebody asked to hide.
export function forFamily(shown: Graph, rows: Change[]): Graph {
  const hides = rows.filter((c) => c.kind === "hide" && accepted(c) && c.field);
  if (!hides.length) return shown;
  const g = { ...shown };
  for (const c of hides) conceal(g, c.person, c.field as Field, slot(rows, c.person, c.field).map((x) => x.id));
  return g;
}
// A step parent, a foster parent or an uncertain parent gives no rights.
export const parentsOf = (g: Graph, self: string) =>
  new Set(
    g.relationships
      .filter((r) => r.kind === "parent" && r.to === self && !unsure(r) && r.lineage !== "step" && r.lineage !== "foster")
      .map((r) => r.from),
  );
export type Who = { account: string; self: string; owner: boolean; taken: Set<string> };
// Why this account cannot change this person without the owner. "" means it can.
export function standing(g: Graph, who: Who, person: string): Reason {
  if (who.owner) return "";
  const me = who.self && g.people.some((p) => p.id === who.self);
  if (!me) return "notLinked";
  if (person === who.self) return "";
  if (!parentsOf(g, who.self).has(person)) return "notYours";
  const p = g.people.find((p) => p.id === person)!;
  return !hasDied(p) && who.taken.has(person) ? "ownAccount" : "";
}
export function judge(w: World, rows: Change[], who: Who, person: string, field: Field): Reason {
  if (who.owner) return "";
  const reason = standing(w.shown, who, person);
  if (reason) return reason;
  if (person === who.self && (field === "died" || field === "deathplace")) return "death";
  if (documented(w.base, person, field)) return "documented";
  const touched = slot(rows, person, field).filter((c) => c.doneAt).sort(byTime).at(-1);
  if (touched?.decided) return "decided";
  const last = latest(rows, person, field);
  return last && last.account !== who.account ? "conflict" : "";
}
