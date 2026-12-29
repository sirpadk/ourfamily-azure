import type { Graph, Media, Entry } from "../src/graph";
import { dateYears } from "../src/dates";

// Collections may contain hundreds of unrelated items. Display only explicit event connections.
export const forEvent = (m: Media, e: Entry) => !!m.events?.includes(e.id);
export function formatOf(m: Media) {
  const ext = m.filename?.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "PDF";
  if (ext === "mp4") return "Video";
  if (["mp3", "webm", "m4a"].includes(ext || "")) return "Audio";
  if (m.kind === "portrait") return "Portrait";
  if (m.kind === "photo") return "Photo";
  if (m.kind === "document") return "Document";
  if (ext && ["jpg", "jpeg", "png", "webp"].includes(ext)) return "Image";
  return m.kind === "pdf" ? "PDF" : m.kind === "audio" ? "Audio" : "File";
}
export const isImage = (m: Media) =>
  ["Document", "Portrait", "Photo", "Image"].includes(formatOf(m));
export const normalize = (v: string) =>
  v.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
export function sourceLinks(g: Graph) {
  const links = new Map(
    g.sources.map((s) => [
      s.id,
      { people: new Set<string>(), events: new Set<string>() },
    ]),
  );
  const connect = (
    refs: string[] | undefined,
    ids: string[],
    event?: string,
  ) => {
    for (const id of refs || []) {
      const link = links.get(id);
      if (link) {
        ids.forEach((p) => link.people.add(p));
        if (event) link.events.add(event);
      }
    }
  };
  for (const p of g.people)
    connect(
      [
        ...(p.sources || []),
        ...(p.names || []).flatMap((n) => n.sources || []),
      ],
      [p.id],
    );
  for (const m of [...g.notes, ...g.media]) connect(m.sources, m.people);
  for (const r of g.relationships) connect(r.sources, [r.from, r.to]);
  for (const e of g.events) {
    connect(e.sources, e.people, e.id);
    for (const a of e.accounts || []) connect(a.sources, [a.person], e.id);
  }
  return links;
}
export function catalog(g: Graph, attached: string[]) {
  const available = new Set(attached),
    people = new Map(g.people.map((p) => [p.id, p])),
    sources = new Map(g.sources.map((s) => [s.id, s])),
    events = new Map(g.events.map((e) => [e.id, e])),
    places = new Map(g.places.map((p) => [p.id, p.name]));
  const links = sourceLinks(g);
  const linked = new Set(g.media.flatMap((m) => m.sources || []));
  function row(m?: Media, s?: Graph["sources"][number]) {
    const id = (m || s)!.id,
      title = m?.caption || s!.title;
    const refs = s
      ? [s]
      : (m?.sources || []).flatMap((ref) => sources.get(ref) || []);
    const related = (m?.events || [...(links.get(id)?.events || [])]).flatMap(
      (e) => events.get(e) || [],
    );
    const ids = [
      ...new Set([
        ...(m?.people || links.get(id)?.people || []),
        ...related.flatMap((e) => e.people),
      ]),
    ];
    const names = ids.flatMap((x) => people.get(x) || []);
    const years = related.flatMap((e: Entry) =>
      e.when
        ? dateYears(e.when)
        : e.year != null
          ? [e.year, e.endYear ?? e.year]
          : [],
    );
    const year = years.length ? Math.min(...years) : undefined;
    const type = m ? formatOf(m) : "Citation";
    const search = normalize(
      [
        id,
        title,
        m?.filename,
        m?.transcription,
        m?.translation,
        type,
        ...names.flatMap((p) => [
          p.name,
          ...(p.aliases || []),
          ...(p.names?.map((n) => n.value) || []),
        ]),
        ...refs.flatMap((r) => [
          r.title,
          r.repository,
          r.citation,
          r.kind,
          r.reference,
          r.collection,
          r.url,
        ]),
        ...related.flatMap((e) => [
          e.when?.original,
          e.text,
          ...(e.locations || []).map((l) => places.get(l.place)),
        ]),
        ...years,
      ].join(" "),
    );
    return {
      id,
      title,
      media: m,
      source: s,
      ids,
      type,
      search,
      year,
      available: !!m && available.has(id),
      byline: names.map((p) => p.name).join(", ") || refs[0]?.repository || "",
      linked: s ? linked.has(id) : false,
    };
  }
  return {
    files: g.media.map((m) => row(m)),
    citations: g.sources.map((s) => row(undefined, s)),
  };
}
export type CatalogRow = ReturnType<typeof catalog>["files"][number];
export function sortedRows(rows: CatalogRow[], sort: string, locale?: string) {
  const name = (a: CatalogRow, b: CatalogRow) =>
    a.title.localeCompare(b.title, locale, {
      numeric: true,
      sensitivity: "base",
    });
  return [...rows].sort((a, b) => {
    if (sort === "title") return name(a, b);
    if (sort === "type") return a.type.localeCompare(b.type) || name(a, b);
    if (a.year === undefined || b.year === undefined)
      return (
        Number(a.year === undefined) - Number(b.year === undefined) ||
        name(a, b)
      );
    return (a.year - b.year) * (sort === "old" ? 1 : -1) || name(a, b);
  });
}

// An untagged person can appear in a group photo. Only an attached
// portrait explicitly attributed to one person is safe to use as a face.
export function portraitIndex(g: Graph, attached: string[]) {
  const available = new Set(attached),
    images = new Map<string, string>();
  for (const m of g.media) {
    const id = m.people[0];
    if (
      m.kind === "portrait" &&
      m.people.length === 1 &&
      available.has(m.id) &&
      isImage(m) &&
      !images.has(id)
    )
      images.set(id, m.id);
  }
  return images;
}
