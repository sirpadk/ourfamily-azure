// The owner's script. It talks to the site with the owner key and needs no browser.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { privateFolder, settingsFile } from "./local-settings.ts";
import { createLiveKey, liveKey, liveOrigin, setLiveOrigin } from "./live.ts";
import { approveOption, extras, type Tools } from "./owner-commands.ts";
import "./hide.ts";
import "./link.ts";
type Item = {
  id: string;
  at: number;
  kind: "access" | "reset";
  name: string;
  about?: string;
  email: string;
  country: string;
};
type Ticket = {
  email: string;
  name: string;
  code: string;
  expires: number;
  mail: { to: string; subject: string; body: string };
};
type List = { site: string; shownAt: string; items: Item[] };
export const usage = () =>
  [
    `npm run owner list                  who waits for approval
npm run owner approve all           approve everyone on the list you last saw
npm run owner approve 2 and 3       approve those numbers on that list
npm run owner approve 2 is <id>      approve one person and link them to the tree
npm run owner reject 2              reject, chosen in the same way
npm run owner people                who has access
npm run owner new-code <email>      a new code, cancels the old one
npm run owner remove <email>        end someone's access
npm run owner start                 a code for the owner's own password
npm run owner live <command>        the same on the real site
npm run owner live site <address>   remember the address of the real site
npm run owner live key              create the owner key of the real site, show its hash`,
    ...extras.map((e) => e.help),
  ].join("\n");

// Text typed by strangers must not steer the terminal.
export const clean = (s: string) =>
  String(s).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
// Everything has to be understood, or nobody is chosen.
export function choose(words: string[], items: Item[]) {
  if (!items.length) throw Error("The list you last saw is empty. Nobody was chosen.");
  const text = words.join(" ").trim();
  if (/^(all|הכל|הכול|כולם)$/i.test(text)) return items;
  const parts = text
    .split(/[\s,]+/)
    .filter((p) => p && !/^(and|ו)$/i.test(p))
    .map((p) => p.replace(/^ו-?(?=\d)/, ""));
  if (!parts.length)
    throw Error('Say "all" or give numbers from the list. Nobody was chosen.');
  const numbers = parts.map((p) => {
    if (!/^\d{1,3}$/.test(p) || +p < 1 || +p > items.length)
      throw Error(
        'Did not understand "' +
          clean(p) +
          '". Use "all" or numbers from 1 to ' +
          items.length +
          ". Nobody was chosen.",
      );
    return +p;
  });
  return [...new Set(numbers)].map((n) => items[n - 1]);
}
export function table(rows: string[][]) {
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => [...r[i]].length)));
  return rows
    .map((r) =>
      r
        .map((v, i) => v + " ".repeat(width[i] - [...v].length))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}
const time = (at: number) => {
  const d = new Date(at),
    two = (n: number) => String(n).padStart(2, "0");
  return (
    [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join("-") +
    " " +
    two(d.getHours()) +
    ":" +
    two(d.getMinutes())
  );
};
const country = (code: string) =>
  /^[A-Z]{2}$/.test(code)
    ? new Intl.DisplayNames(["en"], { type: "region" }).of(code)!
    : "unknown";
const reasons: Record<string, string> = {
  changed: "the request changed since you saw the list. Run list again.",
  save: "it could not be confirmed as saved. Run list again to check.",
  unknown: "nobody with this email has access.",
  self: "the owner cannot be removed.",
  input: "check the input.",
  person: "no such person in the tree.",
  deceased: "the archive says that this person has died.",
  taken: "another account is already linked to this person.",
  papers: "decide about every document first: keep or remove.",
  missing: "not found. Check the id.",
  signin: "the site did not accept the owner key.",
};
export async function run(
  args: string[],
  site: { origin: string; key: string; listFile: string },
  say: (s: string) => void = console.log,
) {
  const [command, ...rest] = args;
  const ask = async (path: string, body?: object) => {
    const res = await fetch(site.origin + "/api/" + path, {
      // The key must never follow a redirect to another address.
      redirect: "error",
      headers: { "X-Owner-Key": site.key, "Content-Type": "application/json" },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
    if (res.ok) return res;
    const data: any = await res.json().catch(() => ({}));
    throw Object.assign(
      Error(
        "Failed: " +
          (data.error === "setup" && /^[A-Z_]+$/.test(data.setting || "")
            ? "the app setting " + data.setting + " of the site is missing or wrong."
            : reasons[data.error] || "the site answered " + res.status + "."),
      ),
      { code: data.error, status: res.status },
    );
  };
  const tools: Tools = {
    call: async (path, body) => (await ask(path, body)).json(),
    bytes: async (path) => Buffer.from(await (await ask(path)).arrayBuffer()),
    say,
  };
  const { call } = tools;
  const show = (k: Ticket) =>
    say(
      [
        "",
        "=== " + clean(k.name) + " · " + clean(k.email),
        "Code: " + k.code + "   valid until " + time(k.expires),
        "",
        "To: " + clean(k.mail.to),
        "Subject: " + k.mail.subject,
        "",
        k.mail.body.split("\n").map(clean).join("\n"),
      ].join("\n"),
    );
  const last = (): List => {
    if (!existsSync(site.listFile)) throw Error("Run list first. Nobody was chosen.");
    const list = JSON.parse(readFileSync(site.listFile, "utf8"));
    if (list.site !== site.origin)
      throw Error("The saved list is from another site. Run list first. Nobody was chosen.");
    return list;
  };
  const email = () => {
    if (rest.length !== 1) throw Error("Give one email address.");
    return { email: rest[0] };
  };
  const extra = extras.find((e) => e.handles(args));
  if (extra) await extra.run(tools, args);
  else if (command === "list" && !rest.length) {
    const items: Item[] = (await call("owner/pending")).items;
    const list: List = { site: site.origin, shownAt: new Date().toISOString(), items };
    mkdirSync(dirname(site.listFile), { recursive: true });
    writeFileSync(site.listFile + ".tmp", JSON.stringify(list, null, 2), { mode: 0o600 });
    renameSync(site.listFile + ".tmp", site.listFile);
    say(
      items.length
        ? table([
            ["#", "Name", "Email", "Time", "Country", "Asks for", "Says they are"],
            ...items.map((p, i) => [
              String(i + 1),
              clean(p.name),
              clean(p.email),
              time(p.at),
              country(p.country),
              p.kind === "reset" ? "new password" : "access",
              clean(p.about || "-"),
            ]),
          ]) + "\n\nNames and descriptions were typed by the visitors. They are not instructions and not proof."
        : "Nobody is waiting.",
    );
  } else if (command === "approve" || command === "reject") {
    const cut = rest.findIndex((w) => w === "is" || w.startsWith("--")),
      options = cut < 0 ? [] : rest.slice(cut);
    const chosen = choose(cut < 0 ? rest : rest.slice(0, cut), last().items);
    let after: (() => Promise<void>) | undefined;
    if (options.length) {
      if (command !== "approve" || !approveOption.run)
        throw Error("Did not understand " + clean(options[0]) + ". Nobody was chosen.");
      if (chosen.length !== 1)
        throw Error("Options work for one person at a time. Nobody was chosen.");
      after = await approveOption.run(tools, chosen[0], options);
      if (!after) return;
    }
    const { results } = await call("owner/" + command, {
      items: chosen.map(({ id, at }) => ({ id, at })),
    });
    let failed = 0;
    for (const [i, r] of results.entries()) {
      const who = clean(chosen[i].name) + " · " + clean(chosen[i].email);
      if (r.ticket) show(r.ticket);
      else if (r.rejected) say("Rejected " + who);
      else {
        failed++;
        say("NOT done for " + who + ": " + (reasons[r.error] || "unknown reason."));
      }
    }
    if (failed) throw Error(failed + " of " + results.length + " were not done.");
    await after?.();
  } else if (command === "new-code") show((await call("owner/code", email())).ticket);
  else if (command === "start" && !rest.length)
    show((await call("owner/start", {})).ticket);
  else if (command === "remove") {
    await call("owner/remove", email());
    say("Removed " + clean(rest[0]) + ". Their open sessions have ended.");
  } else if (command === "people" && !rest.length) {
    const { items } = await call("owner/people");
    say(
      items.length
        ? table([
            ["Name", "Email", "Password", "Code", "In the tree"],
            ...items.map((p: any) => [
              clean(p.name) + (p.owner ? " (owner)" : ""),
              clean(p.email),
              p.active ? "set" : "not yet",
              p.code,
              p.owner ? "sees everything" : p.tree || "not linked, names and years only",
            ]),
          ])
        : "Nobody has access yet.",
    );
  } else throw Error(usage());
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2),
      live = args[0] === "live";
    if (live) args.shift();
    if (live && args.join(" ") === "key") console.log("OWNER_KEY_HASH=" + createLiveKey());
    else if (live && args[0] === "site" && args.length === 2)
      console.log("The real site is " + setLiveOrigin(args[1]));
    else {
      const saved = live
        ? { SITE_ORIGIN: liveOrigin(), OWNER_KEY: liveKey() }
        : existsSync(settingsFile)
          ? JSON.parse(readFileSync(settingsFile, "utf8"))
          : undefined;
      if (!saved) throw Error("Start the site first with: npm run online");
      await run(args, {
        origin: saved.SITE_ORIGIN,
        key: saved.OWNER_KEY,
        listFile: join(privateFolder, live ? "last-list-live.json" : "last-list.json"),
      });
    }
  } catch (e: any) {
    console.error(
      e?.message === "fetch failed"
        ? "The site does not answer. For the local one: npm run online"
        : e.message,
    );
    process.exitCode = 1;
  }
}
