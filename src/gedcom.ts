// Deliberately conservative subset. Preserve the input as a private original and report every unmapped tag.
import { parseGedcom, type TreeNode } from "read-gedcom";
import { createHash } from "node:crypto";
import { empty, merge, check, type Entry } from "./graph.ts";
const months = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
function date(original: string): Entry["when"] {
  const m = /^(?:(ABT|BEF|AFT) )?(?:(?:(\d{1,2}) )?([A-Z]{3}) )?(\d{4})$/.exec(
    original,
  );
  if (!m || (m[3] && !months.includes(m[3]))) return { original };
  const date =
    m[4] +
    (m[3] ? "-" + String(months.indexOf(m[3]) + 1).padStart(2, "0") : "") +
    (m[2] ? "-" + m[2].padStart(2, "0") : "");
  const kind =
    m[1] === "ABT"
      ? "about"
      : m[1] === "BEF"
        ? "before"
        : m[1] === "AFT"
          ? "after"
          : "on";
  return { original, normalized: { kind, date } };
}
const kinds: Record<string, string> = {
  BIRT: "birth",
  DEAT: "death",
  BURI: "burial",
  OCCU: "occupation",
  RESI: "residence",
  EMIG: "emigration",
  IMMI: "immigration",
  MARR: "marriage",
  DIV: "divorce",
  CENS: "census",
  BAPM: "baptism",
  EVEN: "event",
};
export function importGedcom(bytes: Uint8Array) {
  const root = parseGedcom(Uint8Array.from(bytes).buffer);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const ns = "ged-" + digest.slice(0, 16) + "-";
  const seen = new Set<TreeNode>();
  const take = (n: TreeNode) => {
    seen.add(n);
    return n;
  };
  const select = (n: TreeNode, tag: string) =>
    n.children.filter((c) => c.tag === tag).map(take);
  function first(n: TreeNode, tag: string) {
    const c = n.children.find((c) => c.tag === tag);
    return c ? take(c).value : null;
  }
  const header = select(root, "HEAD")[0];
  check(
    header && select(root, "TRLR").length === 1,
    "Expected a complete GEDCOM file",
  );
  const version = first(select(header, "GEDC")[0] || header, "VERS");
  check(
    version && /^(5\.5(\.1)?|7\.0(\.\d+)?)$/.test(version),
    "Unsupported GEDCOM version",
  );
  const g = empty("Imported family");
  const source = ns + "file";
  g.sources.push({
    id: source,
    title: "GEDCOM " + version,
    reference: digest,
    kind: "compiled tree",
    published: false,
  });
  g.media.push({
    id: source,
    caption: "Original GEDCOM tree",
    people: [],
    published: false,
    sources: [source],
    filename: "original.ged",
    sha256: digest,
  });
  const study = (g.study = {
    identifiers: [] as {
      id: string;
      system: string;
      subject: string;
      value: string;
    }[],
  });
  const people = new Map<string, string>(),
    sources = new Map<string, string>(),
    places = new Map<string, string>();
  const ref = (n: TreeNode) => ns + "line" + (n.indexSource + 1);
  for (const n of select(root, "SOUR")) {
    check(n.pointer, "Source missing an identifier");
    sources.set(n.pointer, ref(n));
    g.sources.push({
      id: ref(n),
      title: first(n, "TITL") || n.pointer,
      published: false,
      reference: n.pointer,
    });
  }
  function refs(n: TreeNode) {
    const found = [source];
    for (const child of n.children) {
      if (child.tag !== "SOUR" || !child.value) continue;
      const id = sources.get(child.value);
      if (id) {
        take(child);
        found.push(id);
      }
    }
    return [...new Set(found)];
  }
  function events(n: TreeNode, members: string[]) {
    for (const child of n.children) {
      if (!child.tag || !Object.hasOwn(kinds, child.tag) || !members.length)
        continue;
      take(child);
      const d = first(child, "DATE"),
        place = first(child, "PLAC"),
        kind = kinds[child.tag];
      if (place && !places.has(place)) {
        const id = ref(child) + "place";
        places.set(place, id);
        g.places.push({ id, name: place });
      }
      g.events.push({
        id: ref(child),
        kind,
        people: members,
        sources: refs(child),
        status: "reported",
        when: d ? date(d) : undefined,
        locations: place
          ? [{ place: places.get(place)!, role: "site" }]
          : undefined,
        text: [kind, child.value, place].filter(Boolean).join(" · "),
      });
    }
  }
  for (const n of select(root, "INDI")) {
    check(n.pointer, "Missing INDI identifier");
    const id = ref(n);
    people.set(n.pointer, id);
    study.identifiers.push({
      id,
      system: "gedcom:" + digest,
      subject: "people:" + id,
      value: n.pointer,
    });
    const names = select(n, "NAME")
      .filter((c) => c.value)
      .map((c) => ({ value: c.value!, kind: "original", sources: refs(c) }));
    g.people.push({
      id,
      name: names[0]?.value.replaceAll("/", "").trim() || n.pointer,
      names,
      life: "unknown",
      status: "reported",
      sources: refs(n),
    });
    events(n, [id]);
  }
  const links = new Set<string>();
  function connect(
    kind: "parent" | "partner",
    from: string,
    to: string,
    n: TreeNode,
  ) {
    const key =
      kind +
      ":" +
      (kind === "parent" ? [from, to] : [from, to].sort()).join(":");
    check(
      !links.has(key),
      "Repeated family relationship. Review the separate unions before importing.",
    );
    links.add(key);
    g.relationships.push({
      id: ns + "r" + links.size,
      kind,
      from,
      to,
      status: "reported",
      sources: refs(n),
    });
  }
  function person(c: TreeNode) {
    const id = people.get(c.value || "");
    check(id, "Unresolved INDI at line " + (c.indexSource + 1));
    return id;
  }
  for (const n of select(root, "FAM")) {
    const pair = [...select(n, "HUSB"), ...select(n, "WIFE")].map(person);
    check(pair.length <= 2, "Ambiguous family record");
    if (pair.length === 2) connect("partner", pair[0], pair[1], n);
    if (pair.length)
      for (const child of select(n, "CHIL").map(person))
        for (const p of pair) connect("parent", p, child, n);
    events(n, pair);
  }
  const unmapped: { line: number; tag: string | null }[] = [];
  function walk(n: TreeNode) {
    if (!seen.has(n)) unmapped.push({ line: n.indexSource + 1, tag: n.tag });
    n.children.forEach(walk);
  }
  root.children.forEach(walk);
  return { graph: merge(empty(g.title), g), unmapped, version, source, digest };
}
