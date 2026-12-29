import { call, locale, problem, speak, t } from "/text.js";
const main = document.querySelector("main"),
  alert = main.querySelector('[role="alert"]'),
  box = document.getElementById("tickets");
let pending = [],
  people = [],
  family = [],
  tickets = [],
  pictures = 0,
  changes = 0,
  hidden = 0,
  failed = "";
// Names come from strangers. They are only ever set as text.
const el = (tag, text, more = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, more);
const country = (code) =>
  code ? new Intl.DisplayNames([locale()], { type: "region" }).of(code) : t("nowhere");
const time = (at) =>
  new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
const button = (key, run) => {
  const b = el("button", t(key), { type: "button" });
  b.onclick = async () => {
    b.disabled = true;
    failed = "";
    try {
      await run();
      await load();
    } catch (e) {
      if (e.status === 401 || e.status === 403) return leave();
      failed = e.message;
    }
    b.disabled = false;
    show();
  };
  return b;
};
const line = (name, details, buttons) => {
  const li = el("li", ""),
    div = el("div", "");
  div.append(el("strong", name, { dir: "auto" }));
  for (const d of details) div.append(el("span", d, { dir: "auto" }));
  li.append(div, ...buttons);
  return li;
};
// Whose details this account sees. Parents and birth tell people with the same name apart.
const linkTo = (p) => {
  const select = el("select", "", { ariaLabel: t("who") + ": " + p.name });
  const taken = new Set(people.filter((x) => x.id !== p.id).map((x) => x.tree));
  select.append(
    new Option(t("notLinked"), ""),
    // Somebody who is hidden is not in the list, but the account is still linked.
    ...(p.tree && !family.some((f) => f.id === p.tree) ? [new Option(t("private"), p.tree)] : []),
    ...family
      .filter((f) => !taken.has(f.id))
      .map((f) => {
        const more = [f.born, f.parents.join(", ")].filter(Boolean).join(" · ");
        return new Option(f.name + (more ? " (" + more + ")" : ""), f.id);
      }),
  );
  select.value = p.tree;
  if (select.selectedIndex < 0) select.value = "";
  // The name comes first in its own direction, so a narrow list cuts the end.
  select.dir = /[\u0590-\u08ff]/.test(select.selectedOptions[0].text) ? "rtl" : "ltr";
  select.onchange = async () => {
    select.disabled = true;
    failed = "";
    try {
      await call("owner/link", { email: p.email, person: select.value });
      await load();
    } catch (e) {
      if (e.status === 401 || e.status === 403) return leave();
      failed = e.message;
    }
    show();
  };
  return select;
};
const fill = (id, rows) =>
  document.getElementById(id).replaceChildren(...(rows.length ? rows : [el("li", t("nobody"))]));
const one = async (path, p) => {
  const [r] = (await call(path, { items: [{ id: p.id, at: p.at }] })).results;
  if (r.error) {
    await load();
    throw Error(r.error);
  }
  return r;
};
function show() {
  alert.hidden = !failed;
  alert.textContent = failed ? problem(failed) : "";
  document.title = t("admin");
  box.hidden = !tickets.length;
  box.querySelector("div").replaceChildren(
    ...tickets.map((k) => {
      const a = el("article", ""),
        text = k.mail.body;
      const copy = el("button", t("copy"), { type: "button" });
      copy.onclick = async () => {
        await navigator.clipboard.writeText(text);
        copy.textContent = t("copied");
      };
      a.append(
        el("strong", k.name + " · " + k.email, { dir: "auto" }),
        el("strong", k.code, { dir: "ltr", className: "code" }),
        el("strong", k.mail.subject, { dir: "auto" }),
        el("pre", text, { dir: "auto" }),
        copy,
      );
      return a;
    }),
  );
  for (const [id, count] of Object.entries({ pictures, changes, hidden })) {
    const link = document.querySelector("#" + id + " a");
    link.parentElement.hidden = false;
    link.textContent = count ? t(id + "Waiting") + count : t(id + "None");
  }
  fill(
    "pending",
    pending.map((p) =>
      line(
        p.name,
        [p.email, p.about, [t(p.kind), time(p.at), country(p.country)].join(" · ")].filter(Boolean),
        [
          button("approve", async () => {
            tickets.unshift((await one("owner/approve", p)).ticket);
          }),
          button("reject", async () => {
            if (confirm(t("sureReject") + p.name + "?")) await one("owner/reject", p);
          }),
        ],
      ),
    ),
  );
  fill(
    "people",
    people.map((p) =>
      line(
        p.name,
        [
          p.email,
          ...(p.about ? [p.about] : []),
          [
            p.owner && t("isOwner"),
            t(p.active ? "isActive" : "waiting"),
            p.code !== "used" && t("code-" + p.code),
          ]
            .filter(Boolean)
            .join(" · "),
        ],
        p.owner
          ? []
          : [
              linkTo(p),
              button("fresh", async () => {
                tickets.unshift((await call("owner/code", { email: p.email })).ticket);
              }),
              button("remove", async () => {
                if (confirm(t("sureRemove") + p.name + "?"))
                  await call("owner/remove", { email: p.email });
              }),
            ],
      ),
    ),
  );
}
async function load() {
  const [a, b, c, d, e, h] = await Promise.all(
    ["owner/pending", "owner/people", "owner/tree-people", "owner/pictures", "owner/changes", "owner/hidden"].map((path) => call(path)),
  );
  family = c.items;
  pictures = d.items.filter((p) => p.state === "waiting" || p.next).length;
  changes = e.waiting;
  hidden = h.items.filter((x) => x.state === "waiting").length;
  pending = a.items;
  people = b.items;
}
const leave = () => location.replace("/");
document.getElementById("logout").onclick = async () => {
  await call("logout", {}).catch(() => {});
  leave();
};
try {
  await load();
  main.hidden = false;
  speak(show);
} catch (e) {
  if (e.status === 401 || e.status === 403) leave();
  else {
    failed = e.message;
    main.hidden = false;
    speak(show);
  }
}
