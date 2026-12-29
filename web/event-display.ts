import type { Entry, Graph, Person } from "../src/graph";
import { dateYears } from "../src/dates";
import { ui, isHebrew } from "./language";

const kinds: Record<string, string> = {
  memory: "Memory",
  kin: "Family",
  work: "Work",
  marriage: "Marriage",
  birth: "Birth",
  death: "Death",
  residence: "Residence",
  travel: "Travel",
  deportation: "Deportation",
  migration: "Migration",
  burial: "Burial",
  record: "Record",
  immigration: "Immigration",
  service: "Service",
  move: "Move",
  transport: "Transport",
  notice: "Notice",
  agreement: "Agreement",
  occupation: "Occupation",
  testimony: "Testimony",
  memorial: "Memorial",
  meeting: "Meeting",
  publication: "Publication",
  business: "Business",
  membership: "Membership",
  emigration: "Emigration",
  education: "Education",
  divorce: "Divorce",
  baptism: "Baptism",
  census: "Census",
  naturalization: "Naturalization",
  military: "Military service",
};
const places = {
  site: "Event location",
  origin: "Origin",
  destination: "Destination",
  burial: "Burial location",
  record: "Record location",
  possible: "Possible location",
  context: "Related location",
};
type Location = NonNullable<Entry["locations"]>[number];
export const eventKind = (kind: string) => ui(kinds[kind] ?? kind);
export const placeRole = (role: Location["role"]) => ui(places[role]);
export const participants = (e: Entry) => [...new Set(e.people)];
export function subjectName(person: Person, text: string) {
  // A lone search alias can also be a business or a place. Require
  // corroboration in a longer recorded name before using it as a short name.
  const aliases = person.aliases ?? [];
  const alias = aliases
    .filter(
      (a) =>
        a.length >= 3 &&
        !person.name.includes(a) &&
        (/\s/.test(a) || aliases.some((full) => full.startsWith(a + " "))),
    )
    .sort((a, b) => b.length - a.length)
    .find((a) =>
      new RegExp(
        `(?:^|[^\\p{L}\\p{N}])${/^[א-ת]/.test(a) ? "ו?" : ""}${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
        "u",
      ).test(text),
    );
  return alias ? person.name + " (" + alias + ")" : person.name;
}

export function participantLabel(person: Person, e: Entry, text = e.text) {
  const roles = [
    ...new Set(
      e.roles?.filter((r) => r.person === person.id).map((r) => ui(r.role)),
    ),
  ];
  return (
    subjectName(person, text) +
    (roles.length ? " (" + roles.join(", ") + ")" : "")
  );
}
export function eventSubjects(
  e: Entry,
  people: Map<string, Person>,
  text = e.text,
  profileId?: string,
) {
  return participants(e).flatMap((id) => {
    if (id === profileId) return [];
    const p = people.get(id);
    return p ? [{ id, name: participantLabel(p, e, text) }] : [];
  });
}
export function participantLabels(
  e: Entry,
  people: Map<string, Person>,
  text = e.text,
) {
  return eventSubjects(e, people, text).map(({ name }) => name);
}

// Preserve a conflict or qualification when a specific account is in view.
export function eventStatus(
  event?: Entry["status"],
  account?: Entry["status"],
) {
  if (!account) return event;
  return (["disputed", "possible", "reported", "documented"] as const).find(
    (s) => s === event || s === account,
  );
}
export function statusText(status?: Entry["status"]) {
  return ui(status === "disputed" ? "Different accounts" : status || "Unrated");
}

export function eventLocations(
  e: Entry,
  all: Map<string, Graph["places"][number]>,
  current?: string,
) {
  const locations = e.locations ?? [];
  const ids = (role: Location["role"]) =>
    locations.filter((l) => l.role === role);
  const start = ids("origin"),
    end = ids("destination");
  const name = (l: Location) => all.get(l.place)?.name;
  const route =
    start.length === 1 && end.length === 1 && name(start[0]) && name(end[0])
      ? [name(start[0])!, name(end[0])!]
      : null;
  const labels = locations.flatMap((l) => {
    const label = name(l);
    if (
      !label ||
      l.place === current ||
      (route && (l.role === "origin" || l.role === "destination"))
    )
      return [];
    return [l.role === "site" ? label : placeRole(l.role) + " · " + label];
  });
  return { route, labels: [...new Set(labels)] };
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function civilDate(raw: string, hebrew: boolean, days?: string) {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(raw);
  if (!match || match[1] === "0000") return raw;
  const day = match[3],
    iso = raw + (day ? "" : "-01");
  const date = new Date(iso + "T00:00:00Z");
  if (!Number.isFinite(date.valueOf()) || !date.toISOString().startsWith(iso))
    return raw;
  const locale = hebrew ? "he-IL" : "en-GB";
  const key = locale + (day ? "day" : "month");
  if (!formatters.has(key))
    formatters.set(
      key,
      new Intl.DateTimeFormat(locale, {
        timeZone: "UTC",
        year: "numeric",
        month: "long",
        day: day ? "numeric" : undefined,
      }),
    );
  const formatter = formatters.get(key)!;
  if (days)
    return formatter
      .formatToParts(date)
      .map((p) => (p.type === "day" ? days : p.value))
      .join("");
  return formatter.format(date);
}

// Only reformat plain Gregorian values. Keep qualifications and other calendars intact.
type Dated = Pick<Entry, "when" | "date" | "year" | "endYear">;
function formatDate(e: Dated, hebrew = isHebrew()) {
  const original = e.when?.original || e.date;
  const unknown = hebrew ? "ללא תאריך" : "Undated";
  if (!original)
    return [e.year, e.endYear].filter((y) => y != null).join("–") || unknown;
  const n = e.when?.normalized;
  if (e.when?.calendar && !/^gregorian$/i.test(e.when.calendar))
    return original;
  if (
    !n &&
    /^(מועד לא ידוע|תאריך לא ידוע|ללא תאריך|unknown|date unknown|undated)$/i.test(
      original,
    )
  )
    return unknown;
  if (
    n &&
    "dates" in n &&
    n.dates.every((d) => original.includes(d)) &&
    !original.replace(/\d{4}(?:-\d{2}){0,2}|\s|או|or|and|ו|[,;/]/gi, "")
  ) {
    const list = new Intl.ListFormat(hebrew ? "he" : "en", {
      type: n.kind === "alternatives" ? "disjunction" : "conjunction",
    });
    const first = n.dates[0];
    if (
      first.length === 10 &&
      n.dates.every(
        (d) => d.length === 10 && d.slice(0, 7) === first.slice(0, 7),
      )
    ) {
      return civilDate(
        first,
        hebrew,
        list.format(n.dates.map((d) => String(Number(d.slice(-2))))),
      );
    }
    return list.format(n.dates.map((d) => civilDate(d, hebrew)));
  }
  if (/^\d{4}\s*[–-]\s*\d{4}$/.test(original))
    return original.replace(/\s*[–-]\s*/, "–");
  if (n && "date" in n && n.date === original && n.kind !== "on") {
    const prefixes = hebrew
      ? {
          about: "בערך",
          before: "לפני",
          after: "אחרי",
          since: "משנת",
          until: "עד",
        }
      : {
          about: "About",
          before: "Before",
          after: "After",
          since: "Since",
          until: "Until",
        };
    return prefixes[n.kind] + " " + civilDate(original, hebrew);
  }
  return civilDate(original, hebrew);
}

export function eventTiming(
  e: Dated,
  hebrew = isHebrew(),
): { date: string; note?: string } {
  const date = formatDate(e, hebrew);
  const original = e.when?.original || e.date;
  const n = e.when?.normalized;
  if (!original || e.when?.calendar) return { date };
  if (!n && e.year == null && !/\p{N}/u.test(original)) {
    const unknown = hebrew ? "ללא תאריך" : "Undated";
    const note =
      date === unknown
        ? ""
        : original
            .replace(
              /^(?:ללא תאריך|undated)\s*·\s*|,\s*(?:ללא תאריך|undated)$/gi,
              "",
            )
            .trim();
    return note ? { date: unknown, note } : { date: unknown };
  }
  if (n?.kind === "on" && original.includes(" · ")) {
    const [value, ...note] = original.split(" · ");
    const formatted = civilDate(n.date, hebrew);
    if (value === n.date || value === formatted)
      return { date: formatted, note: note.join(" · ") };
  }
  return { date };
}
export function eventDate(e: Dated, hebrew = isHebrew()) {
  const { date, note } = eventTiming(e, hebrew);
  return note ? date + " · " + note : date;
}

export const eventYear = (e: Entry) => (e.when ? dateYears(e.when)[0] : e.year);
function dateKey(e: Entry) {
  const n = e.when?.normalized;
  const first = n
    ? "date" in n
      ? n.date
      : "start" in n
        ? n.start
        : [...n.dates].sort()[0]
    : e.date;
  const match = first?.match(/^\d{4}-(\d\d)(?:-(\d\d))?$/);
  return match ? Number(match[1]) * 100 + Number(match[2] ?? 32) : 1332;
}
export const ordered = (a: Entry, b: Entry) =>
  (eventYear(a) ?? 1e5) - (eventYear(b) ?? 1e5) || dateKey(a) - dateKey(b);

// Keep a person's own citations first. Include accounts repeating the displayed text.
export function eventRefs(
  e: Entry,
  account?: NonNullable<Entry["accounts"]>[number],
) {
  return [
    ...new Set([
      ...(account?.sources || []),
      ...(e.sources || []),
      ...(e.accounts || [])
        .filter((a) => a.text === (account?.text || e.text))
        .flatMap((a) => a.sources || []),
    ]),
  ];
}

// Use only the records shown on this profile. A note can cite a source
// already used by an event, and each still keeps its own inline attribution.
export function profileRefs(
  person: Person,
  {
    events,
    media,
    notes,
    relationships,
  }: Pick<Graph, "events" | "media" | "notes" | "relationships">,
) {
  const refs = new Set(person.sources);
  for (const event of events) {
    const account = event.accounts?.find((a) => a.person === person.id);
    for (const id of eventRefs(event, account)) refs.add(id);
  }
  for (const group of [media, notes, person.names ?? [], relationships]) {
    for (const record of group) {
      for (const id of record.sources ?? []) refs.add(id);
    }
  }
  return [...refs];
}

// A short group may share one citation when every event has exactly the
// document's evidence and assessment. Keep long lists self-contained.
export function shareCitation(m: Graph["media"][number], events: Entry[]) {
  const refs = new Set(m.sources);
  if (!m.status || !refs.size || !events.length || events.length > 3)
    return false;
  return events.every((e) => {
    const ids = eventRefs(e);
    return (
      e.status === m.status &&
      ids.length === refs.size &&
      ids.every((id) => refs.has(id))
    );
  });
}
