import { z } from "zod";

// Collection-qualified addresses prevent e.g. a source and a person with the same ID colliding.
export const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/);
const label = z.string().trim().min(1).max(450),
  text = z.string().trim().min(1).max(20000);
export const subject = z
  .string()
  .regex(
    /^(people|relationships|events|places|media|sources|notes|organizations):[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/,
  );
const subjects = z.array(subject).min(1).max(500);
const ids = z.array(key).max(1000);
const authored = { id: key, by: label, at: z.iso.datetime({ offset: true }) };
const range = z.strictObject({
  first: z.int().positive(),
  last: z.int().positive(),
});
const url = z.url({ protocol: /^https?$/ }).max(2048);
const state = z.enum([
  "open",
  "in_progress",
  "waiting",
  "resolved",
  "abandoned",
]);
export const studySchemas = {
  organizations: z.strictObject({
    published: z.boolean().optional(),
    id: key,
    name: label,
    kind: label,
    aliases: z.array(label).optional(),
    sources: ids.optional(),
    events: ids.optional(),
    places: ids.optional(),
    connections: z
      .array(
        z.strictObject({
          person: key,
          role: label,
          status: label.optional(),
          sources: ids.optional(),
        }),
      )
      .optional(),
    note: text.optional(),
  }),
  questions: z.strictObject({
    ...authored,
    subjects,
    question: text,
    state,
    next: text.optional(),
    resolution: text.optional(),
    priority: z.enum(["high", "normal", "low"]).optional(),
  }),
  searches: z.strictObject({
    ...authored,
    question: key,
    repository: label,
    scope: text,
    query: text,
    url: url.optional(),
    variants: z.array(label).optional(),
    filters: z.record(z.string().max(100), label).optional(),
    method: z.enum(["index", "browse", "ocr", "request", "interview", "other"]),
    outcome: z.enum([
      "found",
      "miss",
      "negative",
      "blocked",
      "quota",
      "partial",
      "pending",
    ]),
    coverage: text.optional(),
    control: text.optional(),
    pages: z.array(range).optional(),
    result: text,
    sources: ids.optional(),
    resume: text.optional(),
    costUSD: z.number().nonnegative().optional(),
  }),
  readings: z.strictObject({
    ...authored,
    source: key,
    search: key.optional(),
    media: key.optional(),
    locator: text,
    scan: z.int().positive().optional(),
    printedPage: label.optional(),
    entry: label.optional(),
    region: z
      .tuple([
        z.number().nonnegative(),
        z.number().nonnegative(),
        z.number().positive(),
        z.number().positive(),
      ])
      .optional(),
    language: label.optional(),
    transcript: text.optional(),
    translation: text.optional(),
    observation: text,
    method: z.enum(["index", "machine", "visual", "testimony", "other"]),
    supersedes: key.optional(),
  }),
  claims: z.strictObject({
    ...authored,
    question: key,
    subject,
    predicate: label,
    value: text,
    object: subject.optional(),
    state: z.enum([
      "hypothesis",
      "reported",
      "supported",
      "disputed",
      "rejected",
    ]),
    rationale: text,
    supporting: ids,
    opposing: ids,
    supersedes: key.optional(),
    next: text.optional(),
  }),
  tasks: z.strictObject({
    ...authored,
    question: key,
    action: text,
    state,
    repository: label.optional(),
    instructions: text.optional(),
    links: z.array(url).optional(),
    dependsOn: ids.optional(),
    assignee: label.optional(),
    due: z.iso.date().optional(),
    result: text.optional(),
    searches: ids.optional(),
  }),
  identifiers: z.strictObject({
    id: key,
    subject,
    system: label,
    value: label,
    url: url.optional(),
  }),
};
export type StudyGroup = keyof typeof studySchemas;
export const studyGroups = Object.keys(studySchemas) as StudyGroup[];
export const studyBatch = z.strictObject(
  Object.fromEntries(
    studyGroups.map((k) => [k, z.array(studySchemas[k]).max(10000).optional()]),
  ) as {
    [K in StudyGroup]: z.ZodOptional<z.ZodArray<(typeof studySchemas)[K]>>;
  },
);
export type Study = z.infer<typeof studyBatch>;
export function mergeStudy(
  old: Study,
  patch: Study,
  targets: Set<string>,
  check: (ok: unknown, reason: string) => void,
) {
  const out: Study = {};
  for (const k of studyGroups) {
    if (!old[k] && !patch[k]) continue;
    const rows = new Map<string, { id: string }>(
      (old[k] || []).map((r) => [r.id, r]),
    );
    const seen = new Set<string>();
    for (const row of patch[k] || []) {
      const prior = rows.get(row.id);
      check(!seen.has(row.id), "Duplicate " + k + " ID " + row.id);
      seen.add(row.id);
      if (prior && k !== "tasks" && k !== "questions" && k !== "organizations")
        check(
          JSON.stringify(prior) === JSON.stringify(row),
          "Immutable " + k + " record " + row.id + ". Append a new record.",
        );
      rows.set(row.id, row);
    }
    check(rows.size <= 10000, "Too many " + k);
    Object.assign(out, { [k]: Array.from(rows.values()) });
  }
  for (const o of out.organizations || []) {
    targets.add("organizations:" + o.id);
    o.events?.forEach((x) =>
      check(targets.has("events:" + x), "Unknown organization event " + x),
    );
    o.sources?.forEach((x) =>
      check(targets.has("sources:" + x), "Unknown organization source " + x),
    );
    o.places?.forEach((x) =>
      check(targets.has("places:" + x), "Unknown organization place " + x),
    );
    for (const c of o.connections || []) {
      check(
        targets.has("people:" + c.person),
        "Unknown organization member " + c.person,
      );
      c.sources?.forEach((x) =>
        check(targets.has("sources:" + x), "Unknown membership source " + x),
      );
    }
  }
  const has = (k: StudyGroup) => new Set((out[k] || []).map((r) => r.id));
  const questions = has("questions"),
    searches = has("searches"),
    readings = has("readings"),
    claims = has("claims"),
    tasks = has("tasks");
  const ref = (s: string) =>
    check(targets.has(s), "Missing research subject " + s);
  const question = (id: string) =>
    check(questions.has(id), "Missing question " + id);
  for (const q of out.questions || []) {
    q.subjects.forEach(ref);
    if (q.state === "resolved" || q.state === "abandoned")
      check(q.resolution, "Explain the decision for " + q.id);
    else check(q.next, "Missing next step for " + q.id);
  }
  for (const s of out.searches || []) {
    question(s.question);
    s.sources?.forEach((x) => ref("sources:" + x));
    if (s.outcome === "negative")
      check(
        s.coverage && s.control,
        "Negative search needs coverage and a successful control",
      );
    if (s.outcome === "found")
      check(s.sources?.length, "Found search needs a source");
    if (["blocked", "quota", "partial", "pending"].includes(s.outcome))
      check(s.resume, "Record how to resume " + s.id);
    for (const r of s.pages || [])
      check(r.first <= r.last, "Reversed page range");
  }
  const unique = new Set<string>();
  for (const x of out.identifiers || []) {
    ref(x.subject);
    const pair = JSON.stringify([x.system, x.value]);
    check(!unique.has(pair), "Repeated external identifier " + pair);
    unique.add(pair);
  }
  const origins = new Map((out.searches || []).map((s) => [s.id, s]));
  for (const r of out.readings || []) {
    ref("sources:" + r.source);
    if (r.media) ref("media:" + r.media);
    if (r.region) check(r.media, "A crop needs its media ID");
    if (r.search) {
      const s = origins.get(r.search);
      check(
        s?.sources?.includes(r.source),
        "Source not recorded by search " + r.search,
      );
    }
  }
  for (const c of out.claims || []) {
    question(c.question);
    ref(c.subject);
    if (c.object) ref(c.object);
    const all = [...c.supporting, ...c.opposing];
    check(
      new Set(all).size === all.length,
      "Evidence reused on the same claim " + c.id,
    );
    for (const r of all) check(readings.has(r), "Missing reading " + r);
    if (c.state === "supported" || c.state === "reported")
      check(c.supporting.length, "Missing support for " + c.id);
    if (c.state === "disputed")
      check(
        c.opposing.length && c.supporting.length,
        "Dispute needs evidence on both sides",
      );
    if (c.state === "hypothesis") check(c.next, "Hypothesis needs a next step");
    if (c.state === "rejected")
      check(c.opposing.length, "Rejection needs contrary evidence");
    if (c.opposing.length && c.state !== "rejected")
      check(c.state === "disputed", "Unresolved contrary evidence");
  }
  const edges = new Map<string, string[]>();
  for (const t of out.tasks || []) {
    question(t.question);
    for (const s of t.searches || [])
      check(searches.has(s), "Missing search " + s);
    for (const d of t.dependsOn || []) check(tasks.has(d), "Missing task " + d);
    if (["resolved", "abandoned"].includes(t.state))
      check(t.result, "Give a task result");
    edges.set(
      "tasks:" + t.id,
      (t.dependsOn || []).map((d) => "tasks:" + d),
    );
  }
  for (const [k, known] of [
    ["claims", claims],
    ["readings", readings],
  ] as const) {
    const replaced = new Set<string>();
    const prior = new Map((out[k] || []).map((r) => [r.id, r]));
    for (const r of out[k] || [])
      if (r.supersedes) {
        const id = r.supersedes;
        check(known.has(id) && !replaced.has(id), "Invalid supersession " + id);
        const p = prior.get(id);
        check(
          p &&
            ("question" in r
              ? "question" in p &&
                p.question === r.question &&
                p.subject === r.subject &&
                p.predicate === r.predicate
              : "source" in p && p.source === r.source),
          "Unrelated supersession " + id,
        );
        replaced.add(id);
        edges.set(k + ":" + r.id, [k + ":" + id]);
      }
  }
  const done = new Set<string>(),
    active = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    check(
      !active.has(id) && active.size < 500,
      "Study dependency cycle or excessive depth at " + id,
    );
    active.add(id);
    for (const d of edges.get(id) || []) visit(d);
    active.delete(id);
    done.add(id);
  }
  for (const id of edges.keys()) visit(id);
  return out;
}
