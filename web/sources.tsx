import { ui, sourceType, isHebrew } from "./language";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  Search,
  LayoutGrid,
  List,
  BookOpen,
  FileText,
  AudioLines,
  Film,
  Files,
  ImageOff,
  ArrowUpDown,
  SlidersHorizontal,
  ChevronRight,
  X,
} from "lucide-react";
import { file, type Props, type Selection, tentative } from "./common";
import {
  catalog,
  sortedRows,
  normalize,
  isImage,
  type CatalogRow,
} from "./catalog";
import { Scan } from "./loading";

function Exhibit({ row, ctx }: { row: CatalogRow; ctx: Props }) {
  const { media: m, source: s, type, title, id, year, available } = row;
  const Icon = s
    ? BookOpen
    : !available
      ? ImageOff
      : type === "Audio"
        ? AudioLines
        : type === "Video"
          ? Film
          : FileText;
  const image = m && available && isImage(m);
  return (
    <button
      type="button"
      className="exhibit"
      onClick={() => ctx.pick(m ? "media" : "source", id)}
    >
      <span className={"mount" + (s ? " manuscript" : "")}>
        {image ? (
          <Scan src={file(ctx.fid, id, true)} />
        ) : (
          <>
            <Icon />
            <span dir="auto">
              {s?.kind
                ? sourceType(s.kind)
                : ui(!available && m ? "No preview" : type)}
            </span>
          </>
        )}
      </span>
      <span className="exhibitInfo">
        <span className="catalogLine">
          {ui(type)}
          {m && !available ? " · " + ui("Unavailable") : ""}
          {m && tentative(m) ? " · " + ui(m.status || "") : ""}
          {year !== undefined && (
            <span title={ui("Earliest linked event year")}>
              {" "}
              · <bdi>{year}</bdi>
            </span>
          )}
        </span>
        <strong dir="auto">{title}</strong>
        <small dir="auto">{row.byline}</small>
      </span>
      <ChevronRight />
    </button>
  );
}
const batch = 36;
export function Sources(ctx: Props & { onRows: (rows: Selection[]) => void }) {
  const { g, attached } = ctx;
  const data = useMemo(() => catalog(g, attached), [g, attached]);
  const [section, sectionSet] = useState<"files" | "citations">(
      data.files.length ? "files" : "citations",
    ),
    [expanded, expand] = useState(false),
    [query, setQuery] = useState(""),
    [person, setPerson] = useState(""),
    [category, setCategory] = useState(""),
    [sort, setSort] = useState("new"),
    [view, switchView] = useState("grid"),
    [limit, setLimit] = useState(batch);
  const top = useRef<HTMLDivElement>(null);
  const options = useMemo(
    () => [...new Set(data.files.map((r) => r.type))].sort(),
    [data],
  );
  const all = useMemo(
    () => [...data.files, ...data.citations.filter((s) => !s.linked)],
    [data],
  );
  const locale = isHebrew() ? "he" : "en";
  const persons = useMemo(() => {
    const ids = new Set([...all, ...data.citations].flatMap((r) => r.ids));
    return g.people
      .filter((p) => ids.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [data, all, g, locale]);
  const rows = useMemo(() => {
    const terms = normalize(query.trim()).split(/\s+/);
    return sortedRows(
      data[section].filter(
        (r) =>
          (!person || r.ids.includes(person)) &&
          (!category ||
            (category === "available"
              ? r.available
              : category === "missing"
                ? r.media && !r.available
                : category === "unlinked"
                  ? r.source && !r.linked
                  : r.type === category)) &&
          terms.every((t) => r.search.includes(t)),
      ),
      sort,
      locale,
    );
  }, [section, category, query, person, sort, data, all, locale]);
  useEffect(() => {
    ctx.onRows(
      rows.map((r) => ({ kind: r.media ? "media" : "source", id: r.id })),
    );
  }, [ctx.onRows, rows]);
  const reset = () => {
    setLimit(batch);
    top.current?.scrollTo(0, 0);
  };
  const clear = () => {
    setQuery("");
    setSort("new");
    setCategory("");
    setPerson("");
    if (!data[section].length)
      sectionSet(data.files.length ? "files" : "citations");
    reset();
  };
  const filters = query || category || person || sort !== "new";
  return (
    <div className="sourcesPage" ref={top}>
      <section className="collection">
        <div className="shelfTitle">
          <h1>{ui("Sources")}</h1>
          <div className="layoutSwitch">
            {[LayoutGrid, List].map((Icon, i) => (
              <button
                key={i}
                aria-label={ui(i ? "List view" : "Grid view")}
                aria-pressed={view === (i ? "list" : "grid")}
                onClick={() => switchView(i ? "list" : "grid")}
              >
                <Icon />
              </button>
            ))}
          </div>
        </div>
        <div className="shelfBar" data-open={expanded}>
          <label className="catalogSearch">
            <Search />
            <input
              type="search"
              aria-label={ui("Search sources")}
              dir="auto"
              placeholder={ui("Search sources")}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                reset();
              }}
            />
          </label>
          <button
            className="filterToggle"
            aria-expanded={expanded}
            onClick={() => expand((v) => !v)}
          >
            <SlidersHorizontal />
            {ui("Filters")}
            {(category || person || sort !== "new") && (
              <span>
                {" "}
                · {[category, person, sort !== "new"].filter(Boolean).length}
              </span>
            )}
          </button>
          <select
            aria-label={ui("Filter by person")}
            value={person}
            onChange={(e) => {
              setPerson(e.target.value);
              reset();
            }}
          >
            <option value="">{ui("All people")}</option>
            {persons.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label={ui("Filter by type or availability")}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              reset();
            }}
          >
            <option value="">{ui("All types")}</option>
            {section !== "citations" && (
              <>
                {options.map((t) => (
                  <option key={t} value={t}>
                    {ui(t)}
                  </option>
                ))}
                <option value="available">{ui("Files on hand")}</option>
                <option value="missing">{ui("Unavailable files")}</option>
              </>
            )}
            {section !== "files" && (
              <option value="unlinked">{ui("Citations without files")}</option>
            )}
          </select>
          <label className="sortBy">
            <ArrowUpDown />
            <select
              title={ui("Sort by the earliest linked event, title or type")}
              aria-label={ui("Sort sources")}
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                reset();
              }}
            >
              <option value="new">{ui("Newest event")}</option>
              <option value="old">{ui("Oldest event")}</option>
              <option value="title">{ui("Title A–Z")}</option>
              <option value="type">{ui("Type")}</option>
            </select>
          </label>
        </div>
        <div className="subbar">
          <div className="scope">
            {(["files", "citations"] as const).map((k) => (
              <button
                key={k}
                aria-pressed={section === k}
                onClick={() => {
                  sectionSet(k);
                  setCategory("");
                  reset();
                }}
              >
                {k === "files" ? ui("Files") : ui("Citations")}
                <span>{data[k].length}</span>
              </button>
            ))}
          </div>
          {filters && (
            <button onClick={clear}>
              <X />
              {ui("Clear filters")}
            </button>
          )}
        </div>
        <div
          className={"catalogCount" + (filters ? " activeCount" : "")}
          role="status"
        >
          {rows.length} {ui(rows.length === 1 ? "result" : "results")}
        </div>
        {rows.length ? (
          <div className={"exhibits " + view}>
            {rows.slice(0, limit).map((row) => (
              <Exhibit key={row.type + ":" + row.id} row={row} ctx={ctx} />
            ))}
          </div>
        ) : (
          <div className="emptyShelf">
            <Files />
            <h2>
              {ui(
                all.length
                  ? data[section].length
                    ? "No matching sources"
                    : section === "files"
                      ? "No files yet"
                      : "No citations yet"
                  : "No sources yet",
              )}
            </h2>
            {all.length ? (
              <button className="soft" onClick={clear}>
                {ui(
                  data[section].length
                    ? "Clear filters"
                    : section === "files"
                      ? "Citations"
                      : "Files",
                )}
              </button>
            ) : (
              <p>
                {ctx.mode === "host"
                  ? ui("This edition has no shared sources.")
                  : ui(
                      "Add a citation in sources/ or a file record in media/ with its original in documents/.",
                    )}
              </p>
            )}
          </div>
        )}
        {limit < rows.length && (
          <button
            className="moreRecords soft"
            onClick={() => setLimit(limit + batch)}
          >
            {ui("Show more")} · {rows.length - limit} {ui("remaining")}
          </button>
        )}
      </section>
    </div>
  );
}
