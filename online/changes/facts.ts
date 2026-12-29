// One detail of one person: where it is written in the archive, whether a document stands behind it,
// and how an accepted change is put in. The site and the copy into the archive both use this file.
import { createHash } from "node:crypto";
import type { Graph } from "../../src/graph.ts";

export const fields = ["name", "aliases", "born", "birthplace", "died", "deathplace", "job", "summary"] as const;
export type Field = (typeof fields)[number];
export const relations = ["child", "partner", "parent"] as const;
export type Relation = (typeof relations)[number];
type Entry = Graph["events"][number];
export type Fact = { id: string; person: string; field: Field; value: string; before: string; by: string; how: string; at: number };
export type Newcomer = {
  id: string; person: string; relation: Relation; other: string; value: string; born: string; by: string; how: string; at: number;
};
export type Memory = { id: string; person: string; value: string; by: string; at: number };

export const unsure = (r: { status?: string }) => r.status === "possible" || r.status === "disputed";
const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const plain = (s: string) => s.normalize("NFKC").trim().toLowerCase();
export const yearIn = (s: string) => {
  const y = Number(s.match(/(?<!\d)\d{4}(?!\d)/)?.[0]);
  return y && y <= 2200 ? y : undefined;
};
const person = (g: Graph, id: string) => g.people.find((p) => p.id === id);
// A birth can also name the parents. The one it is about has the role, or comes first.
export const isAbout = (e: Entry, id: string) => {
  const roles = (e.roles || []).filter((r) => /^(child|newborn|deceased|principal|subject)$/i.test(r.role));
  return roles.length ? roles.some((r) => r.person === id) : e.people[0] === id;
};
const event = (g: Graph, id: string, kind: string) =>
  g.events.find((e) => e.kind === kind && isAbout(e, id) && !unsure(e));
const kindOf: Partial<Record<Field, string>> = {
  born: "birth", birthplace: "birth", died: "death", deathplace: "death", job: "occupation",
};
const siteOf = (g: Graph, e?: Entry) => {
  const at = e?.locations?.find((l) => l.role === "site")?.place;
  return g.places.find((p) => p.id === at)?.name || "";
};
export function read(g: Graph, id: string, field: Field): string {
  const p = person(g, id);
  if (!p) return "";
  if (field === "aliases") return (p.aliases || []).join(", ");
  if (field === "born") return p.born || event(g, id, "birth")?.date || "";
  if (field === "died") return p.died || event(g, id, "death")?.date || "";
  if (field === "birthplace" || field === "deathplace") return siteOf(g, event(g, id, kindOf[field]!));
  if (field === "job") return event(g, id, "occupation")?.text || "";
  return p[field] || "";
}
// Whether a document or another written source stands behind this detail. What the family told does not count.
export function documented(g: Graph, id: string, field: Field) {
  const p = person(g, id);
  if (!p) return true;
  if (!read(g, id, field)) return false;
  const oral = new Set(g.sources.filter((s) => /עדות|oral|interview/i.test(s.kind || "")).map((s) => s.id));
  const written = (ids?: string[]) => !!ids?.some((s) => !oral.has(s));
  const kinds = kindOf[field] === "death" ? ["death", "burial"] : [kindOf[field]];
  const events = g.events.filter((e) => kinds.includes(e.kind) && isAbout(e, id));
  if (events.length)
    return events.some(
      (e) => e.status === "documented" || written(e.sources) || g.media.some((m) => m.events?.includes(e.id)),
    );
  if (field === "aliases") return p.status === "documented" || !!p.names?.some((n) => written(n.sources));
  return p.status === "documented";
}

export const sourceId = (change: string) => "from-" + change;
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
// What the software itself writes into the archive follows the language of the archive's title, as in the viewer.
export const inHebrew = (g: { title: string }) => /[\u0590-\u05ff]/.test(g.title);
const titles = {
  he: {
    name: "שם", aliases: "שמות נוספים", born: "תאריך לידה", birthplace: "מקום לידה", died: "תאריך פטירה",
    deathplace: "מקום פטירה", job: "מקצוע", summary: "סיפור חיים",
  } satisfies Record<Field, string>,
  en: {
    name: "Name", aliases: "Other names", born: "Date of birth", birthplace: "Place of birth", died: "Date of death",
    deathplace: "Place of death", job: "Occupation", summary: "Life story",
  } satisfies Record<Field, string>,
};
const phrases = {
  he: {
    told: "נמסר מהמשפחה: ", oral: "עדות בעל פה", site: "נמסר באתר המשפחה, ", updated: "עודכן",
    before: "לפני כן היה כתוב: ", how: "איך ידוע: ", person: "אדם חדש: ",
  },
  en: {
    told: "Told by family: ", oral: "Oral testimony", site: "Told on the family site, ", updated: "updated",
    before: "Before that it said: ", how: "How it is known: ", person: "New person: ",
  },
};
const tongue = (g: Graph) => (inHebrew(g) ? "he" : "en");
function cite(g: Graph, id: string, by: string, at: number, lines: string[]) {
  const say = phrases[tongue(g)];
  const source = {
    id: sourceId(id),
    title: (say.told + by).slice(0, 450),
    kind: say.oral,
    citation: [...lines, say.site + day(at)].filter(Boolean).join("\n").slice(0, 20000),
  };
  g.sources = [...g.sources.filter((s) => s.id !== source.id), source];
  return source.id;
}
// Sentences like "born in Haifa" follow the change when they hold the old value word for word.
const follow = (text: string, old: string, value: string) => {
  if (!old || !value) return text;
  if (text.includes(old)) return text.replaceAll(old, value);
  const [a, b] = [yearIn(old), yearIn(value)];
  return a && b ? text.replace(new RegExp("(?<!\\d)" + a + "(?!\\d)", "g"), "" + b) : text;
};
function put<T extends { id: string }>(rows: T[], row: T) {
  return rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row];
}
// Writes one detail into the graph. `older` are earlier changes of the same detail, whose source goes.
export function write(g: Graph, f: Fact, older: string[] = [], restored = false) {
  const p = structuredClone(person(g, f.person));
  if (!p) return;
  const stale = new Set(older.map(sourceId)),
    label = titles[tongue(g)][f.field],
    say = phrases[tongue(g)];
  const sources = (old?: string[]) => {
    const kept = (old || []).filter((s) => !stale.has(s));
    if (!restored)
      kept.push(
        cite(g, f.id, f.by, f.at, [
          label + ": " + (["summary"].includes(f.field) ? say.updated : f.value),
          f.before && say.before + f.before,
          f.how && say.how + f.how,
        ]),
      );
    return [...new Set(kept)];
  };
  const { field, value } = f,
    kind = kindOf[field];
  let e = kind ? structuredClone(event(g, f.person, kind)) : undefined;
  const old = read(g, f.person, field);
  if (kind) {
    const isPlace = field === "birthplace" || field === "deathplace";
    if (!isPlace && field !== "job") {
      const key = field as "born" | "died";
      if (value) p[key] = value;
      else {
        delete p[key];
        if (key === "died" && p.life === "deceased") delete p.life;
      }
    }
    if (!e && value && (isPlace || field === "job")) {
      const date = field === "birthplace" ? p.born : field === "deathplace" ? p.died : undefined;
      e = {
        id: "site-" + kind + "-" + short(f.person), people: [f.person], kind, text: label + ": " + value,
        ...(date && { date }), ...(date && yearIn(date) && { year: yearIn(date) }),
      };
    }
    if (e) {
      if (isPlace) {
        e.locations = (e.locations || []).filter((l) => l.role !== "site");
        if (value) {
          let place = g.places.find((x) =>
            [x.name, ...(x.aliases || []), ...(x.names || []).map((n) => n.value)].some((n) => plain(n) === plain(value)),
          );
          if (!place) g.places = [...g.places, (place = { id: "site-place-" + short(plain(value)), name: value })];
          e.locations.unshift({ place: place.id, role: "site" });
        }
        if (!e.locations.length) delete e.locations;
        e.text = follow(e.text, old, value);
      } else if (field === "job") e.text = value;
      else {
        delete e.when;
        delete e.year;
        delete e.endYear;
        delete e.date;
        if (value) e.date = value;
        if (yearIn(value)) e.year = yearIn(value);
        e.text = follow(e.text, old, value);
      }
      if (!restored) e.status = "reported";
      e.sources = sources(e.sources);
      if (field === "job" && !value) g.events = g.events.filter((x) => x.id !== e!.id);
      else g.events = put(g.events, e);
    } else p.sources = sources(p.sources);
  } else {
    if (field === "aliases") {
      p.aliases = value.split(",").map((s) => s.trim()).filter(Boolean);
      if (!p.aliases.length) delete p.aliases;
    } else if (value) p[field as "name" | "summary"] = value;
    else if (field === "summary") delete p.summary;
    p.sources = sources(p.sources);
  }
  g.people = put(g.people, p);
}
export const newPersonId = (change: string) => "person-" + change.replace(/^chg-/, "");
export function addPerson(g: Graph, n: Newcomer) {
  const id = newPersonId(n.id);
  if (person(g, id) || !person(g, n.person)) return;
  const say = phrases[tongue(g)],
    source = cite(g, n.id, n.by, n.at, [say.person + n.value, n.how && say.how + n.how]);
  g.people = [
    ...g.people,
    { id, name: n.value, ...(n.born && { born: n.born }), status: "reported", sources: [source] },
  ];
  const tie = (from: string, to: string, kind: "parent" | "partner", i: number) => ({
    id: "site-tie-" + i + "-" + n.id, from, to, kind, status: "reported" as const, sources: [source],
  });
  const ties =
    n.relation === "child"
      ? [n.person, ...(n.other && n.other !== n.person && person(g, n.other) ? [n.other] : [])].map((p, i) => tie(p, id, "parent", i))
      : [n.relation === "parent" ? tie(id, n.person, "parent", 0) : tie(n.person, id, "partner", 0)];
  g.relationships = [...g.relationships, ...ties];
}
export function addMemory(g: Graph, m: Memory) {
  if (!person(g, m.person)) return;
  g.notes = put(g.notes, {
    id: m.id, kind: "memory", people: [m.person], text: m.value, by: m.by, date: day(m.at), status: "reported",
  });
}
// Takes one detail out, for everybody but the owner. `told` are all changes of this detail: the source of
// each one repeats the value and the one before it, also after it was copied into the archive.
export function conceal(g: Graph, id: string, field: Field, told: string[] = []) {
  const gone = new Set(told.map(sourceId));
  g.sources = g.sources.filter((s) => !gone.has(s.id));
  const kind = kindOf[field];
  if (kind) {
    // A sentence about the birth could still tell the hidden place or date.
    const kinds = kind === "death" ? ["death", "burial"] : [kind];
    g.events = g.events.filter((e) => !(kinds.includes(e.kind) && isAbout(e, id)));
  }
  g.people = g.people.map((p) => {
    if (p.id !== id) return p;
    const next = { ...p };
    if (field === "born") delete next.born;
    if (field === "died") delete next.died;
    if (field === "summary") delete next.summary;
    if (field === "aliases") {
      delete next.aliases;
      delete next.names;
    }
    return next;
  });
}
