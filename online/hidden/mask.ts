// Takes people out of the family and leaves "a private person" in their place, with the ties to parents,
// partners and children. The site uses it on every request, and online/tools/private.ts uses the same
// function to delete the details from the archive for good. No storage and no requests here.
import { isPrivate, privateEnglish, privateName, type Graph } from "../../src/graph.ts";
import type { Study } from "../../src/study.ts";
import { hasDied, translations, type Tree } from "../api/levels.ts";
import { inHebrew, isAbout, read } from "../changes/facts.ts";
import { parentsOf } from "../changes/rules.ts";

// From the id in the archive to the id that everybody sees instead.
export type Gone = Map<string, string>;
export type Doc = { id: string; title: string };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const plain = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const hebrew = (s: string) => /[\u0590-\u05ff]/.test(s);
type Person = Graph["people"][number];
export const namesOf = (p?: Person) =>
  p ? [...new Set([p.name, ...(p.names || []).map((n) => n.value), ...(p.aliases || [])].map((n) => n.trim()))] : [];
// A first name alone fits too many people to take it out of a text about somebody else.
export const isFull = (name: string) => /\S\s+\S/.test(name.trim());

// Under 18 for certain. An unknown or a rough date never counts.
export function isMinor(g: Graph, p: Person, at: number) {
  if (hasDied(p)) return false;
  const birth = g.events.find((e) => e.kind === "birth" && isAbout(e, p.id) && !["possible", "disputed"].includes(e.status || "")),
    when = birth?.when?.normalized;
  if (!p.born && when && when.kind !== "on") return false;
  const text = p.born || (when?.kind === "on" ? when.date : read(g, p.id, "born") || (birth?.year ? "" + birth.year : ""));
  if (/בערך|בקירוב|משוער|סביב|לפני|אחרי|מאז|עד |about|circa|\bc\.|before|after|since|until|\?|\d{4}\s?[-–]\s?\d{4}/i.test(text)) return false;
  const years = text.match(/(?<!\d)(19|20)\d{2}(?!\d)/g);
  if (years?.length !== 1) return false;
  const today = new Date(at),
    age = today.getUTCFullYear() - Number(years[0]);
  if (age < 18) return age >= 0;
  if (age > 18) return false;
  const iso = text.match(/\d{4}-(\d\d)-(\d\d)/),
    local = text.match(/(?<!\d)(\d{1,2})[./](\d{1,2})[./]\d{4}/),
    [month, day] = iso ? [+iso[1], +iso[2]] : local ? [+local[2], +local[1]] : [0, 0];
  return !!month && (today.getUTCMonth() + 1) * 100 + today.getUTCDate() < month * 100 + day;
}
// Everybody who is hidden when these people asked: also their children who were minors at that time, if no
// other known parent is left who did not ask.
export function withChildren(g: Graph, asked: Map<string, number>) {
  const all = new Set(asked.keys()),
    people = new Map(g.people.map((p) => [p.id, p]));
  for (const p of g.people) {
    if (all.has(p.id) || isPrivate(p.id)) continue;
    const parents = [...parentsOf(g, p.id)],
      times = parents.flatMap((id) => asked.get(id) ?? []);
    if (!times.length || !isMinor(g, p, Math.max(...times))) continue;
    if (parents.every((id) => asked.has(id) || isPrivate(id) || !people.has(id) || hasDied(people.get(id)!))) all.add(p.id);
  }
  return all;
}
// Children of the one who asked who stay in the tree although they are minors, or whose age is not known.
export function staying(g: Graph, person: string, all: Set<string>, at: number) {
  return g.people
    .filter((p) => !all.has(p.id) && !isPrivate(p.id) && !hasDied(p) && parentsOf(g, p.id).has(person))
    .map((p) => ({ name: p.name, why: isMinor(g, p, at) ? "parent" : read(g, p.id, "born") ? "adult" : "unknown" }))
    .filter((p) => p.why !== "adult");
}

export type Scrub = {
  // Takes the full names out, for a text about anybody.
  far: (text: string) => string;
  // Also the first names, for a text that is tied to one of these people.
  near: (text: string) => string;
};
// Hebrew letters like "and" and "to" are written together with the name.
const finder = (name: string) =>
  new RegExp("(?<![\\p{L}\\p{N}])([ולבשמהכ]{0,3}[-־]?)" + name.trim().split(/\s+/).map(escape).join("[\\s־-]+") + "(?![\\p{L}\\p{N}])", "giu");
export function scrubber(g: Graph, gone: Iterable<string>, more: string[] = []): Scrub {
  const ids = new Set(gone),
    names = [...g.people.filter((p) => ids.has(p.id)).flatMap(namesOf), ...more],
    // Grandfather and grandson often have the same name. The one who stays keeps it.
    others = g.people.filter((p) => !ids.has(p.id)).flatMap(namesOf),
    kept = new Set(others.map(plain)),
    firstKept = new Set(others.map((n) => plain(n).split(" ")[0]));
  const long = names.filter((n) => isFull(n) && !kept.has(plain(n)));
  const short = names.map((n) => n.trim().split(/\s+/)[0]).filter((n) => n.length > 1 && !firstKept.has(plain(n)));
  const rules = (list: string[]) =>
    [...new Set(list)].sort((a, b) => b.length - a.length).map((n) => [finder(n), hebrew(n) ? privateName : privateEnglish] as const);
  const run = (list: ReturnType<typeof rules>) => (text: string) =>
    list.reduce((t, [find, word]) => t.replace(find, (_, before) => before + word), text);
  const far = rules(long),
    near = [...far, ...rules(short)];
  return { far: run(far), near: run(near) };
}
// Runs over every text of a record. Ids, dates, addresses and checksums stay as they are.
const fixed = new Set(["id", "from", "to", "person", "people", "sources", "events", "place", "media", "status", "sha256", "url", "links", "subject", "subjects", "question", "source", "search", "at", "state", "kind", "derivedFrom", "supersedes", "searches", "dependsOn", "supporting", "opposing", "object", "places"]);
function words<T>(row: T, scrub: (s: string) => string, textKeys: string[] = []): T {
  const walk = (v: any, key = ""): any =>
    typeof v === "string"
      ? fixed.has(key) && !textKeys.includes(key) ? v : scrub(v)
      : Array.isArray(v) ? v.map((x) => walk(x, key))
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]))
      : v;
  return walk(row);
}
const isPhoto = (m: Graph["media"][number]) => m.kind === "photo" || m.kind === "portrait";
// Documents that tell about these people. The owner decides about each one.
export function papers(g: Graph, gone: Iterable<string>, scrub: Scrub): Doc[] {
  const ids = new Set(gone),
    about = new Set(g.events.filter((e) => e.people.some((id) => ids.has(id))).map((e) => e.id));
  return g.media
    .filter(
      (m) =>
        !isPhoto(m) &&
        (m.people.some((id) => ids.has(id)) ||
          m.events?.some((id) => about.has(id)) ||
          [m.caption, m.transcription, m.translation].some((t) => t && scrub.far(t) !== t)),
    )
    .map((m) => ({ id: m.id, title: m.caption.replace(/\s+/g, " ").slice(0, 200) }));
}
export const alonePhotos = (g: Graph, gone: Set<string>) =>
  g.media.filter((m) => isPhoto(m) && m.people.length && m.people.every((id) => gone.has(id))).length;
export const sharedPhotos = (g: Graph, gone: Set<string>) =>
  g.media.filter((m) => isPhoto(m) && m.people.some((id) => gone.has(id)) && !m.people.every((id) => gone.has(id))).length;

type Options = {
  // Names of their accounts, which can differ from the name in the tree.
  names?: string[];
  // Documents that the owner decided to leave as they are.
  keep?: Set<string>;
  // A new id for a tie or an event, because the old one can hold the name.
  rename: (kind: string, id: string) => string;
};
export function mask(g: Graph, gone: Gone, { names = [], keep = new Set(), rename }: Options): Graph {
  const scrub = scrubber(g, gone.keys(), names),
    hebrewText = inHebrew(g),
    is = (id: string) => gone.has(id),
    to = (id: string) => gone.get(id) || id,
    ids = [...gone.keys()];
  const relatives = new Set(g.relationships.flatMap((r) => (is(r.from) ? [r.to] : is(r.to) ? [r.from] : [])));
  // Old ids of ties and events that got a new one.
  const moved = { relationships: new Map<string, string>(), events: new Map<string, string>() };
  const before = { sources: new Set<string>(), places: new Set<string>() };
  const drop = { events: new Set<string>(), media: new Set<string>(), notes: new Set<string>() };
  const note = (row: any, into = before.sources) => {
    const walk = (v: any, key = ""): void => {
      if (typeof v === "string") {
        if (key === "sources") into.add(v);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
    };
    walk(row);
  };

  const out: Graph = { ...g, ...(g.root && { root: to(g.root) }), title: scrub.far(g.title) };
  const there = new Set(g.people.filter((p) => !is(p.id)).map((p) => p.id));
  out.people = [];
  for (const p of g.people) {
    if (!is(p.id)) {
      const { name, names, aliases, ...rest } = p;
      // A namesake keeps the name.
      out.people.push({ ...words(rest, relatives.has(p.id) ? scrub.near : scrub.far, ["question"]), name, ...(names && { names }), ...(aliases && { aliases }) } as Person);
      continue;
    }
    note(p);
    if (!there.has(to(p.id))) out.people.push({ id: to(p.id), name: hebrewText ? privateName : privateEnglish });
    there.add(to(p.id));
  }
  const ties = new Set<string>();
  out.relationships = g.relationships.flatMap((r) => {
    const tie = [to(r.from), to(r.to), r.kind].join(" ");
    if (!is(r.from) && !is(r.to)) {
      ties.add(tie);
      return [words(r, scrub.far)];
    }
    note(r);
    if (ties.has(tie)) return [];
    ties.add(tie);
    const id = rename("tie", r.id);
    moved.relationships.set(r.id, id);
    return [{ id, from: to(r.from), to: to(r.to), kind: r.kind, ...(r.lineage && { lineage: r.lineage }), ...(r.status && { status: r.status }) }];
  });
  out.events = g.events.flatMap((e): Graph["events"] => {
    const named = [...e.people, ...(e.roles || []).map((r) => r.person), ...(e.accounts || []).map((a) => a.person)];
    if (!named.some(is)) return [words(e, scrub.far)];
    const others = e.people.filter((id) => !is(id));
    if (!others.length || ids.some((id) => ["birth", "death", "burial", "occupation"].includes(e.kind) && isAbout(e, id))) {
      note(e);
      e.locations?.forEach((l) => before.places.add(l.place));
      drop.events.add(e.id);
      return [];
    }
    if (e.people.some(is) && (e.kind === "marriage" || e.kind === "divorce")) {
      // That they were married, and perhaps divorced, is part of the tie. When and where is not.
      note(e);
      e.locations?.forEach((l) => before.places.add(l.place));
      const id = rename("event", e.id);
      moved.events.set(e.id, id);
      return [{ id, people: [...new Set(e.people.map(to))], kind: e.kind, text: e.kind === "marriage" ? (hebrewText ? "נישואין" : "Marriage") : hebrewText ? "גירושין" : "Divorce", ...(e.status && { status: e.status }) }];
    }
    e.accounts?.filter((a) => is(a.person)).forEach((a) => note(a));
    const { roles, accounts, ...rest } = e;
    return [
      words(
        {
          ...rest, people: others,
          ...(roles && { roles: roles.filter((r) => !is(r.person)) }),
          ...(accounts && { accounts: accounts.filter((a) => !is(a.person)) }),
        },
        scrub.near,
      ),
    ];
  });
  const docs = new Set(papers(g, ids, scrub).map((d) => d.id));
  for (const m of g.media)
    if (isPhoto(m) ? m.people.length && m.people.every(is) : docs.has(m.id) && !keep.has(m.id)) drop.media.add(m.id);
  // A piece that was cut out of a file goes together with it, unless it shows only other people.
  for (let more = true; more; ) {
    more = false;
    for (const m of g.media)
      if (m.derivedFrom && drop.media.has(m.derivedFrom.media) && !drop.media.has(m.id) && !isPhoto(m)) more = !!drop.media.add(m.id);
  }
  out.media = g.media.flatMap((m): Graph["media"] => {
    if (drop.media.has(m.id)) {
      note(m);
      return [];
    }
    const touched = m.people.some(is),
      row = docs.has(m.id) ? { ...m } : words({ ...m }, touched ? scrub.near : scrub.far);
    // The name of a file can tell who is on it.
    if (m.filename && (touched || docs.has(m.id) || scrub.far(m.filename) !== m.filename)) row.filename = "file" + (m.filename.match(/\.[a-z0-9]{1,5}$/i)?.[0] || "");
    else if (m.filename) row.filename = m.filename;
    row.people = m.people.filter((id) => !is(id));
    if (m.events) row.events = m.events.filter((id) => !drop.events.has(id)).map((id) => moved.events.get(id) || id);
    if (m.derivedFrom && drop.media.has(m.derivedFrom.media)) delete row.derivedFrom;
    return [row];
  });
  out.notes = g.notes.flatMap((n) => {
    const others = n.people.filter((id) => !is(id));
    if (n.people.length && !others.length) {
      note(n);
      drop.notes.add(n.id);
      return [];
    }
    return [{ ...words(n, others.length < n.people.length ? scrub.near : scrub.far), people: others }];
  });
  if (g.study) out.study = research(g.study, { is, scrub, drop, moved, note });
  // Sources and places that only stood behind what is gone.
  const still = new Set<string>();
  for (const kind of ["people", "relationships", "events", "media", "notes", "places"] as const) out[kind].forEach((r) => note(r, still));
  for (const rows of Object.values(out.study || {})) (rows as object[]).forEach((r) => note(r, still));
  for (const r of out.study?.readings || []) still.add(r.source);
  out.sources = g.sources.filter((s) => still.has(s.id) || !before.sources.has(s.id)).map((s) => words(s, scrub.far));
  const located = new Set([
    ...out.events.flatMap((e) => (e.locations || []).map((l) => l.place)),
    ...(out.study?.organizations || []).flatMap((o) => o.places || []),
  ]);
  out.places = g.places.filter((p) => located.has(p.id) || !before.places.has(p.id));
  return out;
}
// The research log. What was only about these people goes, together with what was built on it.
function research(
  s: Study,
  o: {
    is: (id: string) => boolean;
    scrub: Scrub;
    drop: Record<"events" | "media" | "notes", Set<string>>;
    moved: Record<"relationships" | "events", Map<string, string>>;
    note: (row: any) => void;
  },
): Study {
  const lost = (subject: string) => {
    const [kind, id] = subject.split(":");
    return kind === "people" ? o.is(id) : !!(o.drop as Record<string, Set<string>>)[kind]?.has(id);
  };
  const there = (subject: string) => {
    const [kind, id] = subject.split(":");
    return kind + ":" + ((o.moved as Record<string, Map<string, string>>)[kind]?.get(id) || id);
  };
  const out: any = {};
  const gone: Record<string, Set<string>> = {};
  const sift = (kind: keyof Study, stays: (r: any) => boolean, change: (r: any) => any = (r) => r) => {
    const rows = (s as any)[kind] as any[] | undefined;
    if (!rows) return;
    gone[kind] = new Set();
    out[kind] = rows.flatMap((r) => {
      if (stays(r)) return [r];
      gone[kind].add(r.id);
      o.note(r);
      return [];
    }).map(change);
  };
  const without = (kind: string, ids?: string[]) => ids?.filter((id) => !gone[kind]?.has(id));
  sift("questions", (r) => r.subjects.some((x: string) => !lost(x)), (r) => ({
    ...words(r, r.subjects.some(lost) ? o.scrub.near : o.scrub.far, ["question"]),
    subjects: r.subjects.filter((x: string) => !lost(x)).map(there),
  }));
  const asked = (r: any) => !gone.questions?.has(r.question);
  sift("searches", asked, (r) => words(r, o.scrub.far));
  sift("readings", (r) => !(r.search && gone.searches?.has(r.search)) && !(r.media && o.drop.media.has(r.media)), (r) => words(r, o.scrub.far));
  sift("claims", (r) => asked(r) && !lost(r.subject) && !(r.object && lost(r.object)), (r) => ({
    ...words(r, o.scrub.far), subject: there(r.subject), ...(r.object && { object: there(r.object) }),
  }));
  sift("tasks", asked, (r) => words(r, o.scrub.far));
  sift("identifiers", (r) => !lost(r.subject), (r) => ({ ...words(r, o.scrub.far), subject: there(r.subject) }));
  sift("organizations", () => true, (r) => ({
    ...words(r, o.scrub.far),
    ...(r.connections && { connections: r.connections.filter((c: any) => !o.is(c.person)).map((c: any) => words(c, o.scrub.far)) }),
    ...(r.events && { events: r.events.filter((id: string) => !o.drop.events.has(id)).map((id: string) => o.moved.events.get(id) || id) }),
  }));
  // Links to records that went away.
  for (const r of out.readings || []) if (gone.readings.has(r.supersedes)) delete r.supersedes;
  // A claim cannot stand on readings that are gone.
  const based = (r: any) => !r.supporting.length || r.supporting.some((id: string) => !gone.readings?.has(id));
  for (const r of out.claims || []) if (!based(r)) gone.claims.add(r.id);
  if (out.claims) out.claims = out.claims.filter(based);
  for (const r of out.claims || []) {
    if (gone.claims.has(r.supersedes)) delete r.supersedes;
    for (const k of ["supporting", "opposing"]) r[k] = without("readings", r[k]);
  }
  for (const r of out.tasks || []) {
    if (r.dependsOn) r.dependsOn = without("tasks", r.dependsOn);
    if (r.searches) r.searches = without("searches", r.searches);
  }
  return out;
}
// The whole answer that the access rules start from.
export function maskTree(tree: Tree, gone: Gone, options: Options): Tree {
  if (!gone.size) return tree;
  const graph = mask(tree.graph, gone, options),
    files = new Set(graph.media.map((m) => m.id));
  return {
    ...tree,
    graph,
    attached: tree.attached.filter((id) => files.has(id)),
    ...(tree.english && {
      english: { ...translations(graph, tree.english), [privateName]: privateEnglish, נישואין: "Marriage", גירושין: "Divorce" },
    }),
  };
}
