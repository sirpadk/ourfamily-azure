import { call, speak } from "/text.js";
import { c, el, fill, say, wrong } from "/pictures/text.js";
import { finder } from "/pictures/people.js";
import { prepare, send } from "/pictures/prepare.js";
import { openViewer } from "/pictures/viewer.js";
const $ = (id) => document.getElementById(id);
const main = document.querySelector("main"),
  alert = main.querySelector('[role="alert"]');
let data = { items: [], people: [] },
  queue = [],
  sending = false,
  viewer,
  failed = "";
const leave = () => {
  try {
    sessionStorage.removeItem("family.next");
  } catch {}
  location.replace("/");
};
const nameOf = (id) => {
  const p = data.people.find((p) => p.id === id);
  return p ? say(p.label) : c("gone");
};
const place = () => {
  const [kind, id] = location.hash.slice(1).split("/");
  return { picture: kind.startsWith("pic-") ? kind : "", person: kind === "person" ? id || "" : "" };
};

// Gallery
function gallery() {
  const { person } = place();
  const items = data.items.filter((p) => !person || p.tags.some((t) => t.person === person));
  // The owner sees first what waits for him.
  const waits = (p) => data.owner && (p.state === "waiting" || !!p.next);
  items.sort((a, b) => waits(b) - waits(a));
  $("empty").hidden = items.length > 0;
  $("gallery").replaceChildren(
    ...items.map((p) => {
      const li = el("li"),
        a = el("a", "", { href: "#" + p.id }),
        img = el("img", "", { src: "/api/pictures/thumb/" + p.id, alt: "", loading: "lazy", width: p.width, height: p.height });
      const names = p.tags.map((t) => nameOf(t.person)).join(", ");
      const title = [p.year, p.text.split("\n")[0]].filter(Boolean).join(" · ") || names;
      a.append(img, el("span", title || c("picture"), { dir: "auto", className: "about" }));
      if (p.state !== "approved") a.append(el("span", c(p.state), { className: "state " + p.state }));
      else if (p.next) a.append(el("span", c("waiting"), { className: "state waiting" }));
      li.append(a);
      return li;
    }),
  );
}
let filterOpen = false;
function filter() {
  const { person } = place(),
    box = $("filter");
  const used = new Set(data.items.flatMap((p) => p.tags.map((t) => t.person)));
  const toggle = el("button", c("person") + ": " + (person ? nameOf(person) : c("everyone")), { type: "button", dir: "auto" });
  toggle.setAttribute("aria-expanded", filterOpen);
  toggle.onclick = () => {
    filterOpen = !filterOpen;
    filter();
    if (filterOpen) box.querySelector("input").focus();
  };
  box.replaceChildren(toggle);
  if (person) {
    const all = el("button", c("everyone"), { type: "button" });
    all.onclick = () => (location.hash = "");
    box.append(all);
  }
  if (filterOpen)
    box.append(
      finder(data.people.filter((p) => used.has(p.id)), (p) => {
        filterOpen = false;
        location.hash = "person/" + p.id;
      }).box,
    );
}

// Uploads. Each card keeps its picture and its text until the server says that it saved them.
function card(file) {
  const q = { file, state: "ready", key: [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("") };
  const box = el("article", "", { className: "upload" }),
    img = el("img", "", { alt: "" }),
    form = el("div", "", { className: "fields" });
  const field = (key, input) => {
    const label = el("label");
    label.append(el("span", "", {}), input);
    label.firstChild.dataset.c = key;
    form.append(label);
    return input;
  };
  q.year = field("year", el("input", "", { maxLength: data.limits.year, dir: "auto" }));
  q.text = field("text", el("textarea", "", { maxLength: data.limits.text, rows: 2, dir: "auto" }));
  const bar = el("progress", "", { max: 1, value: 0 }),
    status = el("p"),
    buttons = el("div", "", { className: "row" });
  status.setAttribute("role", "status");
  form.append(el("small", file.name, { dir: "auto" }), bar, status, buttons);
  box.append(img, form);
  const url = URL.createObjectURL(file);
  img.src = url;
  // A HEIC file has no preview in most browsers, until it is converted.
  img.onerror = () => img.remove();
  let small = "";
  q.preview = (blob) => {
    if (img.isConnected && img.naturalWidth) return;
    small = URL.createObjectURL(blob);
    img.src = small;
    box.prepend(img);
  };
  q.box = box;
  q.forget = () => {
    URL.revokeObjectURL(url);
    if (small) URL.revokeObjectURL(small);
    box.remove();
    queue = queue.filter((x) => x !== q);
    controls();
  };
  q.show = () => {
    const busy = ["preparing", "converting", "sending", "checking"].includes(q.state);
    q.year.disabled = q.text.disabled = busy || q.state === "sent";
    bar.hidden = !busy;
    if (q.state === "sending") bar.value = q.part;
    else bar.removeAttribute("value");
    q.year.placeholder = c("yearHint");
    status.className = q.error ? "bad" : "";
    status.textContent = q.error
      ? wrong(q.error)
      : q.state === "sending"
        ? c("sending") + " " + Math.round(q.part * 100) + "%"
        : q.state === "ready"
          ? ""
          : c(q.state);
    buttons.replaceChildren();
    if (busy) return;
    const button = (key, run, solid) => {
      const b = el("button", c(key), { type: "button", className: solid ? "solid" : "" });
      b.onclick = run;
      buttons.append(b);
    };
    if (q.state === "sent") {
      button("name", () => {
        const { id } = q.item;
        q.forget();
        naming = id;
        location.hash = id;
      }, true);
      button("close", q.forget);
    } else {
      button(q.error ? "again" : "send", () => upload([q]), true);
      button("drop", q.forget);
    }
  };
  q.show();
  return q;
}
let naming = "";
async function upload(cards) {
  for (const q of cards) if (q.state === "ready") q.state = "queued";
  if (sending) return;
  sending = true;
  for (let q; (q = queue.find((q) => q.state === "queued")); ) {
    q.error = "";
    try {
      q.state = "preparing";
      q.show();
      controls();
      q.ready ||= await prepare(q.file, data.limits, () => {
        q.state = "converting";
        q.show();
      });
      q.preview(q.ready.thumb);
      q.state = "sending";
      q.part = 0;
      q.show();
      const { item } = await send(
        "pictures/upload",
        { key: q.key, year: q.year.value, text: q.text.value, file: q.ready.file, thumb: q.ready.thumb },
        (part) => {
          q.part = part;
          if (part === 1) q.state = "checking";
          q.show();
        },
      );
      q.state = "sent";
      q.item = item;
      delete q.ready;
      data.items = [item, ...data.items.filter((p) => p.id !== item.id)];
      gallery();
    } catch (e) {
      if (e.status === 401) failed = "signin";
      q.state = "ready";
      q.error = e.key || "other";
    }
    q.show();
  }
  sending = false;
  controls();
}
const controls = () => {
  $("sendAll").hidden = sending || queue.filter((q) => q.state === "ready").length < 2;
};
$("sendAll").onclick = () => upload(queue);
function take(files) {
  for (const file of files) {
    const q = card(file);
    queue.push(q);
    $("queue").append(q.box);
  }
  fill($("queue"));
  controls();
}
$("files").onchange = (e) => {
  take(e.target.files);
  e.target.value = "";
};
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  if (!main.hidden && !$("viewer").open) take(e.dataTransfer.files);
});
addEventListener("beforeunload", (e) => {
  if (queue.some((q) => q.state !== "sent") || viewer?.typed()) e.preventDefault();
});

function show() {
  fill();
  document.title = c("title");
  document.querySelector("#viewer").setAttribute("aria-label", c("picture"));
  alert.hidden = !failed;
  alert.textContent = failed && wrong(failed);
  for (const q of queue) q.show();
  filter();
  gallery();
  viewer?.show();
}
function route() {
  const { picture } = place();
  if (viewer && viewer.id !== picture) {
    viewer.close();
    viewer = undefined;
  }
  if (picture && !viewer) {
    const item = data.items.find((p) => p.id === picture);
    if (item) {
      failed = "";
      viewer = openViewer($("viewer"), {
        item,
        data,
        naming: naming === picture,
        nameOf,
        changed(next) {
          data.items = next ? data.items.map((p) => (p.id === next.id ? next : p)) : data.items.filter((p) => p.id !== picture);
          filter();
          gallery();
        },
        reload: load,
        // Back to the list or the person that the picture was opened from.
        leave: () => (location.hash = from),
      });
    } else failed = "missing";
    naming = "";
  }
  if (!picture) from = location.hash.slice(1);
  show();
}
let from = "";
async function load() {
  Object.assign(data, await call("pictures"));
}
addEventListener("hashchange", route);
$("logout").onclick = async () => {
  await call("logout", {}).catch(() => {});
  leave();
};
try {
  await load();
  main.hidden = false;
  speak(route);
} catch (e) {
  if (e.status === 401) leave();
  else {
    failed = e.message;
    main.hidden = false;
    document.querySelector(".adding").hidden = true;
    speak(show);
  }
}
