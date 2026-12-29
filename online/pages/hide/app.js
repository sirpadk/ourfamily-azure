// A relative asks here not to appear by name, and the owner decides about it on the same page.
// Names and texts come from people. They are only ever set as text.
import { call, locale, speak } from "/text.js";
import { el } from "/pictures/text.js";
import { c, wrong } from "/hide/text.js";
const $ = (id) => document.getElementById(id);
const main = document.querySelector("main"),
  alert = main.querySelector('[role="alert"]');
let mine,
  all,
  failed = "",
  close = false,
  // The open refusal, and what the owner chose for each document. Both stay through a redraw.
  refusal = { id: "", text: "" };
const chosen = new Map();
const leave = () => location.replace("/");
const time = (at) => new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
async function act(path, body) {
  failed = "";
  try {
    await call(path, body);
    refusal = { id: "", text: "" };
  } catch (e) {
    if (e.status === 401) return leave();
    failed = e.message;
  }
  await load().catch(() => {});
  show();
  if (failed) alert.scrollIntoView({ block: "nearest" });
}
const button = (key, run, solid) => {
  const b = el("button", c(key), { type: "button", className: solid ? "solid" : "" });
  b.onclick = async () => {
    b.disabled = true;
    await run();
    b.disabled = false;
  };
  return b;
};
const list = (texts) => {
  const ul = el("ul");
  ul.append(...texts.map((t) => el("li", t, { dir: "auto" })));
  return ul;
};
const choice = (name, text, on, run) => {
  const l = el("label", "", { className: "choice" }),
    i = el("input", "", { type: "radio", name, checked: on });
  i.onchange = run;
  l.append(i, el("span", text));
  return l;
};
function own() {
  const box = $("mine"),
    state = mine.visible && mine.state === "waiting" ? "visible" : mine.state;
  box.replaceChildren(el("h2", c("mine")));
  if (!mine.linked) return box.append(el("p", c("notLinked")));
  if (state) box.append(el("p", c("mine-" + state), { role: "status" }));
  if (state === "declined" && mine.note) box.append(el("p", c("reason") + mine.note, { dir: "auto" }));
  if (state === "done" || state === "deleting") return;
  if (state && state !== "declined") {
    if (mine.byOwner) return box.append(el("p", c("byOwner")));
    if (mine.children.length) box.append(el("p", c("childrenAlso")), list(mine.children));
    if (mine.close) box.append(el("p", c("closes")));
    return box.append(button("cancel", () => confirm(c("sureCancel")) && act("hidden/cancel", {})));
  }
  box.append(el("p", c(state ? "askedAgain" : "what")), list(["goes", "photos", "ties", "later"].map(c)));
  if (mine.children.length) box.append(el("p", c("childrenAlso")), list(mine.children));
  box.append(el("p", c("childrenRule")), el("p", c("honest"), { className: "warn" }));
  if (!all) {
    const f = el("fieldset", "", { className: "paper-choice" });
    f.append(
      el("legend", c("account")),
      choice("account", c("keepAccount"), !close, () => (close = false)),
      choice("account", c("closeAccount"), close, () => (close = true)),
    );
    box.append(f);
  }
  box.append(button(state ? "askAgain" : "ask", () => confirm(c("sureAsk")) && act("hidden/ask", { close: !all && close }), true));
}
function card(x) {
  const a = el("article", "", { className: "asks" });
  a.append(
    el("h3", x.name),
    el("span", c("state-" + (x.visible && x.state === "waiting" ? "visible" : x.state)), { className: "state" }),
    el("p", (x.by ? c("by") + x.by + (x.email ? " · " + x.email : "") : c("ownerDid")) + " · " + time(x.at), { dir: "auto" }),
    list([
      ...(x.children.length ? [c("children") + x.children.join(", ")] : []),
      ...x.staying.map((p) => p.name + c("why-" + p.why)),
      c("alone") + x.alone,
      c("shared") + x.shared,
      ...(x.close ? [c("closes")] : []),
    ]),
  );
  if (x.state === "deleting") return a;
  const it = { id: x.id, rev: x.rev },
    of = (d) => chosen.get(x.id + " " + d.id) || d.decision;
  if (x.papers.length && x.state === "waiting") {
    a.append(el("p", c("papers")));
    for (const d of x.papers) {
      const f = el("fieldset", "", { className: "paper-choice" }),
        pick = (to) => choice(x.id + d.id, c(to), of(d) === to, () => chosen.set(x.id + " " + d.id, to));
      f.append(el("legend", d.title, { dir: "auto" }), pick("keep"), pick("remove"));
      a.append(f);
    }
  }
  a.append(el("p", c(x.state === "waiting" ? "laterHelp" : "approvedHelp")));
  if (refusal.id === x.id) {
    const f = el("form"),
      l = el("label"),
      text = el("textarea", "", { value: refusal.text, rows: 2, maxLength: 500, dir: "auto" }),
      row = el("div", "", { className: "row" });
    text.oninput = () => (refusal.text = text.value);
    l.append(el("span", c("why")), text);
    row.append(el("button", c("send"), { className: "solid" }), button("back", () => ((refusal = { id: "", text: "" }), show())));
    f.append(l, row);
    f.onsubmit = (e) => {
      e.preventDefault();
      return act("owner/hidden/decide", { ...it, to: "declined", note: refusal.text });
    };
    a.append(f);
    return a;
  }
  const row = el("div", "", { className: "row" });
  if (x.state === "waiting")
    row.append(
      button("approve", () => {
        const by = (to) => x.papers.filter((d) => of(d) === to).map((d) => d.id),
          docs = { keep: by("keep"), remove: by("remove") };
        if (docs.keep.length + docs.remove.length < x.papers.length) {
          failed = "papers";
          show();
          return alert.scrollIntoView({ block: "nearest" });
        }
        return confirm(c("sureApprove")) && act("owner/hidden/decide", { ...it, to: "approved", ...docs });
      }, true),
    );
  row.append(
    x.by
      ? button("decline", () => {
          refusal = { id: x.id, text: "" };
          show();
          main.querySelector("textarea")?.focus();
        })
      : button("undoOwn", () => act("owner/hidden/decide", { ...it, to: "declined" })),
  );
  a.append(row);
  return a;
}
function show() {
  document.title = $("title").textContent = c("title");
  alert.hidden = !failed;
  alert.textContent = failed && wrong(failed);
  $("count").hidden = true;
  $("lists").replaceChildren(...(all ? [el("h2", c("requests")), ...(all.length ? all.map(card) : [el("p", c("none"))])] : []));
  if (mine) own();
}
async function load() {
  mine = await call("hidden");
  if (mine.owner) all = (await call("owner/hidden")).items;
}
$("logout").onclick = async () => {
  await call("logout", {}).catch(() => {});
  leave();
};
try {
  await load();
} catch (e) {
  if (e.status === 401) leave();
  failed = e.message;
}
main.hidden = false;
speak(show);
