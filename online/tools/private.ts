// Deletes the people from the archive on this computer whose removal the owner has approved on the site.
// Without --write it only shows what waits. The order is: --write, then online:pack, then --finish.
// There is no copy of what is deleted. Older copies elsewhere are listed, never touched.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collections, folder, load, type Collection } from "../../src/files.ts";
import { isPrivate, type Graph } from "../../src/graph.ts";
import { translations } from "../api/levels.ts";
import { isFull, mask, namesOf, scrubber, type Gone } from "../hidden/mask.ts";
import { copyChanges } from "./changes.ts";
import { liveKey, liveOrigin } from "./live.ts";
import { localSettings } from "./local-settings.ts";

type Site = { origin: string; key: string };
async function ask(site: Site, path: string, body?: object) {
  const res = await fetch(site.origin + "/api/owner/hidden" + path, {
    redirect: "error",
    headers: { "X-Owner-Key": site.key, "Content-Type": "application/json" },
    ...(body && { method: "POST", body: JSON.stringify(body) }),
  });
  if (res.ok) return res.json() as Promise<any>;
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  throw Error(error === "archive" ? "The site still has the old archive. Run online:pack first." : "The site answered " + res.status);
}
const rows = (g: Graph, k: Collection): { id: string }[] => ((g as any)[k] || (g.study as any)?.[k] || []) as { id: string }[];
const fresh = () => {
  const made = new Map<string, string>();
  return (kind: string, id: string) => {
    const at = kind + ":" + id;
    if (!made.has(at)) made.set(at, kind + "-" + randomBytes(8).toString("hex"));
    return made.get(at)!;
  };
};
// An id like "meir-1970" tells the name as well. Records that were tied to the person get a new one.
const points: Record<string, string> = { sources: "sources", source: "sources", media: "media", events: "events", place: "places", places: "places" };
function renameIds(old: Graph, g: Graph, gone: Gone, rename: (kind: string, id: string) => string) {
  const whole = [...gone.keys()].map((id) => id.toLowerCase()),
    first = new Set(whole.map((id) => id.split(/[-_.]/)[0]).filter((t) => t.length > 2)),
    moved = new Map<string, string>();
  for (const k of ["events", "media", "notes", "sources", "places"] as const) {
    const before = new Map(rows(old, k).map((r) => [r.id, JSON.stringify(r)]));
    for (const r of rows(g, k)) {
      const id = r.id.toLowerCase(),
        changed = before.get(r.id) !== JSON.stringify(r);
      if (whole.some((w) => id.includes(w)) || (changed && id.split(/[-_.]/).some((t) => first.has(t)))) moved.set(k + ":" + r.id, rename(k, r.id));
    }
  }
  if (!moved.size) return { graph: g, moved };
  const walk = (v: any, key: string): any =>
    typeof v === "string"
      ? (points[key] && moved.get(points[key] + ":" + v)) || (/^subjects?$|^object$/.test(key) && moved.has(v) ? v.split(":")[0] + ":" + moved.get(v) : v)
      : Array.isArray(v) ? v.map((x) => walk(x, key))
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]))
      : v;
  const change = (part: any) =>
    Object.fromEntries(
      Object.entries(part).map(([k, list]) => [
        k,
        Array.isArray(list) ? list.map((r) => ({ ...Object.fromEntries(Object.entries(r).map(([f, x]) => [f, walk(x, f)])), id: moved.get(k + ":" + r.id) || r.id })) : list,
      ]),
    );
  const { study, ...rest } = g;
  return { graph: { ...change(rest), ...(study && { study: change(study) }) } as unknown as Graph, moved };
}
// Text files that still have one of these names. Only their place is told.
function mentions(top: string, names: RegExp[], skip: (path: string) => boolean) {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, f.name);
      if (/^(node_modules|venv|__pycache__|\.git)$/.test(f.name) || skip(path)) continue;
      if (names.some((n) => n.test(f.name.replace(/[-_.]/g, " ")))) found.push(path);
      else if (f.isDirectory()) walk(path);
      else if (/^\.(json|md|txt|html?|py|js|ts|csv|ged|gedcom|srt|xml|log)$/i.test(extname(f.name)) && statSync(path).size < 20_000_000) {
        const text = readFileSync(path, "utf8");
        if (names.some((n) => n.test(text))) found.push(path);
      }
    }
  };
  walk(top);
  return found;
}
export async function deletePrivate(root: string, site: Site) {
  // A person whom a relative added on the site has to be in the archive before they can be replaced there.
  // Not when an earlier run stopped half way: then the names may be gone from the archive already.
  const started = (await ask(site, "")).items.some((i: any) => i.state === "deleting");
  if (!started && (await copyChanges(root, site, false)).files.length) throw Error("The site has changes that are not in the archive yet. Run online:changes with --write first.");
  const { members, names, keep } = (await ask(site, "/start", {})) as { members: { id: string; alias: string }[]; names: string[]; keep: string[] };
  const full = resolve(root),
    undo = mkdtempSync(join(tmpdir(), "family-undo-")),
    saved = new Map<string, boolean>();
  // Remembers how a file was, so that a failure changes nothing at all.
  const touch = (path: string) => {
    if (saved.has(path)) return;
    const there = existsSync(join(full, path));
    if (there) {
      mkdirSync(dirname(join(undo, path)), { recursive: true });
      copyFileSync(join(full, path), join(undo, path));
    }
    saved.set(path, there);
  };
  const put = (path: string, value: string) => {
    touch(path);
    mkdirSync(dirname(join(full, path)), { recursive: true });
    writeFileSync(join(full, path), value, { mode: 0o600 });
  };
  const remove = (path: string) => {
    touch(path);
    rmSync(join(full, path), { force: true });
  };
  let ready = false;
  try {
    const { graph: old, files } = load(root),
      known = new Set(old.people.map((p) => p.id)),
      // After an interrupted run the archive may be ready already.
      gone: Gone = new Map(members.filter((m) => known.has(m.id) || !known.has(m.alias)).map((m) => [m.id, m.alias]));
    ready = members.length > 0 && !gone.size;
    const lost = [...gone.keys()].filter((id) => !known.has(id));
    if (lost.length) throw Error(lost.length + " of the people are not in this archive.");
    const rename = fresh(),
      hidden = mask(old, gone, { names, keep: new Set(keep), rename }),
      { graph: next, moved } = renameIds(old, hidden, gone, rename);
    const count = { changed: 0, deleted: 0 };
    if (gone.size) {
      for (const k of Object.keys(collections) as Collection[]) {
        const before = new Map(rows(old, k).map((r) => [r.id, JSON.stringify(r)])),
          after = rows(next, k),
          stay = new Set(after.map((r) => r.id));
        for (const id of before.keys())
          if (!stay.has(id)) {
            remove(join(folder(k), id + ".json"));
            count.deleted++;
          }
        for (const r of after) {
          const row = (collections[k] as any).parse(r);
          if (before.get(r.id) === JSON.stringify(row)) continue;
          put(join(folder(k), r.id + ".json"), JSON.stringify(row, null, 2) + "\n");
          count.changed++;
        }
      }
      const now = new Map(next.media.map((m) => [m.id, m]));
      for (const m of old.media) {
        const id = moved.get("media:" + m.id) || m.id,
          there = files.get(m.id),
          to = now.get(id)?.filename,
          from = there && relative(full, resolve(there));
        if (!from || (id === m.id && to === m.filename)) continue;
        if (to) {
          const path = join("documents", id, to);
          touch(path);
          mkdirSync(dirname(join(full, path)), { recursive: true });
          copyFileSync(join(full, from), join(full, path));
        }
        remove(from);
        if (!readdirSync(dirname(join(full, from))).length) rmdirSync(dirname(join(full, from)));
      }
      const family = JSON.parse(readFileSync(join(full, "family.json"), "utf8"));
      if ((family.root && gone.has(family.root)) || next.title !== old.title)
        put("family.json", JSON.stringify({ ...family, title: next.title, ...(family.root && { root: gone.get(family.root) || family.root }) }, null, 2) + "\n");
      const words = join("translations", "en.json");
      if (existsSync(join(full, words))) {
        const file = JSON.parse(readFileSync(join(full, words), "utf8")),
          was = translations(old, file.strings) || {},
          is = translations(next, file.strings) || {},
          { far } = scrubber(old, gone.keys(), names);
        const strings = Object.fromEntries(
          Object.entries(file.strings as Record<string, string>).filter(([k, v]) => !(k in was && !(k in is)) && far(k) === k && far(v) === v),
        );
        put(words, JSON.stringify({ ...file, strings }, null, 2) + "\n");
      }
      load(root);
    }
    // Everything fits together, so the way back goes too.
    rmSync(undo, { recursive: true, force: true });
    const all = [...names, ...old.people.filter((p) => gone.has(p.id)).flatMap(namesOf)].filter(isFull),
      stays = new Set(next.people.filter((p) => !isPrivate(p.id)).flatMap(namesOf)),
      find = [...new Set(all)].filter((n) => !stays.has(n)).map((n) => new RegExp(n.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "iu"));
    const top = dirname(full);
    return {
      people: gone.size, ...count,
      inside: find.length ? mentions(full, find, () => false).map((p) => relative(full, p)) : [],
      copies: find.length ? mentions(top, find, (p) => p === full).map((p) => relative(top, p)) : [],
    };
  } catch (e) {
    for (const [path, there] of saved)
      if (there) {
        mkdirSync(dirname(join(full, path)), { recursive: true });
        copyFileSync(join(undo, path), join(full, path) + ".tmp");
        renameSync(join(full, path) + ".tmp", join(full, path));
      } else rmSync(join(full, path), { force: true });
    rmSync(undo, { recursive: true, force: true });
    // The names are gone from the archive already, so there is nothing to go back to.
    if (!ready) await ask(site, "/stop", {}).catch(() => {});
    throw e;
  }
}
export const finishPrivate = (site: Site) => ask(site, "/done", {}) as Promise<{ people: number }>;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    root = args.find((a) => !a.startsWith("--"));
  if (!root || !(args.includes("--live") || args.includes("--local")))
    throw Error("Usage: npm run online:private -- <archive folder> --live | --local [--write | --finish]");
  const local = args.includes("--local") ? localSettings() : undefined,
    site = local ? { origin: local.SITE_ORIGIN, key: local.OWNER_KEY } : { origin: liveOrigin(), key: liveKey() };
  // Paths can hold names that relatives typed.
  const clean = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
  if (args.includes("--finish")) console.log(`Deleted from the site for good: ${(await finishPrivate(site)).people} people.`);
  else if (args.includes("--write")) {
    const r = await deletePrivate(root, site);
    console.log(`Deleted from the archive: ${r.people} people. ${r.changed} records changed, ${r.deleted} deleted.`);
    if (r.inside.length) console.log("Files in the archive that still have the name, please check:\n" + r.inside.map(clean).join("\n"));
    if (r.copies.length) console.log("Older copies that still have the name. Nothing was deleted there:\n" + r.copies.slice(0, 100).map(clean).join("\n"));
    console.log("Next: online:pack to send the archive, then this command with --finish.");
  } else {
    const items = (await ask(site, "")).items as any[];
    for (const i of items)
      console.log(`- ${clean(i.name)}${i.children.length ? " with " + i.children.map(clean).join(", ") : ""}: ${i.state === "waiting" ? "waits for your decision" : i.state === "deleting" ? "deletion has started" : "approved, not deleted yet"}`);
    console.log(items.length ? "Nothing was changed. --write deletes the approved ones for good." : "Nobody waits to be deleted.");
  }
}
