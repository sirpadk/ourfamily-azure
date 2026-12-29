// The name of a person in the list, on a tag and in the filter. It is built in one place, so it is
// the same everywhere, and from the tree itself on every request, so it is never out of date.
import { isPrivate, type Graph } from "../../src/graph.ts";
import { dateYears } from "../../src/dates.ts";

// Hebrew and English.
export type Label = [string, string];
export type Choice = { id: string; name: string; year?: number; label: Label };
type Person = Graph["people"][number];
const unsure = (r: { status?: string }) => r.status === "possible" || r.status === "disputed";

function bornIn(g: Graph, p: Person) {
  // A four-digit Hebrew year is not a year of birth in the sense of this list.
  const plain = (y?: number) => (y && y <= 2200 ? y : undefined);
  const written = plain(Number(p.born?.match(/(?<!\d)\d{4}(?!\d)/)?.[0]));
  if (written) return written;
  const birth = g.events.find(
    (e) => e.kind === "birth" && e.people[0] === p.id && !unsure(e),
  );
  return birth && plain(birth.when ? dateYears(birth.when)[0] : birth.year);
}
// The graph holds only what the asking person may see.
export function choices(g: Graph): Choice[] {
  const people = new Map(g.people.map((p) => [p.id, p]));
  const parents = new Map<string, string[]>(),
    partners = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, id: string, other: string) =>
    m.set(id, [...(m.get(id) || []), people.get(other)!.name]);
  for (const r of g.relationships) {
    if (unsure(r) || !people.has(r.from) || !people.has(r.to)) continue;
    if (r.kind === "parent") add(parents, r.to, r.from);
    if (r.kind === "partner") {
      add(partners, r.from, r.to);
      add(partners, r.to, r.from);
    }
  }
  const relatives = (id: string): Label[] => [
    ...(parents.get(id) || []).map((n): Label => ["הורה: " + n, "parent: " + n]),
    ...(partners.get(id) || []).map((n): Label => ["בן או בת זוג: " + n, "partner: " + n]),
  ];
  const rows = [...people.values()].filter((p) => !isPrivate(p.id)).map((p) => {
    const year = bornIn(g, p);
    const notes: Label[] = year ? [[year + "", year + ""]] : [];
    return { id: p.id, name: p.name, year, notes, more: relatives(p.id) };
  });
  const text = (r: (typeof rows)[number], i: 0 | 1) =>
    r.name + (r.notes.length ? " (" + r.notes.map((n) => n[i]).join(", ") + ")" : "");
  // Relatives are added one by one, only to people who still look the same.
  for (;;) {
    const same = new Map<string, typeof rows>();
    for (const r of rows) same.set(text(r, 0), [...(same.get(text(r, 0)) || []), r]);
    const stuck = [...same.values()].filter((s) => s.length > 1).flat();
    if (!stuck.length) break;
    for (const r of stuck) r.notes.push(r.more.shift() || [r.id, r.id]);
  }
  const order = new Intl.Collator(["he", "en"]);
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      ...(r.year && { year: r.year }),
      label: [text(r, 0), text(r, 1)] as Label,
    }))
    .sort(
      (a, b) =>
        order.compare(a.name, b.name) ||
        (a.year ?? 1e5) - (b.year ?? 1e5) ||
        order.compare(a.label[0], b.label[0]),
    );
}
