// The owner cuts a face out of an approved picture. The picture itself is not changed.
import { call } from "/text.js";
import { c, el, wrong } from "/pictures/text.js";
import { draw, jpeg, send } from "/pictures/prepare.js";
export function cropper({ img, item, data, nameOf, saved, cancel }) {
  const W = item.width,
    H = item.height,
    most = Math.min(W, H),
    least = Math.min(48, most),
    at = { x: W / 2, y: H / 2, size: most };
  const box = el("section", "", { className: "portrait" }),
    who = el("select"),
    label = el("label"),
    stage = el("div", "", { className: "crop", tabIndex: 0 }),
    copy = el("img", "", { src: img.src, alt: "", draggable: false }),
    zoom = el("input", "", { type: "range", min: 0, max: 1, step: 0.001 }),
    near = el("label"),
    problem = el("p"),
    row = el("div", "", { className: "row" });
  who.append(...item.tags.filter((t) => !t.gone).map((t) => new Option(nameOf(t.person), t.person)));
  label.append(el("span", c("portrait")), who);
  near.append(el("span", c("zoom")), zoom);
  stage.setAttribute("role", "group");
  stage.setAttribute("aria-label", c("portraitHelp"));
  problem.setAttribute("role", "alert");
  stage.append(copy);
  const between = (v, a, b) => Math.min(b, Math.max(a, v));
  const place = () => {
    at.size = between(at.size, least, most);
    at.x = between(at.x, at.size / 2, W - at.size / 2);
    at.y = between(at.y, at.size / 2, H - at.size / 2);
    const k = 220 / at.size;
    copy.style.width = W * k + "px";
    copy.style.height = H * k + "px";
    copy.style.transform = `translate(${110 - at.x * k}px, ${110 - at.y * k}px)`;
    zoom.value = most === least ? 0 : Math.log(most / at.size) / Math.log(most / least);
  };
  const move = (dx, dy) => {
    const k = at.size / 220;
    at.x -= dx * k;
    at.y -= dy * k;
    place();
  };
  let hold;
  stage.onpointerdown = (e) => {
    stage.setPointerCapture(e.pointerId);
    hold = [e.clientX, e.clientY];
  };
  stage.onpointermove = (e) => {
    if (!hold) return;
    move(e.clientX - hold[0], e.clientY - hold[1]);
    hold = [e.clientX, e.clientY];
  };
  stage.onpointerup = stage.onpointercancel = () => (hold = undefined);
  stage.onkeydown = (e) => {
    const step = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
    if (!step) return;
    e.preventDefault();
    move(...step);
  };
  zoom.oninput = () => {
    at.size = most / Math.exp(zoom.value * Math.log(most / least));
    place();
  };
  const now = () => data.portraits?.find((r) => r.person === who.value && r.picture === item.id);
  const keep = el("button", c("savePortrait"), { type: "button", className: "solid" }),
    clear = el("button", c("clearPortrait"), { type: "button" }),
    back = el("button", c("cancel"), { type: "button" });
  const start = () => {
    const r = now(),
      t = item.tags.find((t) => t.person === who.value);
    const f = r || t;
    at.size = r ? (r.w / 100) * W : Math.max((t.w / 100) * W, (t.h / 100) * H) * 1.4;
    at.x = ((f.x + f.w / 2) / 100) * W;
    at.y = ((f.y + f.h / 2) / 100) * H;
    clear.hidden = !r;
    problem.textContent = "";
    place();
  };
  who.onchange = start;
  back.onclick = cancel;
  const run = async (work, note) => {
    keep.disabled = clear.disabled = true;
    try {
      await work();
      saved(note);
    } catch (e) {
      if (e.status === 401) return location.replace("/");
      problem.textContent = wrong(e.key || e.message);
      keep.disabled = clear.disabled = false;
    }
  };
  keep.onclick = () =>
    run(async () => {
      const side = data.limits.portraitSide,
        x = at.x - at.size / 2,
        y = at.y - at.size / 2;
      const image = await jpeg(draw(img, side, side, [x, y, at.size, at.size]), 250_000);
      const part = (v, all) => Math.max(0, Math.floor((v / all) * 1e4) / 100);
      await send("owner/pictures/portrait", {
        person: who.value,
        picture: item.id,
        x: part(x, W),
        y: part(y, H),
        w: part(at.size, W),
        h: part(at.size, H),
        image,
      });
    }, "portraitSaved");
  clear.onclick = () => run(() => call("owner/pictures/portrait/clear", { person: who.value }), "saved");
  row.append(keep, clear, back);
  box.append(label, el("p", c("portraitHelp")), stage, near, row, problem);
  start();
  return { box };
}
