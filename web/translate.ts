// Local addition shows translations/en.json when the site is in English.
// Text without a translation stays in Hebrew, so an edited record never shows an outdated translation.
import type { Graph } from "../src/graph";
export function translate(graph: Graph, strings: Record<string, string>) {
  const has = (s: string) => Object.hasOwn(strings, s);
  const text = (s: string) =>
    has(s)
      ? strings[s]
      : s
          .split("\n")
          .map((l) => (has(l) ? strings[l] : l))
          .join("\n");
  const walk = (v: any): any =>
    typeof v === "string"
      ? text(v)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
          : v;
  // Keep the Hebrew name searchable and visible under "Other names".
  const named = (old: any) => {
    const r = walk(old);
    if (r.name === old.name) return r;
    const names = [...(r.names || []), { value: old.name, kind: "Hebrew" }];
    return { ...r, names: names.filter((n: any) => n.value !== r.name) };
  };
  const g = walk(graph);
  return {
    ...g,
    people: graph.people.map(named),
    places: graph.places.map(named),
    // A transcription stays in the original language, with the translation beside it.
    media: graph.media.map((m) => {
      const r = walk(m);
      if (!m.transcription || r.transcription === m.transcription) return r;
      return {
        ...r,
        transcription: m.transcription,
        translation: r.translation || r.transcription,
      };
    }),
  } as Graph;
}
