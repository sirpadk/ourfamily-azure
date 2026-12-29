// The searchable list of the people in the tree. The names and labels come ready from the server,
// which leaves out what this person may not know. So a search cannot find a hidden birth year.
import { c, el, say } from "/pictures/text.js";
const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const most = 60;
export function finder(people, chosen, first = []) {
  const box = el("div", "", { className: "finder" }),
    input = el("input", "", { type: "search", dir: "auto", autocomplete: "off", placeholder: c("search") }),
    list = el("ul"),
    note = el("p");
  input.setAttribute("aria-label", c("search"));
  note.setAttribute("role", "status");
  const show = () => {
    const wanted = plain(input.value).split(/\s+/).filter(Boolean);
    const found = people.filter((p) => {
      const text = plain(p.name + " " + (p.year || "") + " " + say(p.label));
      return wanted.every((w) => text.includes(w));
    });
    list.replaceChildren(
      ...[...(wanted.length ? [] : first), ...found.slice(0, most)].map((p) => {
        const li = el("li"),
          b = el("button", say(p.label), { type: "button", dir: "auto" });
        b.onclick = () => chosen(p);
        li.append(b);
        return li;
      }),
    );
    note.textContent = !found.length ? c("noMatch") : found.length > most ? c("more") : "";
  };
  input.oninput = show;
  input.onkeydown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list.querySelector("button")?.focus();
    }
  };
  list.onkeydown = (e) => {
    const step = { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" }[e.key];
    if (!step) return;
    e.preventDefault();
    (document.activeElement.parentElement[step]?.firstChild || input).focus();
  };
  show();
  box.append(input, list, note);
  return { box, input };
}
