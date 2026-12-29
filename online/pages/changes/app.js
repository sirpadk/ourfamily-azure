// One page for two: a relative sees what they sent, the owner sees what waits for a decision.
// Everything shown here was typed by relatives. It is only ever set as text.
import { call, locale, speak } from "/text.js";
import { el } from "/pictures/text.js";
import { finder } from "/pictures/people.js";
import { c, say, wrong } from "/changes/text.js";
const $ = (id) => document.getElementById(id);
const main = document.querySelector("main"),
  alert = main.querySelector('[role="alert"]');
let mine = { items: [], people: [] },
  all,
  failed = "",
  said = "",
  // The open form of one card, or of the new suggestion. Its text stays through every redraw.
  form = { id: "", kind: "", text: "", person: "", key: "" };
const leave = () => location.replace("/");
const people = () => (all || mine).people;
const nameOf = (id) => {
  const p = people().find((p) => p.id === id);
  return p ? say(p.label) : id ? c("gone") : c("general");
};
const time = (at) => new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
const free = () => !form.text.trim() || confirm(c("unsaved"));
const close = () => (form = { id: "", kind: "", text: "", person: "", key: "" });
async function act(path, body) {
  failed = said = "";
  let ok = false;
  try {
    await call(path, body);
    ok = true;
  } catch (e) {
    if (e.status === 401) return leave();
    failed = e.message;
  }
  // After a refusal as well, so that the page shows what is true now.
  if (ok) close();
  await load().catch(() => {});
  show();
  if (failed) alert.scrollIntoView({ block: "nearest" });
  return ok;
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
const open = (id, kind) => {
  if (form.id === id || free()) form = { id, kind, text: "", person: "", key: "" };
  show();
  document.querySelector("[data-first]")?.focus();
};
function writing(label, send, rows = 2) {
  const f = el("form"),
    l = el("label"),
    text = el("textarea", "", { value: form.text, rows, dir: "auto", maxLength: rows > 2 ? mine.limits.text : mine.limits.how });
  text.dataset.first = "";
  text.oninput = () => {
    form.text = text.value;
    form.key = "";
  };
  l.append(el("span", c(label)), text);
  const row = el("div", "", { className: "row" }),
    go = el("button", c(form.kind === "rejected" ? "reject" : "send"), { className: "solid" });
  row.append(go, button("back", () => (close(), show())));
  f.append(l, row);
  f.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    await send(form.text);
    go.disabled = false;
  };
  return f;
}
function card(x, owner) {
  const a = el("article", "", { className: "change" }),
    head = el("div", "", { className: "from" });
  if (owner) {
    const from = el("span");
    from.append(el("bdi", x.by));
    if (x.tree) from.append(" · ", el("bdi", nameOf(x.tree)));
    head.append(from);
  } else head.append(el("span", c("state-" + x.state), { className: "state " + x.state }));
  head.append(el("time", time(x.at)));
  const what = x.kind === "field" ? c(x.field) : c("kind-" + x.kind) + (x.field ? ": " + c(x.field) : "");
  const title = el("h3");
  title.append(el("bdi", x.kind === "person" ? x.value : nameOf(x.person)), " · " + what);
  a.append(head, title);
  const values = el("div", "", { className: "values" });
  const value = (key, text, fresh) => {
    const d = el("div", "", { className: fresh ? "new" : "", dir: "auto" });
    d.append(el("small", c(key)), text);
    values.append(d);
  };
  const waits = ["waiting", "asked", "research"].includes(x.state);
  if (x.kind === "field") {
    if (owner && waits) value("now", x.current || c("nothing"));
    else if (x.before !== undefined) value("was", x.before || c("nothing"));
    value("suggested", x.value || c("remove"), true);
  } else if (x.kind === "person") {
    const tie = c(x.relation) + nameOf(x.person) + (x.other ? c("and") + nameOf(x.other) : "");
    value("suggested", [tie, x.born && c("bornAt") + x.born].filter(Boolean).join("\n"), true);
  } else if (x.kind !== "hide") value("text", x.value, true);
  if (values.children.length) a.append(values);
  if (owner && waits) {
    if (x.documented) a.append(el("span", c("documented"), { className: "flag" }));
    for (const d of x.differs) a.append(el("span", d.by + " " + c("differs") + (d.value || c("nothing")).slice(0, 300), { className: "flag", dir: "auto" }));
    if (x.private) a.append(el("span", c("known"), { className: "flag" }));
    if (x.kind === "other") a.append(el("span", c("free"), { className: "flag" }));
  }
  if (["field", "person"].includes(x.kind)) a.append(el("p", x.how ? c("how") + x.how : c("noHow"), { dir: "auto" }));
  for (const t of x.talk) a.append(el("p", (t.owner ? c("fromOwner") : c("fromSender")) + ": " + t.text, { className: "talk", dir: "auto" }));
  if (owner && !waits) a.append(el("span", c("state-" + x.state), { className: "state" }));
  const it = { id: x.id, rev: x.rev };
  if (form.id === x.id) {
    a.append(
      owner
        ? writing(form.kind === "asked" ? "question" : "note", (note) => act("owner/changes/decide", { ...it, to: form.kind, note }))
        : writing("answer", (text) => act("changes/answer", { ...it, text })),
    );
    return a;
  }
  const row = el("div", "", { className: "row" }),
    decide = (to, more) => act("owner/changes/decide", { ...it, to, ...(x.kind === "field" && { current: x.current }), ...more });
  if (owner && waits) {
    row.append(
      x.kind === "other" ? button("handled", () => decide("done"), true) : button("accept", () => (!x.private || confirm(c("sureKnown"))) && decide("accepted", x.private && { anyway: true }), true),
      button("reject", () => open(x.id, "rejected")),
    );
    if (x.state !== "asked") row.append(button("ask", () => open(x.id, "asked")));
    if (x.state !== "research") row.append(button("toResearch", () => decide("research")));
  }
  if (owner && x.redo && x.state !== "research") row.append(button("reopen", () => decide("waiting")));
  if (!owner && x.state === "asked") row.append(button("answer", () => open(x.id, "answer"), true));
  if (!owner && waits) row.append(button("withdraw", () => act("changes/withdraw", it)));
  if (x.undo) row.append(button("undo", () => confirm(c("sureUndo")) && act("changes/undo", it)));
  if (row.children.length) a.append(row);
  return a;
}
const section = (key, items, owner) => {
  const s = el("section");
  if (key) s.append(el("h2", c(key)));
  s.append(...items.map((x) => card(x, owner)));
  return s;
};
function fresh() {
  const box = $("new");
  box.replaceChildren(el("h2", c("newTitle")), el("p", c("newHelp")));
  if (form.id !== "new") return box.append(button("start", () => open("new", "new")));
  const f = writing("what", async (value) => {
    form.key ||= [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (await act("changes/send", { kind: "other", key: form.key, person: form.person, value })) {
      said = c("sent");
      show();
    }
  }, 5);
  const who = el("div", "", { className: "row" });
  who.append(el("strong", c("who") + " "), el("bdi", form.person ? nameOf(form.person) : c("nobody")));
  const pick = finder(mine.people, (p) => {
    form.person = p.id;
    form.key = "";
    show();
  });
  f.prepend(who, pick.box);
  box.append(f);
}
function show() {
  document.title = $("title").textContent = c(all ? "titleOwner" : "title");
  alert.hidden = !failed;
  alert.textContent = failed && wrong(failed);
  const lists = [];
  if (all) {
    const by = (...states) => all.items.filter((x) => states.includes(x.state)),
      waiting = by("waiting");
    $("count").textContent = said || (waiting.length ? waiting.length + c("count") : c("countNone"));
    if (waiting.length) lists.push(section("", waiting, true));
    if (by("asked").length) lists.push(section("asked", by("asked"), true));
    if (by("research").length) lists.push(section("research", by("research"), true));
    const past = by("accepted", "rejected", "done", "undone").sort((a, b) => (b.doneAt || b.at) - (a.doneAt || a.at));
    if (past.length) {
      const d = el("details", "", { open: pastOpen });
      d.ontoggle = () => (pastOpen = d.open);
      d.append(el("summary", c("past") + " (" + past.length + ")"), section("", past.slice(0, 200), true));
      lists.push(d);
    }
  } else {
    // A question comes first, because it waits for this person.
    const items = [...mine.items].sort((a, b) => (b.state === "asked") - (a.state === "asked"));
    $("count").textContent = said || (items.length ? "" : c("none"));
    lists.push(section("", items, false));
  }
  $("lists").replaceChildren(...lists);
  $("new").hidden = !!all;
  if (!all) fresh();
}
let pastOpen = false;
async function load() {
  mine = await call("changes");
  if (mine.owner) all = await call("owner/changes");
}
addEventListener("beforeunload", (e) => {
  if (form.text.trim()) e.preventDefault();
});
$("logout").onclick = async () => {
  await call("logout", {}).catch(() => {});
  leave();
};
try {
  await load();
  main.hidden = false;
  speak(show);
} catch (e) {
  if (e.status === 401) leave();
  else {
    failed = e.message;
    main.hidden = false;
    speak(show);
  }
}
