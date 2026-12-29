import { test } from "node:test";
import assert from "node:assert/strict";
import type { Entry, Person } from "../src/graph";
import {
  eventDate,
  eventSubjects,
  profileRefs,
  shareCitation,
  eventTiming,
  eventStatus,
  ordered,
  participantLabels,
  eventLocations,
  statusText,
} from "../web/event-display";

const event: Entry = {
  id: "visit",
  kind: "travel",
  people: ["a", "b"],
  text: "Noa and Liz visited the mill.",
};

test("readable civil dates preserve precision, qualifications and calendars", () => {
  assert.equal(eventDate({ date: "1900-09-08" }, true), "8 בספטמבר 1900");
  assert.equal(eventDate({ date: "1900-09" }, false), "September 1900");
  assert.equal(eventDate({ year: 1920 }, true), "1920");
  assert.equal(
    eventDate(
      {
        when: {
          original: "1901",
          normalized: { kind: "before", date: "1901" },
        },
      },
      true,
    ),
    "לפני 1901",
  );
  assert.equal(
    eventDate({ when: { original: "1900-08-08", calendar: "Julian" } }, false),
    "1900-08-08",
  );
  assert.equal(
    eventDate(
      {
        when: {
          original: "1900-06-01 or 1900-06-03",
          normalized: {
            kind: "alternatives",
            dates: ["1900-06-01", "1900-06-03"],
          },
        },
      },
      true,
    ),
    "1 או 3 ביוני 1900",
  );
  assert.equal(
    eventDate(
      {
        when: {
          original: "winter 1910 or spring 1911",
          normalized: { kind: "alternatives", dates: ["1910", "1911"] },
        },
      },
      false,
    ),
    "winter 1910 or spring 1911",
  );
});

test("an unknown date stays separate from notes without losing the source wording", () => {
  assert.deepEqual(
    eventTiming({ when: { original: "ללא תאריך · לפי מכתב" } }, true),
    { date: "ללא תאריך", note: "לפי מכתב" },
  );
  assert.deepEqual(eventTiming({ date: "Date unknown" }, false), {
    date: "Undated",
  });
  assert.deepEqual(
    eventTiming(
      {
        when: {
          original: "1901-02-12 · uncertain identity",
          normalized: { kind: "on", date: "1901-02-12" },
        },
      },
      false,
    ),
    { date: "12 February 1901", note: "uncertain identity" },
  );
  assert.equal(eventDate({ date: "summer" }, false), "Undated · summer");
});

test("chronology sorts by first date, then leaves undated events at the end", () => {
  const on = (date: string): Entry => ({
    ...event,
    id: date,
    when: { original: date, normalized: { kind: "on", date } },
  });
  const list = [
    event,
    on("1910-10-20"),
    on("1910-10-01"),
    on("1909"),
    on("1910-03"),
  ];
  assert.deepEqual(
    list.sort(ordered).map((e) => e.id),
    ["1909", "1910-03", "1910-10-01", "1910-10-20", "visit"],
  );
});

test("name the linked people, clarify recorded names, avoid isolated business search terms", () => {
  const people = new Map<string, Person>([
    ["a", { id: "a", name: "Noa Hart", aliases: ["mill"] }],
    ["b", { id: "b", name: "Elizabeth Hill", aliases: ["Liz", "Liz Hill"] }],
  ]);
  assert.deepEqual(
    participantLabels(
      { ...event, roles: [{ person: "a", role: "witness" }] },
      people,
    ),
    ["Noa Hart (witness)", "Elizabeth Hill (Liz)"],
  );
  assert.deepEqual(participantLabels({ ...event, people: [] }, people), []);
  assert.deepEqual(participantLabels(event, people, "Lizzy arrived."), [
    "Noa Hart",
    "Elizabeth Hill",
  ]);
});

test("a profile omits its owner and keeps each other label paired with its portrait ID", () => {
  const people = new Map<string, Person>([
    ["a", { id: "a", name: "Noa Hart" }],
    ["b", { id: "b", name: "Elizabeth Hill" }],
  ]);
  assert.deepEqual(
    eventSubjects({ ...event, people: ["a"] }, people, event.text, "a"),
    [],
  );
  assert.deepEqual(eventSubjects(event, people, event.text, "a"), [
    { id: "b", name: "Elizabeth Hill" },
  ]);
  assert.deepEqual(
    eventSubjects(event, people).map((s) => s.id),
    ["a", "b"],
  );
});

test("a conflicting or tentative account remains qualified in a person timeline", () => {
  assert.equal(eventStatus("documented", "possible"), "possible");
  assert.equal(eventStatus("reported", "disputed"), "disputed");
  assert.equal(eventStatus("disputed", "documented"), "disputed");
  assert.equal(eventStatus("documented", "reported"), "reported");
  assert.equal(statusText(eventStatus()), "Unrated");
});

test("only unambiguous routes connect two places", () => {
  const places = new Map(["a", "b", "c"].map((id) => [id, { id, name: id }]));
  const route: Entry = {
    ...event,
    locations: [
      { place: "a", role: "origin" },
      { place: "b", role: "destination" },
      { place: "c", role: "site" },
    ],
  };
  assert.deepEqual(eventLocations(route, places, "c"), {
    route: ["a", "b"],
    labels: [],
  });
  route.locations?.push({ place: "c", role: "destination" });
  assert.equal(eventLocations(route, places).route, null);
});

import { resolveLanguage } from "../web/language";
import { portraitIndex, normalize } from "../web/catalog";
import { sample } from "../web/sample";
import { eventRefs } from "../web/event-display";
import { settings } from "../src/files";

test("viewer choice wins over the configured language, title and browser", () => {
  assert.equal(
    settings.parse({ title: "Example", version: 2 }).site.language,
    "auto",
  );
  assert.equal(resolveLanguage("en", "he", "בדיקה", "he-IL"), "en");
  assert.equal(resolveLanguage(null, "he", "Example", "en-US"), "he");
  assert.equal(resolveLanguage(null, "auto", "1920 · משפחה", "en-GB"), "he");
  assert.equal(resolveLanguage("invalid", "auto", "", "he-IL"), "he");
  assert.equal(normalize("שָׁלוֹם"), normalize("שלום"));
});
test("only available individual portraits are eligible as faces", () => {
  const images = portraitIndex(
    {
      ...sample,
      media: [
        { id: "group", people: ["b", "a"], kind: "portrait", caption: "Both" },
        { id: "place", people: ["b"], kind: "photo", caption: "A lake" },
        { id: "solo", people: ["a"], kind: "portrait", caption: "Face" },
        {
          id: "hidden",
          people: ["b"],
          kind: "portrait",
          caption: "Not shared",
        },
      ],
    },
    ["solo", "place", "group"],
  );
  assert.deepEqual([...images], [["a", "solo"]]);
});
test("citations follow the account being read and keep additional references", () => {
  const e: Entry = {
    ...event,
    sources: ["register"],
    accounts: [
      { person: "a", text: event.text, sources: ["transcript", "register"] },
      { person: "b", text: "Another account", sources: ["letter"] },
    ],
  };
  assert.deepEqual(eventRefs(e), ["register", "transcript"]);
  assert.deepEqual(eventRefs(e, e.accounts![1]), ["letter", "register"]);
  assert.deepEqual(eventRefs(event), []);
});

test("shared citations never mask a different assessment or an additional record", () => {
  const m = {
    id: "photo",
    people: ["a"],
    caption: "Entry",
    status: "documented" as const,
    sources: ["register"],
  };
  const e = { ...event, sources: ["register"], status: "documented" as const };
  assert.ok(shareCitation(m, [e, { ...e, id: "arrival" }]));
  assert.ok(!shareCitation(m, [e, { ...e, status: "possible" }]));
  assert.ok(!shareCitation(m, [e, { ...e, sources: ["register", "memoir"] }]));
  assert.ok(!shareCitation(m, [event]));
});

test("one profile gallery includes note-only evidence and deduplicates across sections", () => {
  const refs = profileRefs(
    {
      id: "a",
      name: "Noa",
      sources: ["book"],
      names: [{ kind: "birth", value: "N.", sources: ["names"] }],
    },
    {
      events: [
        {
          ...event,
          sources: ["book"],
          accounts: [
            { person: "a", text: "Visited in June", sources: ["diary"] },
            { person: "b", text: "Another visit", sources: ["unrelated"] },
          ],
        },
      ],
      media: [
        { id: "photo", people: ["a"], caption: "Mill", sources: ["album"] },
      ],
      notes: [
        {
          id: "context",
          people: ["a", "b"],
          text: "Mill history",
          kind: "research",
          sources: ["book", "map"],
        },
        { id: "note", people: ["a"], text: "An older note", sources: ["map"] },
      ],
      relationships: [
        {
          id: "ab",
          kind: "sibling",
          from: "a",
          to: "b",
          sources: ["register", "book"],
        },
      ],
    },
  );
  assert.deepEqual(refs, [
    "book",
    "diary",
    "album",
    "map",
    "names",
    "register",
  ]);
});
