import { call, problem, speak, t } from "/text.js";
const forms = [...document.querySelectorAll("form")],
  done = document.getElementById("done");
let finished = "",
  wrong;
const say = (form, key) => {
  const p = form.querySelector('[role="alert"]');
  wrong = key && { form, key };
  p.hidden = !key;
  p.textContent = key ? problem(key) : "";
};
// This page owns the plain # addresses. The family site lives under /family/ and keeps its own.
const page = () => {
  const name = location.hash.slice(1);
  return forms.some((f) => f.id === name) ? name : "login";
};
function show() {
  const name = page();
  for (const f of forms) f.hidden = !!finished || f.id !== name;
  done.hidden = !finished;
  if (finished) {
    done.querySelector("h1").textContent = t(finished);
    done.querySelector("p").textContent = t(finished + "Help");
  }
  if (wrong) say(wrong.form, wrong.key);
  document.title = t(finished || name);
}
function enter() {
  // Return to the family page that asked for the sign-in.
  let next = "";
  try {
    next = sessionStorage.getItem("family.next") || "";
    sessionStorage.removeItem("family.next");
  } catch {}
  location.replace("/family/" + (next.startsWith("#") ? next : ""));
}
const send = {
  async login(v) {
    await call("login", { email: v.email, password: v.password, remember: !!v.remember });
    enter();
  },
  async request(v) {
    await call("request", { name: v.name, email: v.email, about: v.about });
    finished = "sent";
  },
  async forgot(v) {
    await call("forgot", { email: v.email });
    finished = "sent";
  },
  async code(v) {
    if (v.password !== v.again) throw Error("again");
    await call("code", { email: v.email, code: v.code, password: v.password });
    finished = "saved";
  },
};
for (const form of forms)
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    say(form, "");
    try {
      await send[form.id](Object.fromEntries(new FormData(form)));
      if (finished) form.reset();
      show();
    } catch (e) {
      say(form, e.message);
    }
    button.disabled = false;
  });
function moved() {
  finished = "";
  if (wrong) say(wrong.form, "");
  show();
}
addEventListener("hashchange", moved);
// "Back to sign in" from the plain address changes no hash.
done.querySelector("a").addEventListener("click", () => setTimeout(moved));
speak(show);
if (page() === "login")
  call("session")
    .then((s) => s.signedIn && page() === "login" && enter())
    .catch(() => {});
