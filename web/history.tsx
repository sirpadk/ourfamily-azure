import {
  eventKind,
  eventTiming,
  eventRefs,
  profileRefs,
  shareCitation,
  participantLabel,
  eventStatus,
  eventLocations,
  participantLabels,
  eventSubjects,
  statusText,
  placeRole,
} from "./event-display";
import { ui, isHebrew, sourceType } from "./language";
import { AddPhoto, UsePortrait } from "./photos";
import { discard, EditButton, EditPerson, Given } from "./edit";
import { PdfReader } from "./pdf";
import { Scan } from "./loading";
import { forEvent, formatOf, isImage, sourceLinks, normalize } from "./catalog";
import { TimeBrush } from "./timebrush";
import { span, matches, type Selection as TimeSelection } from "./periods";
import {
  Children,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowRight,
  Share2,
  Building2,
  Route,
  Feather,
  Flower2,
  Leaf,
  Heart,
  ChevronLeft,
  ChevronRight,
  TreePine,
  ExternalLink,
  Minus,
  Plus,
  Download,
  X,
  Search,
  MapPin,
  BookOpen,
} from "lucide-react";
import {
  Face,
  about,
  dates,
  file,
  label,
  ordered,
  relative,
  rtl,
  Props,
  Selection,
  tentative,
  when,
  CopyText,
} from "./common";
import type { Entry, Graph, Media } from "../src/graph";
export function Find({ g, pick, portraits }: Props) {
  const [q, set] = useState("");
  const people = new Map(g.people.map((p) => [p.id, p]));
  const all = [
    ...g.people.map((p) => ({
      title: p.name,
      extra: [...(p.aliases || []), ...(p.names || []).map((n) => n.value)],
      kind: "person" as const,
      id: p.id,
    })),
    ...(g.study?.organizations || []).map((o) => ({
      title: o.name,
      extra: [o.kind, ...(o.aliases || [])],
      kind: "organization" as const,
      id: o.id,
    })),
    ...g.places.map((p) => ({
      title: p.name,
      extra: [...(p.aliases || []), p.country],
      kind: "place" as const,
      id: p.id,
    })),
    ...g.sources.map((s) => ({
      title: s.title,
      extra: [s.repository, s.reference, s.citation, s.collection],
      kind: "source" as const,
      id: s.id,
    })),
    ...g.media.map((m) => ({
      title: m.caption,
      extra: [m.transcription, m.translation, m.filename],
      kind: "media" as const,
      id: m.id,
    })),
    ...g.events.map((e) => ({
      title: [...participantLabels(e, people), eventKind(e.kind), when(e)].join(
        " · ",
      ),
      extra: [e.text, e.when?.original || e.date || ""],
      kind: "event" as const,
      id: e.id,
    })),
  ];
  const rows = all.filter((i) =>
    normalize([i.title, ...(i.extra || [])].join(" ")).includes(
      normalize(q.trim()),
    ),
  );
  return (
    <div className="content find">
      <label className="search">
        <Search />
        <input
          autoFocus
          name="search"
          aria-label={ui("Find in atlas")}
          placeholder={ui("Search people, places and records")}
          dir="auto"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {!rows.length && <p>{ui("No matches. Try a different spelling.")}</p>}
      {rows.slice(0, 200).map((i) => (
        <button
          type="button"
          className="row"
          key={i.kind + i.id}
          onClick={() => pick(i.kind, i.id)}
        >
          {i.kind === "person" && <Face portraits={portraits} id={i.id} />}
          <div>
            <strong dir="auto">{i.title}</strong>
            <small>{ui(i.kind)}</small>
          </div>
          <ArrowRight />
        </button>
      ))}
    </div>
  );
}
function EventList({
  events,
  ctx,
  compact = false,
  shared = false,
  place,
  person,
}: {
  events: Entry[];
  ctx: Props;
  compact?: boolean;
  shared?: boolean;
  place?: string;
  person?: string;
}) {
  const { g, pick, attached, fid } = ctx;
  const people = useMemo(() => new Map(g.people.map((p) => [p.id, p])), [g]);
  const places = useMemo(() => new Map(g.places.map((p) => [p.id, p])), [g]);
  return (
    <div className={"events" + (compact ? " compact" : "")}>
      {[...events].sort(ordered).map((e) => {
        const account = e.accounts?.find((a) => a.person === person);
        const text = account?.text || e.text;
        const profileId = compact ? person : undefined;
        const subjects = eventSubjects(e, people, text, profileId);
        const profileRoles =
          e.roles
            ?.filter((r) => r.person === profileId)
            .map((r) => ui(r.role)) ?? [];
        const { route, labels } = eventLocations(e, places, place);
        const journey = !!route;
        const placeRoles =
          place && !route
            ? e.locations
                ?.filter((l) => l.place === place && l.role !== "site")
                .map((l) => placeRole(l.role))
            : [];
        const status = eventStatus(e.status, account?.status);
        const timing = eventTiming(e);
        const date = (
          <span className="date">
            <bdi>{timing.date}</bdi>
          </span>
        );
        const milestone = e.kind === "birth" || e.kind === "death";
        const Mark = journey
          ? Route
          : e.kind === "birth"
            ? Leaf
            : e.kind === "death"
              ? Flower2
              : e.kind === "marriage"
                ? Heart
                : e.kind === "memory"
                  ? Feather
                  : null;
        const meta = (
          <small className="eventType">
            {!compact && Mark && <Mark />}
            <span>
              {[
                eventKind(e.kind),
                ...new Set(profileRoles),
                ...new Set(placeRoles),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </small>
        );
        const scan =
          !compact &&
          g.media.find(
            (m) => attached.includes(m.id) && isImage(m) && forEvent(m, e),
          );
        return (
          <div
            className={[
              "event",
              journey
                ? "movement"
                : milestone
                  ? "milestone"
                  : e.kind === "memory"
                    ? "recollection"
                    : "",
              scan ? "illustrated" : "",
            ].join(" ")}
            key={e.id}
            data-event={e.id}
            data-shared={shared || undefined}
            data-status={status ?? "unrated"}
          >
            <button
              className="eventOpen"
              aria-describedby={shared ? "sharedCitation" : undefined}
              type="button"
              onClick={() => pick("event", e.id)}
              aria-label={[
                eventKind(e.kind),
                timing.date,
                ...subjects.map((s) => s.name),
              ].join(" · ")}
            />
            {!compact && date}
            <div className="eventText">
              {compact ? (
                <div className="eventHead">
                  {date}
                  {meta}
                </div>
              ) : (
                meta
              )}
              {timing.note && <small dir="auto">{timing.note}</small>}
              {subjects.length > 0 && (
                <strong className="eventSubjects">
                  {subjects.map(({ id, name }, i) => (
                    <span key={id}>
                      {i > 0 && " · "}
                      <Face portraits={ctx.portraits} id={id} />
                      <bdi>{name}</bdi>
                    </span>
                  ))}
                </strong>
              )}
              {route && (
                <span className="routeLine">
                  <bdi>{route[0]}</bdi>
                  <ArrowRight />
                  <bdi>{route[1]}</bdi>
                </span>
              )}
              {labels.length > 0 && (
                <small className="eventPlaces">
                  {labels.map((name, i) => (
                    <span key={i}>
                      {i > 0 && " · "}
                      <bdi>{name}</bdi>
                    </span>
                  ))}
                </small>
              )}
              <p dir="auto">{text}</p>
              {!shared && (
                <Provenance
                  ctx={ctx}
                  refs={eventRefs(e, account)}
                  status={status}
                />
              )}
            </div>
            {scan && <Scan src={file(fid, scan.id, true)} />}
            <ChevronRight />
          </div>
        );
      })}
    </div>
  );
}
export function Timeline(ctx: Props) {
  const { g, focus } = ctx;
  const [filter, set] = useState(""),
    [era, choose] = useState<TimeSelection>("all");
  const scroller = useRef<HTMLElement>(null);
  const events = useMemo(
    () => g.events.filter((e) => !filter || about(e, filter)).sort(ordered),
    [g, filter],
  );
  const spans = useMemo(() => events.map(span), [events]);
  const visible = events.filter((_, i) => matches(spans[i], era));
  const general = g.notes.filter((n) => !n.people.length);
  function change(next: TimeSelection) {
    choose(next);
    const el = scroller.current;
    if (el) {
      const offset =
        el.querySelector<HTMLElement>(".pageTitle")?.offsetHeight ?? 0;
      if (el.scrollTop > offset) el.scrollTop = offset;
    }
  }
  return (
    <div className="timelineView">
      <section className="chronicle" ref={scroller}>
        <div className="pageTitle">
          <h1>{ui("Family timeline")}</h1>
        </div>
        {!visible.length ? (
          <p>
            {ui(
              events.length
                ? "No events in this period."
                : "No events recorded here yet.",
            )}
          </p>
        ) : (
          <EventList ctx={ctx} person={filter} events={visible} />
        )}
        {general.length > 0 && !filter && era === "all" && (
          <Notes notes={general} ctx={ctx} />
        )}
      </section>
      <TimeBrush
        key={filter}
        spans={spans}
        selection={era}
        change={change}
        total={visible.length}
        personFilter={
          <select
            name="relative"
            aria-label={ui("Filter by person")}
            value={filter}
            onChange={(e) => {
              scroller.current?.scrollTo(0, 0);
              set(e.target.value);
              choose("all");
            }}
          >
            <option value="">{ui("Everyone")}</option>
            {[...g.people]
              .sort((a, b) =>
                a.id === focus
                  ? -1
                  : b.id === focus
                    ? 1
                    : a.name.localeCompare(b.name, isHebrew() ? "he" : "en"),
              )
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        }
      />
    </div>
  );
}
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="readerSection">
      <h3 dir="auto">{title}</h3>
      {children}
    </section>
  );
}

function Notes({ notes, ctx }: { notes: Graph["notes"]; ctx: Props }) {
  const groups = new Map<Graph["notes"][number]["kind"], Graph["notes"]>();
  for (const note of notes) {
    const group = groups.get(note.kind);
    if (group) group.push(note);
    else groups.set(note.kind, [note]);
  }
  const titles = {
    research: "Research notes",
    memory: "Family memories",
    anecdote: "Family anecdotes",
  };
  return (
    <>
      {Array.from(groups, ([kind, entries]) => (
        <Section
          key={kind ?? "general"}
          title={ui(kind ? titles[kind] : "Family notes")}
        >
          {entries.map((n) => (
            <article className="familyNote" key={n.id}>
              <p dir="auto">{n.text}</p>
              <Provenance
                ctx={ctx}
                status={n.status}
                refs={n.sources}
                attribution={[n.by, n.date && when({ date: n.date })]
                  .filter(Boolean)
                  .join(" · ")}
              />
            </article>
          ))}
        </Section>
      ))}
    </>
  );
}

function People({
  ids,
  ctx,
  event,
}: {
  ids: string[];
  ctx: Props;
  event?: Entry;
}) {
  const [all, expand] = useState(false);
  const people = [...new Set(ids)].flatMap(
    (id) => ctx.g.people.find((p) => p.id === id) ?? [],
  );
  if (!people.length) return null;
  const limit = 4;
  const pills = (
    <div className="actions peopleList">
      {(all ? people : people.slice(0, limit)).map((p) => (
        <button
          type="button"
          key={p.id}
          className="soft personPill"
          onClick={() => ctx.pick("person", p.id)}
        >
          <Face portraits={ctx.portraits} id={p.id} />
          <bdi>{event ? participantLabel(p, event) : p.name}</bdi>
        </button>
      ))}
      {people.length > limit && (
        <button
          type="button"
          className="peopleMore"
          aria-expanded={all}
          onClick={() => expand(!all)}
        >
          {ui(all ? "Show less" : "Show all")} <bdi>{people.length}</bdi>
        </button>
      )}
    </div>
  );
  return event ? (
    pills
  ) : (
    <Section title={ui("Related people")}>{pills}</Section>
  );
}

function Provenance({
  attribution,
  id,
  ctx,
  refs,
  status,
}: {
  ctx: Props;
  refs?: string[];
  status?: Entry["status"];
  attribution?: string;
  id?: string;
}) {
  const sources = [...new Set(refs)].flatMap((id) => ctx.sources.get(id) ?? []);
  const [more, setMore] = useState(false);
  return (
    <div id={id} className="provenance" data-status={status ?? "unrated"}>
      <span className={attribution ? "noteCredit" : undefined}>
        {attribution && (
          <>
            <bdi>{attribution}</bdi> ·{" "}
          </>
        )}
        <span className="confidence">{statusText(status)}</span>
      </span>
      {sources.length ? (
        (more ? sources : sources.slice(0, 1)).map((s, index) => (
          <span className="citationLink" key={s.id}>
            {(!attribution || index > 0) && " · "}
            <button type="button" onClick={() => ctx.pick("source", s.id)}>
              <bdi>{s.title}</bdi>
            </button>
          </span>
        ))
      ) : (
        <>
          {!attribution && " · "}
          {ui("No linked source")}
        </>
      )}
      {sources.length > 1 && (
        <button
          className="moreCitations"
          type="button"
          aria-expanded={more}
          aria-label={ui(more ? "Show less" : "Additional sources")}
          onClick={() => setMore(!more)}
        >
          {more ? ui("Show less") : <bdi dir="ltr">+{sources.length - 1}</bdi>}
        </button>
      )}
    </div>
  );
}
function Shelf({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const [all, expand] = useState(false);
  const count = Children.toArray(children).length;
  const items = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const el = items.current;
    if (!el || all || count < 2) return;
    const measure = () =>
      setOverflow(
        el.scrollWidth > el.clientWidth + 1 ||
          Array.from(el.querySelectorAll("button > bdi")).some(
            (title) => title.scrollHeight > title.clientHeight + 1,
          ),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [count, all]);
  if (!count) return null;
  return (
    <section className="drawerShelf readerSection" aria-label={title}>
      <div className="shelfHead">
        <h3>
          {title} {count > 1 && <small>{count}</small>}
        </h3>
        {count > 1 && (all || overflow) && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => expand(!all)}
          >
            {ui(all ? "Show less" : "Show all")}
          </button>
        )}
      </div>
      <div ref={items} className="shelfItems" data-all={all}>
        {children}
      </div>
    </section>
  );
}
function Gallery({ rows, ctx }: { rows: Media[]; ctx: Props }) {
  return (
    <Shelf title={ui("Originals")}>
      {rows.map((m) => (
        <button
          type="button"
          key={m.id}
          onClick={() => ctx.pick("media", m.id)}
        >
          {ctx.attached.includes(m.id) && isImage(m) ? (
            <Scan src={file(ctx.fid, m.id, true)} />
          ) : (
            <BookOpen />
          )}
          <bdi>{m.caption}</bdi>
        </button>
      ))}
    </Shelf>
  );
}
function Evidence({ refs, ctx }: { refs?: string[]; ctx: Props }) {
  const list = [...new Set(refs)].flatMap((id) => ctx.sources.get(id) ?? []);
  return (
    <Shelf title={ui("Sources")}>
      {list.map((s) => {
        const image = ctx.sourceImages.get(s.id);
        return (
          <button
            type="button"
            key={s.id}
            onClick={() => ctx.pick("source", s.id)}
          >
            {image ? <Scan src={file(ctx.fid, image, true)} /> : <BookOpen />}
            <bdi>{s.title}</bdi>
            {s.repository && <small dir="auto">{s.repository}</small>}
          </button>
        );
      })}
    </Shelf>
  );
}
function ShareFile({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!navigator.canShare || !navigator.share) return null;
  return (
    <button
      className="soft"
      type="button"
      onClick={async () => {
        try {
          const res = await fetch(url);
          if (!res.ok) throw Error();
          const blob = await res.blob();
          const files = [new File([blob], name, { type: blob.type })];
          if (!navigator.canShare({ files })) throw Error();
          await navigator.share({ files });
        } catch (e) {
          if (!(e instanceof Error && e.name === "AbortError")) setFailed(true);
        }
      }}
    >
      <Share2 />
      {ui(failed ? "Download to share" : "Share file")}
    </button>
  );
}
export function Detail({
  selected,
  browse,
  ctx,
  back: goBack,
  close: shut,
  add,
}: {
  selected: Selection;
  browse?: { index: number; count: number; jump: (i: number) => void };
  ctx: Props;
  back?: () => void;
  close: () => void;
  add?: () => void;
}) {
  const { g, pick } = ctx,
    { kind, id } = selected;
  const ref = useRef<HTMLDialogElement>(null);
  const [edit, setEdit] = useState(""),
    typed = useRef(false);
  const safely = (leave: () => void) => () => {
    if (!typed.current || discard()) leave();
  };
  const close = safely(shut),
    back = goBack && safely(goBack);
  const [zoom, setZoom] = useState(1);
  const imageCenter = useRef([0.5, 0.5]);
  function zoomImage(next: number) {
    const box = ref.current?.querySelector(".imageBox");
    if (box)
      imageCenter.current = [
        (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth,
        (box.scrollTop + box.clientHeight / 2) / box.scrollHeight,
      ];
    setZoom(next);
  }
  useLayoutEffect(() => {
    const box = ref.current?.querySelector(".imageBox");
    if (!box) return;
    box.scrollTo(
      imageCenter.current[0] * box.scrollWidth - box.clientWidth / 2,
      imageCenter.current[1] * box.scrollHeight - box.clientHeight / 2,
    );
  }, [zoom]);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
    ref.current?.querySelector(".imageBox")?.scrollTo(0, 0);
    setZoom(1);
  }, [id, kind]);
  const relatedEvents = (ids: Set<string>, m?: Media) => {
    const events = g.events.filter((e) => ids.has(e.id)).sort(ordered);
    const shared = !!m && shareCitation(m, events);
    if (!events.length) return null;
    return (
      <Section
        title={ui(shared ? "Events from this document" : "Linked events")}
      >
        <EventList ctx={ctx} events={events} shared={shared} compact />
      </Section>
    );
  };
  const orgs = g.study?.organizations || [];
  const linked = orgs.filter((o) =>
    kind === "person"
      ? o.connections?.some((c) => c.person === id)
      : kind === "event"
        ? o.events?.includes(id)
        : kind === "place"
          ? o.places?.includes(id)
          : kind === "source" &&
            (o.sources?.includes(id) ||
              o.connections?.some((c) => c.sources?.includes(id))),
  );
  function detail() {
    if (kind === "organization") {
      const o = orgs.find((o) => o.id === id);
      if (!o) return;
      return (
        <>
          <div className="recordIntro">
            <h1 dir="auto">{o.name}</h1>
            <div className="placeSubtitle">
              {[o.kind, ...(o.aliases || [])].map((v, i) => (
                <bdi key={i}>{v}</bdi>
              ))}
            </div>
            {o.note && <p dir="auto">{o.note}</p>}
            {o.places?.map((place) => (
              <button
                key={place}
                className="row"
                onClick={() => pick("place", place)}
              >
                <MapPin />
                <bdi>{g.places.find((p) => p.id === place)?.name}</bdi>
                <ChevronRight />
              </button>
            ))}
            <CopyText text={location.href} label="Copy link" />
          </div>
          <Shelf title={ui("People")}>
            {o.connections?.map((c, i) => (
              <button
                className="relativeLink"
                key={i}
                onClick={() => pick("person", c.person)}
              >
                <Face portraits={ctx.portraits} id={c.person} />
                <span>
                  <strong dir="auto">
                    {g.people.find((p) => p.id === c.person)?.name}
                  </strong>
                  <small dir="auto">
                    {[c.role, c.status && ui(c.status)]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </button>
            ))}
          </Shelf>
          {relatedEvents(new Set(o.events))}
          <Gallery
            rows={g.media.filter((m) =>
              m.events?.some((e) => o.events?.includes(e)),
            )}
            ctx={ctx}
          />
          <Evidence
            ctx={ctx}
            refs={[
              ...(o.sources || []),
              ...(o.connections || []).flatMap((c) => c.sources || []),
            ]}
          />
        </>
      );
    }
    if (kind === "person") {
      const p = g.people.find((p) => p.id === id);
      if (!p) return;
      const relationships = g.relationships.filter(
        (r) => r.from === id || r.to === id,
      );
      const events = g.events.filter((e) => about(e, id)).sort(ordered),
        notes = g.notes.filter((n) => n.people.includes(id)),
        media = g.media.filter((m) => m.people.includes(id));
      const scans = media.filter(
        (m) => ctx.attached.includes(m.id) && isImage(m),
      );
      const cover =
        scans.find((m) => m.kind === "portrait" && m.people.length === 1) ??
        scans.find((m) => m.kind === "photo" || m.kind === "portrait") ??
        scans.find((m) => m.translation) ??
        scans[0];
      const birth = events.find(
        (e) => e.kind === "birth" && e.people.includes(id) && !tentative(e),
      );
      if (ctx.editing && edit === id)
        return (
          <EditPerson
            key={id}
            id={id}
            name={p.name}
            deceased={p.life === "deceased" || !!p.died}
            editing={ctx.editing}
            typed={typed}
            leave={() => setEdit("")}
          />
        );
      const birthplace = g.places.find(
        (p) => p.id === birth?.locations?.find((l) => l.role === "site")?.place,
      );
      return (
        <>
          <section className={"opening" + (cover ? " withCover" : "")}>
            <div className="byline" dir={rtl(p.name) ? "rtl" : "ltr"}>
              <h1 dir="auto">{p.name}</h1>
              <div className="lifespan">
                <bdi dir={p.born || p.died ? "ltr" : "auto"}>{dates(p)}</bdi>
                {birthplace && (
                  <>
                    {" "}
                    · <bdi>{birthplace.name}</bdi>
                  </>
                )}
                {tentative(p) && <> · {ui("Identity uncertain")}</>}
              </div>
            </div>
            {cover && (
              <button
                className={"coverScan " + (cover.kind || "")}
                onClick={() => pick("media", cover.id)}
              >
                <Scan src={file(ctx.fid, cover.id, true)} alt="" />
                <span>
                  <bdi>{cover.caption}</bdi>
                  <ArrowRight />
                </span>
              </button>
            )}
            <div className="actions">
              <button
                type="button"
                className="solid"
                onClick={() => ctx.onFocus(id)}
              >
                <TreePine />
                {!ctx.layout ? (
                  ui("Show in tree")
                ) : id === ctx.focus ? (
                  ui(
                    ctx.layout === "Fan"
                      ? "Return to the fan"
                      : "Return to the tree",
                  )
                ) : (
                  <span>
                    {ui(
                      ctx.layout === "Fan"
                        ? "Start fan with"
                        : "Start tree with",
                    )}{" "}
                    <bdi>{p.name}</bdi>
                  </span>
                )}
              </button>
              {ctx.editing && (
                <EditButton direct={ctx.editing.mine.has(id)} onClick={() => setEdit(id)} />
              )}
              <CopyText text={location.href} label="Copy link" />
            </div>
            {ctx.editing && <Given id={id} editing={ctx.editing} />}
            {p.summary && (
              <p className="biography" dir="auto">
                {p.summary}
              </p>
            )}
          </section>
          {p.aliases?.length || p.names?.length ? (
            <p className="otherNames">
              <strong>{ui("Other names")}</strong>
              {" · "}
              <bdi>
                {[
                  ...new Set([
                    ...(p.aliases || []),
                    ...(p.names || []).map((n) => n.value),
                  ]),
                ].join(" · ")}
              </bdi>
            </p>
          ) : null}
          <Gallery rows={media.filter((m) => m !== cover)} ctx={ctx} />
          {ctx.mode === "serve" && <AddPhoto key={id} people={[id]} />}
          {events.length > 0 && (
            <Section title={ui("Life events")}>
              <EventList ctx={ctx} compact person={id} events={events} />
            </Section>
          )}
          {p.question && (
            <Section title={ui("Still unknown")}>
              <p dir="auto">{p.question}</p>
            </Section>
          )}
          <Notes notes={notes} ctx={ctx} />
          <Evidence
            refs={profileRefs(p, { events, media, notes, relationships })}
            ctx={ctx}
          />
          <Shelf title={ui("Family")}>
            {relationships.map((r) => {
              const x = g.people.find((p) => p.id === relative(r, id));
              return x ? (
                <button
                  key={r.id}
                  type="button"
                  className="relativeLink"
                  onClick={() => pick("person", x.id)}
                >
                  <Face portraits={ctx.portraits} id={x.id} />
                  <span>
                    <strong dir="auto">{x.name}</strong>
                    <small>
                      {[
                        ui(label(r, id)),
                        tentative(r) ? ui("uncertain") : "",
                        r.note,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </button>
              ) : null;
            })}
          </Shelf>
        </>
      );
    }
    if (kind === "place") {
      const p = g.places.find((p) => p.id === id);
      if (!p) return;
      const events = g.events.filter((e) =>
          e.locations?.some((l) => l.place === id),
        ),
        ids = [...new Set(events.flatMap((e) => e.people))];
      const aliases = [
        ...new Set([
          ...(p.aliases ?? []),
          ...(p.names ?? []).map((n) => n.value),
          p.country,
          p.precision,
        ]),
      ].filter((v) => v && v !== p.name);
      return (
        <>
          <div className="recordIntro">
            <h1 dir="auto">{p.name}</h1>
            {!!aliases.length && (
              <div className="placeSubtitle">
                {aliases.map((v) => (
                  <bdi key={v}>{v}</bdi>
                ))}
              </div>
            )}
          </div>
          <CopyText text={location.href} label="Copy link" />
          {events.length ? (
            <Section title={ui("What happened here")}>
              <EventList events={events} ctx={ctx} compact place={id} />
            </Section>
          ) : (
            <p>{ui("No events linked to this place yet.")}</p>
          )}
          <People ids={ids} ctx={ctx} />
          <Evidence ctx={ctx} refs={events.flatMap((e) => eventRefs(e))} />
        </>
      );
    }
    if (kind === "event") {
      const e = g.events.find((e) => e.id === id);
      if (!e) return;
      const rows = g.media.filter((m) => forEvent(m, e));
      const timing = eventTiming(e);
      return (
        <>
          <div className="recordIntro">
            <h1>{eventKind(e.kind)}</h1>
            <div className="eventHead life">
              <bdi>{timing.date}</bdi>
            </div>
            {timing.note && <small dir="auto">{timing.note}</small>}
            <People ids={e.people} ctx={ctx} event={e} />
            <p dir="auto">{e.text}</p>
            {e.locations?.map((l, i) => (
              <button
                type="button"
                key={i}
                className="row"
                onClick={() => pick("place", l.place)}
              >
                <MapPin />
                <bdi>{g.places.find((p) => p.id === l.place)?.name}</bdi>
                <small>{placeRole(l.role)}</small>
                <ChevronRight />
              </button>
            ))}
            <Provenance status={e.status} ctx={ctx} refs={eventRefs(e)} />
            <CopyText text={location.href} label="Copy link" />
          </div>
          {e.accounts
            ?.filter((a) => a.text !== e.text || !e.people.includes(a.person))
            .map((a, i) => (
              <Section
                key={i}
                title={g.people.find((p) => p.id === a.person)!.name}
              >
                <p dir="auto">{a.text}</p>
                <Provenance status={a.status} refs={a.sources} ctx={ctx} />
              </Section>
            ))}
          <Gallery ctx={ctx} rows={rows} />
          {ctx.mode === "serve" && e.kind === "marriage" && (
            <AddPhoto key={id} people={e.people} event={id} />
          )}
        </>
      );
    }
    if (kind === "source") {
      const s = g.sources.find((s) => s.id === id);
      if (!s) return;
      const links = sourceLinks(g).get(id)!;
      const fields = Object.entries({
        Type: s.kind ? sourceType(s.kind) : undefined,
        Repository: s.repository,
        Collection: s.collection,
        Reference: s.reference,
        Accessed: s.accessed && when({ date: s.accessed }),
      }).filter(([, value]) => value);
      const citation =
        s.citation && s.citation !== s.url ? s.citation : undefined;
      return (
        <>
          <h2 dir="auto">{s.title}</h2>
          <Gallery
            rows={g.media.filter((m) => m.sources?.includes(id))}
            ctx={ctx}
          />
          {(fields.length > 0 || citation || s.url) && (
            <Section title={ui("Citation details")}>
              {!!fields.length && (
                <dl className="citationData">
                  {fields.map(([field, value]) => (
                    <div key={field}>
                      <dt>{ui(field)}</dt>
                      <dd>
                        <bdi>{value}</bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {citation && <p dir="auto">{citation}</p>}
              {s.url && (
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="soft"
                >
                  {ui("View source")} <ExternalLink />
                </a>
              )}
            </Section>
          )}
          <People ctx={ctx} ids={[...links.people]} />
          {relatedEvents(links.events)}
          <CopyText text={location.href} label="Copy link" />
        </>
      );
    }
    const m = g.media.find((m) => m.id === id);
    if (!m) return;
    const url = file(ctx.fid, id);
    return (
      <>
        <div className="recordIntro">
          {ctx.attached.includes(id) ? (
            <>
              {formatOf(m) === "Audio" ? (
                <audio controls src={url} />
              ) : formatOf(m) === "Video" ? (
                <video controls src={url} />
              ) : formatOf(m) === "PDF" ? (
                <PdfReader key={id} src={url} />
              ) : isImage(m) ? (
                <section className="scanFrame" aria-label={m.caption}>
                  <div className="imageBox">
                    <Scan
                      full
                      key={id}
                      src={url}
                      alt={m.caption}
                      style={
                        {
                          width: zoom * 100 + "%",
                          "--zoom": zoom,
                        } as React.CSSProperties
                      }
                    />
                  </div>
                  <div className="actions">
                    <button
                      type="button"
                      className="soft"
                      aria-label={ui("Zoom out")}
                      disabled={zoom === 1}
                      onClick={() => zoomImage(Math.max(1, zoom - 0.5))}
                    >
                      <Minus />
                    </button>
                    <button
                      type="button"
                      aria-label={ui("Fit image")}
                      onClick={() => setZoom(1)}
                      dir="ltr"
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      className="soft"
                      aria-label={ui("Zoom in")}
                      disabled={zoom === 6}
                      onClick={() => zoomImage(Math.min(6, zoom + 0.5))}
                    >
                      <Plus />
                    </button>
                  </div>
                </section>
              ) : null}
            </>
          ) : (
            <p>
              {ui(
                "The original file is missing or its format isn’t supported here.",
              )}
            </p>
          )}
          <h2 dir="auto">{m.caption}</h2>
          <small dir="auto">
            {[ui(formatOf(m)), m.filename].filter(Boolean).join(" · ")}
          </small>
          <div className="actions">
            {ctx.attached.includes(id) && (
              <a className="soft" download={m.filename || m.id} href={url}>
                <Download />
                {ui("Download")}
              </a>
            )}
            {ctx.attached.includes(id) && (
              <ShareFile key={id} url={url} name={m.filename || m.id} />
            )}
            {ctx.mode === "serve" &&
              ctx.attached.includes(id) &&
              isImage(m) &&
              m.kind !== "document" &&
              m.people.length === 1 &&
              ctx.portraits.get(m.people[0]) !== id && (
                <UsePortrait key={"portrait-" + id} id={id} />
              )}
            <CopyText label="Copy link" text={location.href} />
          </div>
        </div>
        {m.derivedFrom && (
          <button
            className="row"
            onClick={() => pick("media", m.derivedFrom!.media)}
          >
            <BookOpen />
            <bdi>
              {ui("Original document")}
              {m.derivedFrom.page &&
                " · " + ui("Page") + " " + m.derivedFrom.page}
            </bdi>
            <ChevronRight />
          </button>
        )}
        {m.transcription && (
          <Section title={ui("Transcription")}>
            <p dir="auto">{m.transcription}</p>
          </Section>
        )}
        {m.translation && (
          <Section title={ui("Translation")}>
            <p dir="auto">{m.translation}</p>
          </Section>
        )}
        <Provenance
          id="sharedCitation"
          status={m.status}
          refs={m.sources}
          ctx={ctx}
        />
        {relatedEvents(new Set(m.events), m)}
        <People ctx={ctx} ids={m.people} />
      </>
    );
  }
  return (
    <dialog
      aria-label={isHebrew() ? ui(kind) : kind + " details"}
      ref={ref}
      className={"detail detail-" + kind}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="surface">
        <div className="sheetbar">
          {browse ? (
            <div className="actions browseRecords">
              <button
                aria-label={ui("Previous source")}
                disabled={browse.index === 0}
                onClick={() => browse.jump(browse.index - 1)}
              >
                <ChevronLeft />
              </button>
              <span aria-live="polite">
                {browse.index + 1} {ui("of")} {browse.count}
              </span>
              <button
                aria-label={ui("Next source")}
                disabled={browse.index + 1 === browse.count}
                onClick={() => browse.jump(browse.index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          ) : back ? (
            <button type="button" onClick={back}>
              <ChevronLeft />
              {ui("Back")}
            </button>
          ) : (
            <b>{ui(kind === "person" ? "Life story" : kind)}</b>
          )}
          {add && (
            <button type="button" onClick={add}>
              <Plus />
              {ui("Add a memory")}
            </button>
          )}
          <button type="button" aria-label={ui("Close")} onClick={close}>
            <X />
          </button>
        </div>
        <div className="content story" key={kind + "/" + id}>
          {detail() || <p>{ui("This record isn’t in the current version.")}</p>}
          <Shelf title={ui("Organizations")}>
            {linked.map((o) => (
              <button key={o.id} onClick={() => pick("organization", o.id)}>
                <Building2 />
                <bdi>{o.name}</bdi>
                <small dir="auto">
                  {kind === "person"
                    ? o.connections
                        ?.filter((c) => c.person === id)
                        .map((c) => c.role)
                        .join(" · ")
                    : o.kind}
                </small>
              </button>
            ))}
          </Shelf>
        </div>
      </div>
    </dialog>
  );
}
