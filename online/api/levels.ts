// Who sees what. The owner sees everything. An approved member sees the whole tree with names and
// years only, and full details of close family, see closeTo.
// The answer is rebuilt from the fields listed here, so a new kind of record or field stays hidden
// until somebody adds it.
import { isMarriedName, isPrivate, type Graph } from "../../src/graph.ts";
import type { Veil } from "../hidden/api.ts";

type Row = Record<string, any>;
export type Tree = {
  graph: Graph;
  attached: string[];
  site: Row;
  mode: string;
  english?: Record<string, string>;
  // Who is hidden, for the server only. It is never part of an answer.
  veil?: Veil;
};
const shown: Record<string, string[]> = {
  people: ["id", "name", "names", "aliases", "born", "died", "life", "summary", "sources", "status"],
  relationships: ["id", "from", "to", "kind", "lineage", "note", "sources", "status"],
  places: ["id", "name", "names", "aliases", "country", "lat", "lng", "precision"],
  events: [
    "id", "people", "kind", "date", "year", "endYear", "when", "roles", "text", "locations",
    "sources", "status",
  ],
  sources: [
    "id", "title", "citation", "repository", "collection", "reference", "accessed", "kind", "url",
  ],
  media: [
    "id", "derivedFrom", "filename", "caption", "transcription", "translation", "people", "events",
    "kind", "sources", "status",
  ],
  notes: ["id", "kind", "people", "text", "by", "date", "sources", "status"],
  site: ["language", "start", "accent", "contributions"],
};
const pick = (kind: string, row: Row): Row =>
  Object.fromEntries(shown[kind].filter((k) => row[k] !== undefined).map((k) => [k, row[k]]));
const unsure = (r: Row) => r.status === "possible" || r.status === "disputed";

export const hasDied = (p: Graph["people"][number]) => p.life === "deceased" || !!p.died?.trim();

// Full level, and it always works both ways: two people whose nearest shared ancestor is at most two
// generations above each of them. That is parents, grandparents, children, grandchildren, siblings,
// nephews, uncles and cousins, but not an uncle's grandchildren. The spouse of either one counts too.
// An uncertain family tie gives nothing.
export function closeTo(g: Graph, self: string) {
  const full = new Set<string>();
  if (!g.people.some((p) => p.id === self)) return full;
  const parents = new Map<string, Set<string>>(),
    children = new Map<string, Set<string>>(),
    siblings = new Map<string, Set<string>>(),
    spouses = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, from: string, to: string) =>
    map.set(from, (map.get(from) || new Set()).add(to));
  for (const r of g.relationships) {
    if (unsure(r)) continue;
    if (r.kind === "parent" && r.lineage !== "step" && r.lineage !== "foster") {
      add(parents, r.to, r.from);
      add(children, r.from, r.to);
    } else if (r.kind === "partner" || r.kind === "sibling") {
      const map = r.kind === "partner" ? spouses : siblings;
      add(map, r.from, r.to);
      add(map, r.to, r.from);
    }
  }
  // Parents of the same child count as a couple, also when the archive has no marriage.
  for (const pair of parents.values())
    for (const a of pair) for (const b of pair) if (a !== b) add(spouses, a, b);
  const step = (map: Map<string, Set<string>>, ids: Iterable<string>) =>
    new Set([...ids].flatMap((id) => [...(map.get(id) || [])]));
  const related = (id: string) => {
    const found = new Set<string>();
    let above = new Set([id]);
    for (let up = 0; up <= 2; up++) {
      let below = above;
      for (let down = 0; down <= 2; down++) {
        for (const x of below) found.add(x);
        below = step(children, below);
      }
      // Siblings whose shared parents are not in the archive.
      if (up < 2) {
        const beside = step(siblings, above);
        for (const x of [...beside, ...step(children, beside)]) found.add(x);
      }
      above = step(parents, above);
    }
    return found;
  };
  const own = related(self);
  for (const id of [...own, ...step(spouses, own)]) full.add(id);
  for (const spouse of step(spouses, [self])) for (const id of related(spouse)) full.add(id);
  return full;
}
// "סביב 12.3.1930" becomes "c. 1930". Text without a year is left out, it could say anything.
export function yearOnly(text?: string) {
  const year = text?.match(/(?<!\d)\d{4}(?!\d)/)?.[0];
  if (!year) return;
  if (/^(before |לפני |עד )/i.test(text!)) return "before " + year;
  return (/בערך|בקירוב|משוער|סביב|about|circa|^c\.|\d\s?[-–]\s?\d{4}/i.test(text!) ? "c. " : "") + year;
}

export function memberView(tree: Tree, account: string) {
  // Somebody who is hidden still belongs to the family and sees the same as before.
  const self = tree.veil?.ids.get(account) || account;
  const g = tree.graph,
    listed = g.people.filter((p) => !p.private),
    known = new Set(listed.map((p) => p.id)),
    full = new Set([...closeTo(g, self)].filter((id) => known.has(id) && !isPrivate(id))),
    open = (id: string) => full.has(id);
  // An event belongs to everyone in it, but a birth or a death only to the one it is about.
  const event = (e: Row) => {
    if (e.private) return false;
    if (!["birth", "death", "burial"].includes(e.kind)) return e.people.some(open);
    const about = (e.roles || [])
      .filter((r: Row) => /^(child|newborn|deceased|principal|subject)$/i.test(r.role))
      .map((r: Row) => r.person);
    const ids: string[] = about.length ? about : e.people;
    return ids.length > 0 && ids.every(open);
  };
  const events = new Map<string, Row>(g.events.map((e) => [e.id, e]));
  // A photo is open to everyone in it. A document can hold details about each person that it names,
  // so all of them have to be open. Files that name nobody are for the owner.
  const media = (m: Row) => {
    if (m.private) return false;
    if ((m.kind === "photo" || m.kind === "portrait") && m.people.length) return m.people.some(open);
    const ids: string[] = [
      ...m.people,
      ...(m.events || []).flatMap((id: string) => events.get(id)?.people || [""]),
    ];
    return ids.length > 0 && ids.every(open);
  };
  const note = (n: Row) => !n.private && n.people.length > 0 && n.people.every(open);

  // Sources behind something visible, and sources that also stand behind something hidden.
  const used = new Set<string>(),
    secret = new Set<string>();
  const cite = (visible: boolean, ...rows: (Row | undefined)[]) => {
    for (const row of rows) for (const id of row?.sources || []) (visible ? used : secret).add(id);
  };
  const keep = (rows: Row[], test: (r: Row) => boolean) =>
    rows.filter((r) => {
      const visible = test(r);
      cite(visible, r, ...(r.names || []));
      // Accounts are other people's words. Only the owner reads them.
      cite(false, ...(r.accounts || []));
      return visible;
    });
  keep(g.people, (p) => open(p.id));
  const ties = g.relationships.filter((r) => !r.private && known.has(r.from) && known.has(r.to)),
    openTies = new Set(keep(g.relationships, (r) => ties.includes(r as any) && (open(r.from) || open(r.to)))),
    eventRows = keep(g.events, event),
    mediaRows = keep(g.media, media),
    noteRows = keep(g.notes, note);
  const placeIds = new Set(eventRows.flatMap((e) => (e.locations || []).map((l: Row) => l.place)));
  const placeRows = keep(g.places, (p) => !p.private && placeIds.has(p.id));
  const sources = g.sources
    .filter((s) => !s.private && used.has(s.id))
    .map((s) =>
      // Free text about a shared source may describe somebody whose details are hidden.
      secret.has(s.id)
        ? { id: s.id, title: s.title, kind: s.kind, repository: s.repository, collection: s.collection }
        : pick("sources", s),
    );
  const sourceIds = new Set(sources.map((s) => s.id)),
    eventIds = new Set(eventRows.map((e) => e.id)),
    mediaIds = new Set(mediaRows.map((m) => m.id)),
    visiblePlaces = new Set(placeRows.map((p) => p.id));
  const refs = (row: Row): Row => ({
    ...row,
    ...(row.sources && { sources: row.sources.filter((id: string) => sourceIds.has(id)) }),
    ...(row.names && { names: row.names.map(refs) }),
    ...(row.people && { people: row.people.filter((id: string) => known.has(id)) }),
    ...(row.events && { events: row.events.filter((id: string) => eventIds.has(id)) }),
    ...(row.roles && { roles: row.roles.filter((r: Row) => known.has(r.person)) }),
    ...(row.locations && {
      locations: row.locations.filter((l: Row) => visiblePlaces.has(l.place)),
    }),
  });
  const graph = {
    version: g.version,
    title: g.title,
    // The tree opens on the member.
    root: known.has(self) ? self : g.root && known.has(g.root) ? g.root : listed[0]?.id,
    people: listed.map((p) => {
      if (open(p.id)) return refs(pick("people", p));
      const born = yearOnly(p.born),
        died = yearOnly(p.died),
        // The tree shows it beside the family name from birth.
        married = p.names?.find(isMarriedName);
      return {
        id: p.id,
        name: p.name,
        ...(married && { names: [{ value: married.value, kind: married.kind }] }),
        ...(born && { born }),
        ...(died && { died }),
        ...(p.life && { life: p.life }),
        ...(unsure(p) && { status: p.status }),
      };
    }),
    relationships: ties.map((r) =>
      openTies.has(r)
        ? refs(pick("relationships", r))
        : // Doubt stays, or the tree would show a guess as a fact.
          { id: r.id, from: r.from, to: r.to, kind: r.kind, ...(unsure(r) && { status: r.status }) },
    ),
    places: placeRows.map((p) => refs(pick("places", p))),
    events: eventRows.map((e) => refs(pick("events", e))),
    media: mediaRows.map((m) => {
      const row = refs(pick("media", m));
      if (row.derivedFrom && !mediaIds.has(row.derivedFrom.media)) delete row.derivedFrom;
      return row;
    }),
    sources,
    notes: noteRows.map((n) => refs(pick("notes", n))),
  } as unknown as Graph;
  return {
    graph,
    attached: tree.attached.filter((id) => mediaIds.has(id)),
    site: pick("site", tree.site),
    mode: tree.mode,
    ai: false,
    web: false,
    english: translations(graph, tree.english),
    // The viewer opens no card for these people.
    limited: listed.filter((p) => !open(p.id)).map((p) => p.id),
  };
}
// A translation is sent only when its original text is in the same answer.
export function translations(graph: unknown, all?: Record<string, string>) {
  if (!all) return;
  const seen = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") for (const s of [v, ...v.split("\n")]) seen.add(s);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(graph);
  return Object.fromEntries(Object.entries(all).filter(([k]) => seen.has(k)));
}
