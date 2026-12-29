import { portraitIndex, isImage } from "./catalog";
import {
  ui,
  chooseLanguage,
  initialLanguage,
  isHebrew,
  type LanguageSetting,
} from "./language";
import { createRoot } from "react-dom/client";
import { useState, useMemo, useEffect, lazy, Suspense } from "react";
import {
  Search,
  Plus,
  LogOut,
  MessageCircle,
  ArrowRight,
  Send,
  UserCheck,
} from "lucide-react";
import {
  Brand,
  Sheet,
  CopyText,
  setStaticFiles,
  type Selection,
} from "./common";
import { isPrivate, type Graph } from "../src/graph";
import { Tree } from "./tree";
import { Timeline, Find, Detail } from "./history";
import { Sources } from "./sources";
import { Loading } from "./loading";
import type { Editing, Told, Waiting } from "./edit";
import { translate } from "./translate";
import "./style.css";
import "./sources.css";
import "./reader.css";
const Globe = lazy(() => import("./globe").then((m) => ({ default: m.Globe })));
const views = ["Tree", "Timeline", "Globe", "Sources"];
const staticPage = document.querySelector<HTMLMetaElement>(
  'meta[name="family-static"]',
);
const siteRoot = new URL("./", document.baseURI);
type Data = {
  graph: Graph;
  attached: string[];
  mode: "serve" | "host" | "demo" | "static";
  site: {
    language?: LanguageSetting;
    start: string;
    accent: string;
    contributions: boolean;
  };
  english?: Record<string, string>;
  admin?: boolean;
  limited?: string[];
  pages?: boolean;
  changes?: { told: Told[]; waiting: Waiting[]; mine: string[] };
  ai: boolean;
  web: boolean;
};
type Chunk = { label: string; url?: string };
type Turn = { role: "user" | "assistant"; text: string; chunks?: Chunk[] };
const migrationPrompt = () =>
  isHebrew()
    ? "קראו את AGENTS.md ואת schema/FORMAT.md. ארגנו בתיקייה הזו את החומרים המשפחתיים שבחרתי, כולל הקבצים המקוריים, הפניות למקורות, סתירות, חיפושים קודמים והצעד הבא לכל שאלה פתוחה. שמרו על קובצי המקור, בדקו את תקינות הארכיון ותעדו מה חסר בקובץ MIGRATION.md. שמרו על פרטיות החומרים."
    : "Read AGENTS.md and schema/FORMAT.md. Organize the family materials I selected in this folder, including original files, citations, contradictions, previous searches and the next step for each open question. Preserve originals. Validate the files and document any gaps in MIGRATION.md. Keep it private.";
async function request(path: string, body?: object) {
  const r = await fetch(
    staticPage && path === "tree" ? "./tree.json" : "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Family": "1" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (r.status === 401 && r.headers.has("X-Family-Login")) {
    // The online site has its own sign-in page, which returns here afterwards.
    try {
      sessionStorage.setItem("family.next", location.hash);
    } catch {}
    location.replace("/");
    return new Promise<never>(() => {});
  }
  if (r.status === 401 && path !== "login") {
    const lang = r.headers.get("X-Family-Language");
    if (lang === "he" || lang === "en") initialLanguage("", lang);
    throw Error("locked");
  }
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Please try again.");
  return data;
}
initialLanguage();
function App() {
  const [, refresh] = useState(0);
  const language = (
    <button
      className="language"
      lang={isHebrew() ? "en" : "he"}
      dir={isHebrew() ? "ltr" : "rtl"}
      title={isHebrew() ? "Switch to English" : "מעבר לעברית"}
      onClick={() => {
        const next = isHebrew() ? "en" : "he";
        chooseLanguage(next);
        try {
          localStorage.setItem("family.language", next);
        } catch {}
        refresh((v) => v + 1);
      }}
    >
      <span className="languageFull">{isHebrew() ? "English" : "עברית"}</span>
      <span className="languageShort">{isHebrew() ? "EN" : "עב"}</span>
    </button>
  );
  const [data, set] = useState<Data>(),
    [error, err] = useState("");
  useEffect(() => {
    request("tree")
      .then((d) => {
        initialLanguage(d.graph.title, d.site.language);
        if (staticPage) setStaticFiles(d.graph);
        set(d);
      })
      .catch((e) => err(e.message));
  }, []);
  const english = useMemo(
    () => data?.english && { ...data, graph: translate(data.graph, data.english) },
    [data],
  );
  if (data)
    return (
      <Explorer
        data={(!isHebrew() && english) || data}
        language={language}
        reload={() => request("tree").then(set)}
      />
    );
  const route = location.hash.slice(1).split("/")[0];
  if (!error)
    return <Loading header view={views.includes(route) ? route : "Tree"} />;
  return (
    <main className="front entrance">
      <header>
        <Brand />
        {language}
      </header>
      {error !== "locked" ? (
        <div className="paper">
          <p role="alert">{ui(error)}</p>
          <button className="solid" onClick={() => location.reload()}>
            {ui("Try again")}
          </button>
        </div>
      ) : (
        <Unlock />
      )}
    </main>
  );
}
function Unlock() {
  const [error, err] = useState(""),
    [busy, wait] = useState(false);
  return (
    <form
      className="paper"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        try {
          await request("login", {
            password: new FormData(e.currentTarget).get("password"),
          });
          location.reload();
        } catch (e: any) {
          err(e.message);
          wait(false);
        }
      }}
    >
      <h2>{ui("Our family archive")}</h2>
      <label>
        {ui("Family password")}
        <input
          autoComplete="current-password"
          name="password"
          type="password"
          required
        />
      </label>
      <button disabled={busy} className="solid">
        {ui("Open archive")} <ArrowRight />
      </button>
      {error && <small role="alert">{ui(error)}</small>}
    </form>
  );
}
const layoutKey = "family.treeLayout:" + siteRoot.pathname;
function savedLayout() {
  try {
    if (localStorage.getItem(layoutKey) === "Tree") return "Tree";
  } catch {}
  return "Fan";
}
function Explorer({
  data,
  language,
  reload,
}: {
  data: Data;
  language: React.ReactNode;
  reload: () => Promise<unknown>;
}) {
  const { site, mode } = data,
    hebrew = isHebrew();
  // Somebody who asked not to appear has the same words for a name, in the language of the visitor.
  const g = useMemo(
    () => ({ ...data.graph, people: data.graph.people.map((p) => (isPrivate(p.id) ? { ...p, name: ui("Private person") } : p)) }),
    [data.graph, hebrew],
  );
  // Whose card does not open. Somebody who asked not to appear has no card for anybody.
  const limited = useMemo(
    () => new Set([...(data.limited || []), ...g.people.map((p) => p.id).filter(isPrivate)]),
    [data.limited, g],
  );
  // A member without details of anybody has nothing to see on the other pages.
  const pages = views.filter(
    (v) =>
      !data.limited ||
      v === "Tree" ||
      (v === "Sources" ? g.sources.length + g.media.length : g.events.length),
  );
  const [panel, open] = useState(""),
    [target, person] = useState(""),
    [draft, write] = useState(""),
    [turns, chat] = useState<Turn[]>([]);
  const read = () => {
    const [v, f, hashKind, hashId] = location.hash.slice(1).split("/");
    const [kind, id] = hashKind
      ? [hashKind, hashId]
      : staticPage
        ? location.pathname.slice(siteRoot.pathname.length).split("/")
        : [];
    const page = pages.includes(v) || v === "Fan" ? v : pages.includes(site.start) ? site.start : "Tree";
    // Tree is the section. A saved #Tree/<person> link requests the classic layout.
    const classic = v === "Tree" && !!f;
    // A fan of somebody without parents in the archive is one name on an empty page.
    const alone =
      !!data.limited &&
      !f &&
      !g.relationships.some((r) => r.kind === "parent" && r.to === g.root);
    return {
      view: !g.people.length
        ? "Sources"
        : page === "Tree" && !classic && !alone
          ? savedLayout()
          : page,
      focus: g.people.some((p) => p.id === f) ? f : g.root || "",
      history: kind && id && !(kind === "person" && limited.has(id)) ? [{ kind, id } as Selection] : [],
    };
  };
  const [shelf, setShelf] = useState<Selection[]>([]);
  const [nav, update] = useState(read);
  const { history, focus, view } = nav;
  const [layout, setLayout] = useState(savedLayout);
  const inTree = view === "Tree" || view === "Fan";
  useEffect(() => {
    if (inTree) setLayout(view);
  }, [view, inTree]);
  const selected = history.at(-1);
  const index =
    selected && view === "Sources" && history.length === 1
      ? shelf.findIndex((r) => r.kind === selected.kind && r.id === selected.id)
      : -1;
  const go = (v: string, f = focus, h: Selection[] = []) => {
    const last = h.at(-1);
    window.history.replaceState(
      null,
      "",
      staticPage
        ? new URL(
            (last ? last.kind + "/" + last.id + "/" : "") + "#" + v + "/" + f,
            siteRoot,
          ).href
        : "#" + [v, f, ...(last ? [last.kind, last.id] : [])].join("/"),
    );
    update({ view: v, focus: f, history: h });
    open("");
  };
  useEffect(() => {
    document.title = g.title;
  }, [g.title]);
  useEffect(() => {
    const hash = () => update(read());
    window.addEventListener("hashchange", hash);
    return () => window.removeEventListener("hashchange", hash);
  }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        (e.key === "/" ||
          ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) &&
        !panel &&
        !selected &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]")
        )
      ) {
        e.preventDefault();
        open("Search");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [panel, selected]);
  const contribute = (id = "", text = "") => {
    person(id);
    write(text);
    open("Add a memory");
  };
  const portraits = useMemo(
    () => portraitIndex(g, data.attached),
    [g, data.attached],
  );
  const sources = useMemo(() => new Map(g.sources.map((s) => [s.id, s])), [g]);
  const sourceImages = useMemo(() => {
    const images = new Map<string, string>(),
      attached = new Set(data.attached);
    for (const m of g.media)
      if (attached.has(m.id) && isImage(m))
        for (const ref of m.sources || [])
          if (!images.has(ref)) images.set(ref, m.id);
    return images;
  }, [g, data.attached]);
  const editing: Editing | undefined = data.changes && {
    ...data.changes,
    mine: new Set(data.changes.mine),
    owner: !!data.admin,
    reload,
  };
  const ctx = {
    g,
    portraits,
    sources,
    sourceImages,
    fid: "",
    // Without a card to open, the tree centers on the person instead.
    pick: (kind: Selection["kind"], id: string) =>
      kind === "person" && limited.has(id)
        ? go(inTree ? view : layout, id)
        : go(view, focus, [...history, { kind, id }]),
    limited,
    editing,
    focus,
    attached: data.attached,
    mode,
    layout: inTree ? view : undefined,
    onFocus: (id: string) => go(inTree ? view : layout, id),
  };
  if (!g.people.length && !g.media.length && !g.sources.length)
    return (
      <main className="front">
        <header>
          <Brand />
          {language}
        </header>
        <div className="paper begin">
          <small>{ui("Private workspace")}</small>
          <h2>{ui("Your archive is ready.")}</h2>
          <p>
            {ui(
              "Open your family folder in Codex or Claude Code. Add your notes or a few names and give your agent this prompt.",
            )}
          </p>
          <CopyText text={migrationPrompt()} label="Copy migration prompt" />
          <details>
            <summary>{ui("Read the prompt")}</summary>
            <p>{migrationPrompt()}</p>
          </details>
          <button className="solid" onClick={() => location.reload()}>
            {ui("Load my tree")} <ArrowRight />
          </button>
        </div>
      </main>
    );
  return (
    <main className="explorer" data-accent={site.accent} data-view={view}>
      <header>
        <div className="familyTitle">
          <a href="./" aria-label={ui("Home")}>
            <img src="./swallow.svg" alt="" />
          </a>
          <div>
            <strong dir="auto">{g.title}</strong>
            <small>
              {ui(
                mode === "demo"
                  ? "Fictional example"
                  : mode === "host" || mode === "static"
                    ? "Family edition"
                    : "Private preview",
              )}
            </small>
          </div>
        </div>
        <nav aria-label={ui("View")}>
          {(g.people.length ? pages : ["Sources"]).map((v) => (
            <button
              key={v}
              aria-current={
                (view === "Fan" ? "Tree" : view) === v ? "page" : undefined
              }
              onClick={() => go(v === "Tree" ? layout : v)}
            >
              {ui(v)}
            </button>
          ))}
          {data.pages &&
            ["Pictures", data.admin ? "Suggestions" : "My suggestions", "Invite", "Privacy"].map((v) => (
              <button
                key={v}
                onClick={() => location.assign("/" + (/uggestions/.test(v) ? "changes" : v.toLowerCase()) + "/")}
              >
                {ui(v)}
              </button>
            ))}
        </nav>
        <div className="topActions">
          {language}
          <button
            aria-label={ui("Search")}
            title={ui("Search")}
            onClick={() => open("Search")}
          >
            <Search />
            <span>{ui("Search")}</span>
            <kbd>/</kbd>
          </button>
          {data.ai && (
            <button
              className="soft"
              aria-label={ui("Ask the archive")}
              onClick={() => open("Ask the archive")}
            >
              <MessageCircle />
              <span>{ui("Ask")}</span>
            </button>
          )}
          {site.contributions && (
            <button
              className="soft"
              aria-label={ui("Add a memory")}
              onClick={() => contribute()}
            >
              <Plus />
              <span>{ui("Add a memory")}</span>
            </button>
          )}
          {data.admin && (
            <a
              href="/admin/"
              title={ui("Manage access")}
              aria-label={ui("Manage access")}
            >
              <UserCheck />
            </a>
          )}
          {mode === "host" && (
            <button
              title={ui("Sign out")}
              aria-label={ui("Sign out")}
              onClick={async () => {
                await request("logout");
                location.replace("/");
              }}
            >
              <LogOut />
            </button>
          )}
        </div>
      </header>
      <div className="stage" key={view}>
        {view === "Tree" || view === "Fan" ? (
          <Tree
            {...ctx}
            fan={view === "Fan"}
            switchView={(choice) => {
              try {
                localStorage.setItem(layoutKey, choice);
              } catch {}
              go(choice);
            }}
          />
        ) : view === "Timeline" ? (
          <Timeline {...ctx} />
        ) : view === "Sources" ? (
          <Sources {...ctx} onRows={setShelf} />
        ) : (
          <Suspense fallback={<Loading view="Globe" />}>
            <Globe {...ctx} />
          </Suspense>
        )}
      </div>
      {panel ? (
        <Sheet title={ui(panel)} close={() => open("")}>
          {panel === "Search" ? (
            <Find {...ctx} />
          ) : panel === "Add a memory" ? (
            <Memory g={g} id={target} draft={draft} />
          ) : (
            <Chat
              data={data}
              turns={turns}
              chat={chat}
              propose={(text) => contribute("", text)}
            />
          )}
        </Sheet>
      ) : (
        selected && (
          <Detail
            ctx={ctx}
            selected={selected}
            browse={
              index >= 0 && shelf.length > 1
                ? {
                    index,
                    count: shelf.length,
                    jump: (i: number) => go(view, focus, [shelf[i]]),
                  }
                : undefined
            }
            close={() => go(view)}
            back={
              history.length > 1
                ? () => go(view, focus, history.slice(0, -1))
                : undefined
            }
            add={
              site.contributions && selected.kind === "person"
                ? () => contribute(selected.id)
                : undefined
            }
          />
        )
      )}
    </main>
  );
}
function Memory({ g, id, draft }: { g: Graph; id: string; draft: string }) {
  const [done, set] = useState(false),
    [error, err] = useState(""),
    [sending, busy] = useState(false);
  if (done)
    return (
      <div className="content">
        <h2>{ui("Thank you.")}</h2>
        <p>{ui("Your note is in the family inbox for review.")}</p>
      </div>
    );
  return (
    <form
      className="content"
      onSubmit={async (e) => {
        e.preventDefault();
        busy(true);
        const values = Object.fromEntries(new FormData(e.currentTarget));
        if (!values.person) delete values.person;
        try {
          await request("propose", values);
          set(true);
        } catch (e: any) {
          err(e.message);
        } finally {
          busy(false);
        }
      }}
    >
      <p>
        {ui(
          "The archive owner reviews every suggestion before it goes into the tree.",
        )}
      </p>
      <label>
        {ui("Your name")}
        <input dir="auto" name="name" maxLength={90} required />
      </label>
      <label>
        {ui("Who is it about?")}
        <select name="person" defaultValue={id}>
          <option value="">{ui("The family")}</option>
          {g.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ui("Memory or correction")}
        <textarea
          dir="auto"
          name="text"
          rows={6}
          defaultValue={draft}
          maxLength={6000}
          required
        />
      </label>
      {error && <small role="alert">{ui(error)}</small>}
      <button className="solid" disabled={sending}>
        {ui("Send for review")} <Send />
      </button>
    </form>
  );
}
function Chat({
  data,
  turns,
  chat,
  propose,
}: {
  data: Data;
  turns: Turn[];
  chat: (t: Turn[]) => void;
  propose: (text: string) => void;
}) {
  const [question, ask] = useState(""),
    [web, search] = useState(false),
    [busy, wait] = useState(false),
    [error, err] = useState("");
  return (
    <div className="content">
      {turns.map((t, i) => (
        <article key={i}>
          <small>{ui(t.role === "user" ? "You" : "Archive assistant")}</small>
          <p dir="auto">
            {t.chunks
              ? t.chunks.map((c, j) =>
                  c.url ? (
                    <a
                      className="cite"
                      key={j}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {c.label}
                    </a>
                  ) : (
                    c.label
                  ),
                )
              : t.text}
          </p>
          {t.chunks && data.site.contributions && (
            <button
              className="soft"
              onClick={() =>
                propose(
                  (
                    ui("AI suggestion for review") +
                    "\n" +
                    t
                      .chunks!.map((c) =>
                        c.url ? c.label + " " + c.url : c.label,
                      )
                      .join("")
                  ).slice(0, 6000),
                )
              }
            >
              {ui("Review as a suggestion")}
            </button>
          )}
        </article>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          err("");
          try {
            const { chunks }: { chunks: Chunk[] } = await request("chat", {
              question,
              web,
              history: web
                ? []
                : turns.slice(-6).map(({ role, text }) => ({
                    role,
                    text: text.slice(0, 4000),
                  })),
            });
            chat([
              ...turns,
              { role: "user", text: question },
              {
                role: "assistant",
                text: chunks.map((c) => c.label).join(""),
                chunks,
              },
            ]);
            ask("");
            search(false);
          } catch (e: any) {
            err(e.message);
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          {ui("Your question")}
          <textarea
            dir="auto"
            rows={3}
            required
            maxLength={1000}
            placeholder={ui("What do we know about…")}
            value={question}
            onChange={(e) => ask(e.target.value)}
          />
        </label>
        {data.web && (
          <label>
            <input
              type="checkbox"
              checked={web}
              onChange={(e) => search(e.target.checked)}
            />
            {ui("Search the public web for this question")}
          </label>
        )}
        <small>
          {ui(
            web
              ? "This sends only the current question to OpenAI for web search. Leave out private details."
              : "This sends your question, recent chat and excerpts from the family edition to OpenAI. Answers can be wrong.",
          )}{" "}
          {ui("The owner pays for requests.")}
        </small>
        {error && <small role="alert">{ui(error)}</small>}
        <button disabled={busy} className="solid">
          {ui(busy ? "Checking…" : web ? "Search the web" : "Ask the archive")}
        </button>
      </form>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
