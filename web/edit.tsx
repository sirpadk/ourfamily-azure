// Edit mode of a person's card on the online site. The server decides what is saved at once and what
// waits for the owner, see online/changes. This file only shows it.
import { useEffect, useRef, useState } from "react";
import { FileText, Pencil, Plus } from "lucide-react";
import { isHebrew } from "./language";

export type Told = { person: string; field: string; by: string; at: number };
export type Waiting = { person: string; field: string; kind: string; value: string; asked: boolean };
export type Editing = {
  told: Told[];
  waiting: Waiting[];
  owner: boolean;
  // People whom this person changes without waiting.
  mine: Set<string>;
  // Loads the tree again after something was saved.
  reload: () => Promise<unknown>;
};
type Line = { field: string; value: string; reason?: string; documented?: boolean; hidden?: boolean };
type Card = {
  self: boolean;
  direct: boolean;
  limits: { line: number; text: number; how: number };
  partners: { id: string; name: string }[];
  fields: Line[];
};
const words: Record<string, [string, string]> = {
  edit: ["עריכה", "Edit"],
  suggest: ["הצעת שינוי", "Suggest a change"],
  done: ["סיום", "Done"],
  save: ["שמירה", "Save"],
  send: ["שליחה לבדיקה", "Send for review"],
  cancel: ["ביטול", "Cancel"],
  empty: ["לא כתוב", "Not written"],
  hidden: ["מוסתר לפי בקשתך", "Hidden as you asked"],
  hiddenOwner: ["מוסתר מהמשפחה", "Hidden from the family"],
  name: ["שם", "Name"],
  aliases: ["שמות נוספים, עם פסיק ביניהם", "Other names, with commas between"],
  born: ["תאריך לידה", "Date of birth"],
  birthplace: ["מקום לידה", "Place of birth"],
  died: ["תאריך פטירה", "Date of death"],
  deathplace: ["מקום פטירה", "Place of death"],
  job: ["מקצוע", "Occupation"],
  summary: ["סיפור חיים", "Life story"],
  how: ["איך ידוע לך? לא חובה, מופיע ליד הפרט", "How do you know? Optional, shown with the detail"],
  dateHint: ["12.3.1984, או 1984, או בערך 1984", "12.3.1984, or 1984, or c. 1984"],
  documented: ["מגובה במסמך, תיקון נשלח לבדיקה", "Backed by a document, a correction goes to review"],
  conflict: ["בן משפחה אחר כתב את זה, שינוי נשלח לבדיקה", "Another relative wrote this, a change goes to review"],
  decided: ["בעל האתר החליט על זה, שינוי נשלח לבדיקה", "The site owner decided this, a change goes to review"],
  saved: ["נשמר. המשפחה כבר רואה את זה.", "Saved. The family sees it now."],
  sent: ["נשלח. בעל האתר יבדוק את זה, ועד אז רק שניכם רואים את ההצעה.", "Sent. The site owner will check it, and until then only the two of you see it."],
  reloadFailed: ["נשמר, אבל הכרטיס לא התעדכן. צריך לרענן את הדף.", "Saved, but the card did not update. Reload the page."],
  add: ["הוספת משהו", "Add something"],
  memory: ["סיפור או זיכרון", "A story or memory"],
  child: ["ילד או ילדה", "A child"],
  partner: ["בן או בת זוג", "A partner"],
  parent: ["הורה", "A parent"],
  death: ["פטירה", "A death"],
  hide: ["להסתיר פרט עליי", "Hide something about me"],
  other: ["משהו אחר", "Something else"],
  photo: ["תמונה", "A photo"],
  which: ["מה להסתיר?", "What should be hidden?"],
  fullName: ["שם מלא", "Full name"],
  bornOptional: ["תאריך לידה, לא חובה", "Date of birth, optional"],
  secondParent: ["ההורה השני", "The other parent"],
  nobody: ["לא לציין", "Leave open"],
  memoryText: ["מה תרצו לספר?", "What would you like to tell?"],
  otherText: ["מה צריך לתקן או להוסיף?", "What should be corrected or added?"],
  unsaved: ["מה שכתבתם עוד לא נשמר. לסגור בכל זאת?", "What you typed is not saved yet. Close anyway?"],
  loading: ["טוען", "Loading"],
  told: ["נמסר מהמשפחה", "From the family"],
  waits: ["ההצעה שלך ממתינה לבדיקה", "Your suggestion is waiting for review"],
  asked: ["יש שאלה על ההצעה שלך. לתשובה", "There is a question about your suggestion. Answer it"],
  fact: ["פרט שביקשת להסתיר", "A detail you asked to hide"],
  "error-same": ["זה כבר מה שכתוב כאן.", "This is what it says already."],
  "error-empty": ["צריך לכתוב משהו.", "Write something first."],
  "error-long": ["הטקסט ארוך מדי.", "The text is too long."],
  "error-year": ["צריך שנה בת ארבע ספרות, למשל 1984.", "Include a year with four digits, such as 1984."],
  "error-slow": ["היו יותר מדי שינויים בשעה האחרונה. אפשר להמשיך מאוחר יותר.", "Too many changes in the last hour. Continue later."],
  "error-many": ["יש יותר מדי הצעות שממתינות. צריך לחכות לבדיקה.", "Too many suggestions are waiting. Wait for the review."],
  "error-quota": ["הגעת למספר השינויים המרבי לאדם אחד. אפשר לפנות לבעל האתר.", "You have reached the most changes for one person. Contact the site owner."],
  "error-other": ["משהו השתבש ושום דבר לא נשמר. מה שכתבתם נשאר כאן.", "Something went wrong and nothing was saved. What you typed is still here."],
};
const w = (key: string) => words[key][isHebrew() ? 0 : 1];
const problem = (key: string) => w(words["error-" + key] ? "error-" + key : "error-other");
const today = (at: number) =>
  new Date(at).toLocaleDateString(isHebrew() ? "he" : "en", { day: "numeric", month: "long", year: "numeric" });
async function call(path: string, body?: object) {
  let res: Response | undefined, data: any;
  try {
    res = await fetch(
      "/api/" + path,
      body && {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Family": "1" },
        body: JSON.stringify(body),
      },
    );
    data = await res.json();
  } catch {
    throw Error("other");
  }
  if (!res.ok) throw Error(data?.error || "other");
  return data;
}
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export const discard = () => confirm(w("unsaved"));
export function EditButton({ direct, onClick }: { direct: boolean; onClick: () => void }) {
  return (
    <button type="button" className="soft editCard" onClick={onClick}>
      <Pencil />
      {w(direct ? "edit" : "suggest")}
    </button>
  );
}
// On the normal card: who gave which detail, and what this person sent that still waits.
export function Given({ id, editing }: { id: string; editing: Editing }) {
  const told = editing.told.filter((t) => t.person === id),
    waiting = editing.waiting.filter((t) => t.person === id);
  if (!told.length && !waiting.length) return null;
  return (
    <ul className="given">
      {told.map((t) => (
        <li key={t.field}>
          {w(t.field).split(",")[0]}: {w("told")}, <bdi>{t.by}</bdi>, {today(t.at)}
        </li>
      ))}
      {waiting.map((t, i) => (
        <li key={"w" + i} className="waits">
          <a href="/changes/">{w(t.asked ? "asked" : "waits")}</a>
          {t.kind === "hide" ? ": " + w("fact") : t.value && ": "}
          <bdi>{t.value.length > 80 ? t.value.slice(0, 80) + "…" : t.value}</bdi>
        </li>
      ))}
    </ul>
  );
}
type Adding = "memory" | "child" | "partner" | "parent" | "death" | "hide" | "other";
export function EditPerson({
  id,
  name,
  deceased,
  editing,
  typed,
  leave,
}: {
  id: string;
  name: string;
  deceased: boolean;
  editing: Editing;
  // True while something typed is not saved, so that closing the card can ask first.
  typed: { current: boolean };
  leave: () => void;
}) {
  const [card, setCard] = useState<Card>(),
    [open, setOpen] = useState(""),
    [adding, setAdding] = useState<Adding | "menu" | "">(""),
    [said, setSaid] = useState(""),
    [error, setError] = useState("");
  const top = useRef<HTMLHeadingElement>(null);
  const load = () => call("changes/person/" + id).then(setCard);
  useEffect(() => {
    top.current?.focus();
    load().catch((e) => setError(e.message));
    return () => {
      typed.current = false;
    };
  }, [id]);
  const free = () => !typed.current || discard();
  const show = (field: string, add: typeof adding = "") => {
    if (!free()) return;
    typed.current = false;
    setSaid("");
    setOpen(field);
    setAdding(add);
  };
  const finished = async (state: string) => {
    typed.current = false;
    setOpen("");
    setAdding("");
    setSaid(w(state === "accepted" ? "saved" : "sent"));
    try {
      await Promise.all([load(), editing.reload()]);
    } catch {
      setSaid(w("reloadFailed"));
    }
  };
  const form = { id, card: card!, typed, finished, cancel: () => show("") };
  const lines = card?.fields.filter(
    (f) => !["died", "deathplace"].includes(f.field) || (!card.self && (f.value || deceased)),
  );
  return (
    <section className="editing">
      <div className="editHead">
        <h1 dir="auto" tabIndex={-1} ref={top}>
          {name}
        </h1>
        <button type="button" className="solid" onClick={() => free() && leave()}>
          {w("done")}
        </button>
      </div>
      <p role="status" className="said">
        {said}
      </p>
      {error && <p role="alert">{problem(error)}</p>}
      {!card && !error && <p>{w("loading")}</p>}
      {lines?.map((f) =>
        open === f.field ? (
          <FieldForm key={f.field} line={f} {...form} />
        ) : (
          <div className="editLine" key={f.field}>
            <div>
              <small>{w(f.field).split(",")[0]}</small>
              <p dir="auto" className={f.value ? "" : "none"}>
                {f.hidden && !editing.owner ? w("hidden") : f.value || w("empty")}
              </p>
              {f.hidden && editing.owner && <small>{w("hiddenOwner")}</small>}
              {f.documented && !editing.owner && (
                <small>
                  <FileText /> {w("documented")}
                </small>
              )}
              {card!.direct && !f.documented && (f.reason === "conflict" || f.reason === "decided") && (
                <small>{w(f.reason)}</small>
              )}
            </div>
            {(!f.hidden || editing.owner) && (
              <button
                type="button"
                className="soft"
                aria-label={w(f.reason ? "suggest" : "edit") + ": " + w(f.field).split(",")[0]}
                onClick={() => show(f.field)}
              >
                <Pencil />
              </button>
            )}
          </div>
        ),
      )}
      {card && adding !== "" && adding !== "menu" && adding !== "death" && <AddForm key={adding} what={adding} {...form} />}
      {card && adding === "death" && <FieldForm line={card.fields.find((f) => f.field === "died")!} {...form} />}
      {card && adding === "menu" && (
        <div className="addMenu">
          {(
            [
              "memory", "child", "partner", "parent",
              ...(card.self || deceased ? [] : ["death"]),
              ...(card.self ? ["hide"] : []),
              "other",
            ] as Adding[]
          ).map((a) => (
            <button type="button" className="soft" key={a} onClick={() => show("", a)}>
              {w(a)}
            </button>
          ))}
          <a className="soft" href="/pictures/">
            {w("photo")}
          </a>
        </div>
      )}
      {card && !adding && (
        <button type="button" className="soft addMore" onClick={() => show("", "menu")}>
          <Plus />
          {w("add")}
        </button>
      )}
    </section>
  );
}
type FormProps = {
  id: string;
  card: Card;
  typed: { current: boolean };
  finished: (state: string) => Promise<void>;
  cancel: () => void;
};
function Send({
  body,
  direct,
  how,
  children,
  typed,
  finished,
  cancel,
  card,
}: Omit<FormProps, "id"> & {
  body: (data: FormData) => object;
  direct: boolean;
  how?: boolean;
  children: React.ReactNode;
}) {
  const [busy, wait] = useState(false),
    [error, setError] = useState("");
  // The same key goes along when an answer got lost, so nothing is saved twice.
  const key = useRef(newKey());
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("input,textarea,select")?.focus();
  }, []);
  return (
    <form
      ref={box}
      className="editForm"
      onChange={() => {
        typed.current = true;
        key.current = newKey();
        setError("");
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        wait(true);
        setError("");
        try {
          const r = await call("changes/send", { key: key.current, how: String(data.get("how") || ""), ...body(data) });
          await finished(r.state);
        } catch (e: any) {
          setError(e.message);
          wait(false);
        }
      }}
    >
      {children}
      {how && (
        <label>
          {w("how")}
          <input name="how" dir="auto" maxLength={card.limits.how} />
        </label>
      )}
      <p role="alert">{error && problem(error)}</p>
      <div className="actions">
        <button className="solid" disabled={busy}>
          {w(direct ? "save" : "send")}
        </button>
        <button type="button" disabled={busy} onClick={cancel}>
          {w("cancel")}
        </button>
      </div>
    </form>
  );
}
function FieldForm({ line, id, ...rest }: FormProps & { line: Line }) {
  const { limits } = rest.card,
    { field, value } = line;
  const date = field === "born" || field === "died";
  return (
    <Send
      {...rest}
      how
      direct={!line.reason}
      body={(d) => ({ kind: "field", person: id, field, value: String(d.get("value")) })}
    >
      <label>
        {w(field)}
        {field === "summary" ? (
          <textarea name="value" defaultValue={value} rows={7} dir="auto" maxLength={limits.text} />
        ) : (
          <input name="value" defaultValue={value} dir="auto" maxLength={limits.line} placeholder={date ? w("dateHint") : ""} />
        )}
      </label>
      {line.reason && words[line.reason] && <small>{w(line.reason)}</small>}
    </Send>
  );
}
function AddForm({ what, id, ...rest }: FormProps & { what: Exclude<Adding, "death"> }) {
  const { limits, partners, fields, direct } = rest.card;
  if (what === "memory" || what === "other")
    return (
      <Send
        {...rest}
        direct={what === "memory" && direct}
        body={(d) => ({ kind: what, person: id, value: String(d.get("value")) })}
      >
        <label>
          {w(what + "Text")}
          <textarea name="value" rows={5} dir="auto" maxLength={limits.text} />
        </label>
      </Send>
    );
  if (what === "hide")
    return (
      <Send {...rest} direct={false} body={(d) => ({ kind: "hide", person: id, field: String(d.get("field")) })}>
        <label>
          {w("which")}
          <select name="field">
            {fields
              .filter((f) => f.field !== "name" && f.value && !f.hidden)
              .map((f) => (
                <option key={f.field} value={f.field}>
                  {w(f.field).split(",")[0]}
                </option>
              ))}
          </select>
        </label>
      </Send>
    );
  return (
    <Send
      {...rest}
      how
      direct={false}
      body={(d) => ({
        kind: "person", person: id, relation: what, value: String(d.get("value")), born: String(d.get("born")),
        other: String(d.get("other") || ""),
      })}
    >
      <b>{w(what)}</b>
      <label>
        {w("fullName")}
        <input name="value" dir="auto" maxLength={limits.line} />
      </label>
      <label>
        {w("bornOptional")}
        <input name="born" dir="auto" maxLength={100} placeholder={w("dateHint")} />
      </label>
      {what === "child" && partners.length > 0 && (
        <label>
          {w("secondParent")}
          <select name="other" defaultValue={partners.length === 1 ? partners[0].id : ""}>
            <option value="">{w("nobody")}</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </Send>
  );
}
