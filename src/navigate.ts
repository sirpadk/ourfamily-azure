import { z } from "zod";
import { check, groups, type Graph } from "./graph.ts";
import { key, studyGroups, subject } from "./study.ts";
import { dateYears } from "./dates.ts";
export const collections = [...groups, ...studyGroups];
export const address = z.string().refine((x) => {
  const [k, id, ...extra] = x.split(":");
  return (
    !extra.length && collections.includes(k as any) && key.safeParse(id).success
  );
}, "Use collection:id");
export const query = z.strictObject({
  ref: address.optional(),
  from: address.optional(),
  collection: z.enum(collections).optional(),
  search: z.string().trim().min(1).max(300).optional(),
  year: z.int().optional(),
  offset: z.int().nonnegative().default(0),
  limit: z.int().min(1).max(100).default(20),
});
export const resumeQuery = z.strictObject({
  subject: subject.optional(),
  question: key.optional(),
  offset: z.int().nonnegative().default(0),
  limit: z.int().min(1).max(50).default(10),
});
type Row = { id: string };
const normalize = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
function page<T>(rows: T[], offset: number, limit: number) {
  const result = rows.slice(offset, offset + limit);
  while (result.length > 1 && JSON.stringify(result).length > 30000)
    result.pop();
  return {
    total: rows.length,
    result,
    nextOffset:
      offset + result.length < rows.length ? offset + result.length : null,
  };
}
// Reverse links and search material are disposable. Never serialize an owner's index in a release.
export class Directory {
  readonly records = new Map<string, Row>();
  readonly links = new Map<string, Set<string>>();
  readonly text = new Map<string, string>();
  readonly superseded = new Set<string>();
  readonly studies = new Map<string, Set<string>>();
  constructor(readonly g: Graph) {
    for (const k of collections) {
      const rows =
        k in g && Object.hasOwn(g, k)
          ? g[k as keyof typeof g]
          : g.study?.[k as keyof typeof g.study];
      if (!Array.isArray(rows)) continue;
      for (const i of rows) {
        const id = k + ":" + i.id;
        this.records.set(id, i);
        const link = (a: string, b: string) => {
          let s = this.links.get(a);
          if (!s) this.links.set(a, (s = new Set()));
          s.add(b);
        };
        const ref = (r: string) => {
          link(id, r);
          link(r, id);
        };
        const add = (k: string, v?: string) => {
          if (v) ref(k + ":" + v);
        };
        if ("derivedFrom" in i) add("media", i.derivedFrom?.media);
        if ("sources" in i) i.sources?.forEach((v) => add("sources", v));
        if ("people" in i) i.people.forEach((v) => add("people", v));
        if ("names" in i)
          i.names?.forEach((n) => n.sources?.forEach((v) => add("sources", v)));
        if ("places" in i) i.places?.forEach((v) => add("places", v));
        if ("connections" in i)
          i.connections?.forEach((c) => {
            add("people", c.person);
            c.sources?.forEach((v) => add("sources", v));
          });
        if ("events" in i) i.events?.forEach((v) => add("events", v));
        if ("from" in i) {
          add("people", i.from);
          add("people", i.to);
        }
        if ("locations" in i)
          i.locations?.forEach((v) => add("places", v.place));
        if ("accounts" in i)
          i.accounts?.forEach((a) => {
            add("people", a.person);
            a.sources?.forEach((v) => add("sources", v));
          });
        if ("subject" in i) ref(i.subject);
        if ("subjects" in i) i.subjects.forEach(ref);
        if ("question" in i && !("subjects" in i) && !("name" in i))
          add("questions", i.question);
        if ("supporting" in i) {
          if (i.object) ref(i.object);
          [...i.supporting, ...i.opposing].forEach((v) => add("readings", v));
        }
        if ("dependsOn" in i) i.dependsOn?.forEach((v) => add("tasks", v));
        if ("searches" in i) i.searches?.forEach((v) => add("searches", v));
        if ("source" in i) {
          add("sources", i.source);
          add("media", i.media);
          add("searches", i.search);
        }
        if ("supersedes" in i && i.supersedes) {
          add(k, i.supersedes);
          this.superseded.add(k + ":" + i.supersedes);
        }
      }
    }
    for (const q of g.study?.questions || []) {
      const entries = new Set<string>([
        "questions:" + q.id,
        ...(this.links.get("questions:" + q.id) || []),
      ]);
      for (const id of [...entries])
        if (id.startsWith("claims:") || id.startsWith("searches:"))
          for (const near of this.links.get(id) || [])
            if (near.startsWith("readings:")) entries.add(near);
      this.studies.set(q.id, entries);
    }
  }
  find(input: z.input<typeof query>) {
    const a = query.parse(input);
    if (a.from) check(this.records.has(a.from), "Unknown reference " + a.from);
    check(!a.ref || !a.from, "Choose ref or from");
    if (a.ref) check(this.records.has(a.ref), "Unknown reference " + a.ref);
    const keys = a.ref
      ? [a.ref]
      : a.from
        ? this.links.get(a.from) || []
        : this.records.keys();
    const term = a.search && normalize(a.search);
    const result = [];
    for (const ref of keys) {
      if (a.collection && !ref.startsWith(a.collection + ":")) continue;
      const row = this.records.get(ref)!;
      if (term) {
        if (!this.text.has(ref))
          this.text.set(ref, normalize(JSON.stringify(row)));
        if (!this.text.get(ref)!.includes(term)) continue;
      }
      if (a.year != null) {
        if (!ref.startsWith("events:")) continue;
        const e = row as Graph["events"][number],
          n = e.when?.normalized;
        const ys = e.when ? dateYears(e.when) : [e.year, e.endYear ?? e.year];
        if (n && ["before", "after", "until", "since"].includes(n.kind))
          continue;
        if (
          n && "dates" in n
            ? !ys.includes(a.year)
            : !(
                ys[0] != null &&
                a.year >= ys[0] &&
                a.year <= ys[ys.length - 1]!
              )
        )
          continue;
      }
      result.push({
        ref,
        record: row,
        ...(this.superseded.has(ref) ? { superseded: true } : {}),
      });
    }
    return page(result, a.offset, a.limit);
  }
  resume(input: z.input<typeof resumeQuery> = {}) {
    const a = resumeQuery.parse(input);
    if (a.subject) check(this.records.has(a.subject), "Unknown subject");
    if (a.question) check(this.studies.has(a.question), "Unknown question");
    const rank = { high: 0, normal: 1, low: 2 };
    const qs = (this.g.study?.questions || [])
      .filter(
        (q) =>
          (!a.subject || q.subjects.includes(a.subject)) &&
          (a.question
            ? q.id === a.question
            : !["abandoned", "resolved"].includes(q.state)),
      )
      .sort(
        (x, y) =>
          rank[x.priority || "normal"] - rank[y.priority || "normal"] ||
          x.id.localeCompare(y.id),
      );
    const slice = page(qs, a.offset, a.limit);
    const details = slice.result.map((q) => {
      const entries = [...this.studies.get(q.id)!].filter(
        (id) => !this.superseded.has(id),
      );
      const of = <T extends "claims" | "tasks" | "searches" | "readings">(
        k: T,
      ) =>
        entries
          .filter((id) => id.startsWith(k + ":"))
          .map(
            (id) =>
              this.records.get(id) as NonNullable<
                NonNullable<Graph["study"]>[T]
              >[number],
          );
      const searches = of("searches").sort(
        (a, b) => Date.parse(b.at) - Date.parse(a.at),
      );
      const tasks = of("tasks").filter(
        (t) => !["abandoned", "resolved"].includes(t.state),
      );
      const claims = of("claims");
      return {
        ref: "questions:" + q.id,
        question: q.question,
        state: q.state,
        next: q.next,
        resolution: q.resolution,
        subjects: q.subjects,
        counts: {
          searches: searches.length,
          claims: claims.length,
          readings: of("readings").length,
          unfinishedTasks: tasks.length,
        },
        readings: of("readings")
          .slice(-4)
          .map(({ id, source, locator, observation }) => ({
            ref: "readings:" + id,
            source,
            locator: locator.slice(0, 180),
            observation: observation.slice(0, 300),
          })),
        recent: searches
          .slice(0, 4)
          .map(({ id, query, scope, outcome, resume }) => ({
            id,
            query,
            scope: scope.slice(0, 300),
            outcome,
            resume: resume?.slice(0, 400),
          })),
        tasks: tasks.slice(0, 5).map(({ id, state, action, dependsOn }) => ({
          id,
          state,
          action: action.slice(0, 400),
          blockedBy: dependsOn?.filter(
            (v) =>
              (this.records.get("tasks:" + v) as { state?: string }).state !==
              "resolved",
          ),
        })),
        claims: claims
          .slice(-5)
          .map(({ id, subject, predicate, state, value }) => ({
            id,
            subject,
            predicate,
            state,
            value: value.slice(0, 350),
          })),
      };
    });
    while (details.length > 1 && JSON.stringify(details).length > 30000)
      details.pop();
    return {
      total: qs.length,
      result: details,
      nextOffset:
        a.offset + details.length < qs.length
          ? a.offset + details.length
          : null,
    };
  }
}
