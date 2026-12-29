// One picture: who is on it, its text, and for the owner the approval and the portrait.
import { call } from "/text.js";
import { c, el, say, wrong } from "/pictures/text.js";
import { finder } from "/pictures/people.js";
import { findFaces, frameAt } from "/pictures/faces.js";
import { cropper } from "/pictures/portrait.js";
const inFrame = (t, f) => {
  const x = t.x + t.w / 2,
    y = t.y + t.h / 2;
  return x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h;
};
export function openViewer(dialog, { item, data, naming, nameOf, changed, reload, leave }) {
  const stopped = new AbortController();
  let mode = naming ? "names" : "",
    faces = [],
    search = "",
    picked,
    busy = false,
    problem = "",
    note = "",
    form;
  const img = el("img", "", { src: "/api/pictures/file/" + item.id, width: item.width, height: item.height, draggable: false }),
    frames = el("div", "", { className: "frames" }),
    shot = el("div", "", { className: "shot" }),
    side = el("div", "", { className: "side" }),
    close = el("button", "×", { type: "button", className: "shut" });
  shot.style.setProperty("--ratio", item.width / item.height);
  shot.append(img, frames);
  close.onclick = leave;
  dialog.replaceChildren(close, shot, side);
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (picked) pick();
    else leave();
  };

  const button = (key, run, className = "") => {
    const b = el("button", c(key), { type: "button", className, disabled: busy });
    b.onclick = run;
    return b;
  };
  // Sends one change. The answer is the picture as this person may see it now.
  async function save(path, body, done = "") {
    if (busy) return;
    busy = true;
    problem = note = "";
    show();
    try {
      const r = await call(path, body);
      busy = false;
      if (r.closed || path === "pictures/delete") {
        changed();
        return leave();
      }
      item = r.item;
      picked = undefined;
      note = done;
      changed(item);
      return true;
    } catch (e) {
      busy = false;
      if (e.status === 401) return location.replace("/");
      problem = e.message;
      // Somebody else was faster, so the newest version is shown.
      if (e.status === 404 || e.status === 409) {
        await reload().catch(() => {});
        const now = data.items.find((p) => p.id === item.id);
        changed(now);
        if (!now) return leave();
        item = now;
        picked = undefined;
      }
    } finally {
      if (dialog.open) show();
    }
  }

  // Names
  function pick(frame) {
    picked = frame;
    problem = note = "";
    show();
    const box = side.querySelector(".naming");
    if (!frame) return;
    box?.scrollIntoView({ block: "nearest" });
    box?.querySelector("input, button")?.focus({ preventScroll: true });
  }
  const free = () => faces.filter((f) => !item.tags.some((t) => inFrame(t, f)));
  function drawFrames() {
    const on = mode === "names";
    shot.classList.toggle("naming", on);
    const one = (f, name) => {
      const b = el("button", "", { type: "button", className: "frame" + (name ? " named" : "") + (f === picked ? " picked" : "") });
      b.setAttribute("aria-label", name || c("face"));
      if (name) b.append(el("span", name, { dir: "auto" }));
      for (const [k, v] of [["left", f.x], ["top", f.y], ["width", f.w], ["height", f.h]]) b.style[k] = v + "%";
      b.onclick = (e) => {
        e.stopPropagation();
        if (on && !busy) pick(f);
      };
      return b;
    };
    const loose = picked && !item.tags.includes(picked) && !faces.includes(picked) ? [picked] : [];
    frames.replaceChildren(
      ...item.tags.map((t) => one(t, nameOf(t.person))),
      ...(on ? [...free(), ...loose].map((f) => one(f)) : []),
    );
  }
  const usual = () => {
    const known = [...faces, ...item.tags].map((f) => f.w).sort((a, b) => a - b),
      w = known.length ? known[known.length >> 1] : (Math.min(item.width, item.height) / item.width) * 16;
    return [w, (w * 1.25 * item.width) / item.height];
  };
  frames.onclick = (e) => {
    if (mode !== "names" || busy) return;
    const box = frames.getBoundingClientRect();
    pick(frameAt(((e.clientX - box.left) / box.width) * 100, ((e.clientY - box.top) / box.height) * 100, ...usual()));
  };
  async function look() {
    if (search) return;
    search = "finding";
    show();
    try {
      await img.decode();
      faces = await findFaces(img, stopped.signal);
      search = faces.length ? "found" : "noFaces";
    } catch {
      search = "noSearch";
    }
    if (!stopped.signal.aborted) {
      drawFrames();
      const help = side.querySelector(".search");
      if (help) help.textContent = searched();
    }
  }
  const searched = () => (search === "found" ? c("found") + faces.length : search && c(search));
  function namesPanel() {
    const box = el("section", "", { className: "naming" });
    if (picked && item.tags.includes(picked)) {
      const name = nameOf(picked.person),
        row = el("div", "", { className: "row" });
      row.append(
        button("untag", () => confirm(c("sureUntag") + name) && save("pictures/untag", { id: item.id, tag: picked.id }), "solid"),
        button("cancel", () => pick()),
      );
      box.append(el("h2", name, { dir: "auto" }), row);
    } else if (picked) {
      const there = new Set(item.tags.map((t) => t.person)),
        left = data.people.filter((p) => !there.has(p.id));
      const { box: list } = finder(
        left,
        (p) => save("pictures/tag", { id: item.id, person: p.id, x: picked.x, y: picked.y, w: picked.w, h: picked.h }),
        left.filter((p) => p.id === data.self),
      );
      box.append(el("h2", c("chooseName")), list, button("cancel", () => pick()));
    } else {
      const row = el("div", "", { className: "row" });
      row.append(
        button("nameDone", () => {
          mode = "";
          show();
        }, "solid"),
        button("middle", () => pick(frameAt(50, 50, ...usual()))),
      );
      const status = el("p", searched(), { className: "search" });
      status.setAttribute("role", "status");
      box.append(el("p", c("nameHelp")), status, el("p", c("opens")), row);
    }
    return box;
  }

  // Text
  function editPanel() {
    if (form) return form.box;
    const box = el("form"),
      field = (key, input) => {
        const label = el("label");
        label.append(el("span", c(key)), input);
        box.append(label);
        return input;
      };
    const from = item.next || item;
    const year = field("year", el("input", "", { value: from.year, maxLength: data.limits.year, dir: "auto" })),
      text = field("text", el("textarea", "", { value: from.text, maxLength: data.limits.text, rows: 4, dir: "auto" })),
      row = el("div", "", { className: "row" });
    const done = () => {
      form = undefined;
      mode = "";
    };
    row.append(
      el("button", c("save"), { className: "solid" }),
      button("cancel", () => {
        done();
        show();
      }),
    );
    box.append(row);
    box.onsubmit = async (e) => {
      e.preventDefault();
      const body = { id: item.id, year: year.value, text: text.value };
      if (await save("pictures/text", body)) {
        note = item.next ? "savedLater" : "saved";
        done();
        show();
      }
    };
    form = { box, dirty: () => year.value !== from.year || text.value !== from.text };
    return box;
  }

  function main() {
    const parts = [],
      words = (w) => [w.year, w.text].filter(Boolean).join("\n") || c("noText");
    if (item.state !== "approved") parts.push(el("p", c(item.state), { className: "state " + item.state }));
    parts.push(el("p", words(item), { dir: "auto", className: "words" }));
    if (item.next) {
      parts.push(el("small", c("nextText")), el("p", words(item.next), { dir: "auto", className: "words later" }));
      if (data.owner) {
        const row = el("div", "", { className: "row" }),
          answer = (accept) => () => save("owner/pictures/words", { id: item.id, at: item.next.at, accept }, "saved");
        row.append(button("acceptText", answer(true), "solid"), button("declineText", answer(false)));
        parts.push(row);
      }
    }
    const names = el("ul", "", { className: "names" });
    names.append(
      ...item.tags.map((t) => {
        const li = el("li"),
          a = el("a", nameOf(t.person), { href: "#person/" + t.person, dir: "auto" });
        li.append(a);
        return li;
      }),
    );
    parts.push(el("h2", c("names")), item.tags.length ? names : el("p", c("nobody")));
    if (data.owner && item.state !== "approved") {
      const row = el("div", "", { className: "row" }),
        decide = (to) => () => save("owner/pictures/decide", { id: item.id, rev: item.rev, to }, "saved");
      row.append(button("approve", decide("approved"), "solid"));
      if (item.state === "waiting") row.append(button("reject", decide("rejected")));
      parts.push(el("p", c(item.tags.length ? "approveHelp" : "approveNobody")), row);
    } else if (item.state === "approved" && !item.tags.length) parts.push(el("p", c("approvedNobody")));
    const row = el("div", "", { className: "row" });
    row.append(
      button("name", () => {
        mode = "names";
        problem = note = "";
        show();
        look();
      }, item.state === "waiting" && data.owner ? "" : "solid"),
    );
    if (item.mine || data.owner)
      row.append(
        button("edit", () => {
          mode = "edit";
          problem = note = "";
          show();
          form.box.querySelector("input").focus();
        }),
      );
    if (data.owner && item.state === "approved" && item.tags.some((t) => !t.gone))
      row.append(
        button("portrait", () => {
          mode = "portrait";
          problem = note = "";
          show();
        }),
      );
    if (item.mine || data.owner)
      row.append(button("remove", () => confirm(c("sureDelete")) && save("pictures/delete", { id: item.id }), "bad"));
    parts.push(row, el("small", c("by") + item.by, { dir: "auto" }));
    return parts;
  }
  let crop;
  function portraitPanel() {
    crop ||= cropper({ img, item, data, nameOf, saved: async (key) => {
      await reload().catch(() => {});
      crop = undefined;
      mode = "";
      note = key;
      show();
    }, cancel: () => {
      crop = undefined;
      mode = "";
      show();
    } });
    return crop.box;
  }
  function show() {
    close.setAttribute("aria-label", c("close"));
    img.alt = item.text || c("picture");
    drawFrames();
    side.replaceChildren(
      ...(mode === "names" ? [namesPanel()] : mode === "edit" ? [editPanel()] : mode === "portrait" ? [portraitPanel()] : main()),
    );
    if (problem) {
      const p = el("p", wrong(problem));
      p.setAttribute("role", "alert");
      side.append(p);
    } else if (note) {
      const p = el("p", c(note));
      p.setAttribute("role", "status");
      side.append(p);
    }
  }
  show();
  dialog.showModal();
  close.focus();
  if (naming) look();
  return {
    id: item.id,
    show,
    typed: () => !!form?.dirty(),
    close() {
      stopped.abort();
      dialog.close();
      dialog.replaceChildren();
    },
  };
}
