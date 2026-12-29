// Copies the accepted changes of the site into the archive on this computer. Each one brings a source
// that names who gave it, when, and what was written before. Without --write it only shows the list.
// Nothing is deleted here, and the files that change are kept first in a folder beside the archive.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../../src/files.ts";
import { groups, schemas } from "../../src/graph.ts";
import { read, type Field } from "../changes/facts.ts";
import { latest, world } from "../changes/rules.ts";
import type { Change } from "../changes/store.ts";
import { liveKey, liveOrigin } from "./live.ts";
import { localSettings } from "./local-settings.ts";

export const memoryFromSite = /^chg-[a-f0-9]{32}$/;
export async function copyChanges(root: string, site: { origin: string; key: string }, write: boolean) {
  const { graph } = load(root);
  const res = await fetch(site.origin + "/api/owner/changes", {
    headers: { "X-Owner-Key": site.key },
    redirect: "error",
  });
  if (!res.ok) throw Error("The site answered " + res.status);
  const rows = ((await res.json()) as { items: Change[] }).items;
  const { shown } = world(graph, rows);
  const files: { path: string; text: string; old: boolean }[] = [];
  for (const kind of groups) {
    const before = new Map<string, string>((graph[kind] as { id: string }[]).map((r) => [r.id, JSON.stringify(r)]));
    for (const row of shown[kind] as { id: string }[]) {
      const clean = (schemas as any)[kind].parse(row);
      if (before.get(row.id) === JSON.stringify(row) || before.get(row.id) === JSON.stringify(clean)) continue;
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(row.id)) throw Error("Unexpected record name: " + row.id);
      files.push({ path: join(kind, row.id + ".json"), text: JSON.stringify(clean, null, 2) + "\n", old: before.has(row.id) });
    }
  }
  const name = (id: string) => shown.people.find((p) => p.id === id)?.name || id;
  const list = rows.filter(
    (c) =>
      c.state === "accepted" &&
      (c.kind === "memory" ? files.some((f) => f.path.includes(c.id))
      : c.kind === "person" ? !graph.people.some((p) => p.id === "person-" + c.id.slice(4))
      : c.kind === "field" && latest(rows, c.person, c.field) === c && read(graph, c.person, c.field as Field) === c.base && c.base !== c.value),
  );
  // Free text elsewhere can still tell the old version. Only a person can put that right.
  const mentions = list.flatMap((c) =>
    c.kind === "field" && c.before
      ? [
          ...shown.people.filter((p) => p.id === c.person && c.field !== "summary" && p.summary?.includes(c.before)).map((p) => "people/" + p.id),
          ...shown.notes.filter((n) => n.people.includes(c.person) && n.text.includes(c.before)).map((n) => "notes/" + n.id),
        ].map((where) => where + ": " + c.before)
      : [],
  );
  let kept = "";
  if (write && files.length) {
    // Checks everything together before the first file changes.
    const replaced = files.filter((f) => f.old);
    if (replaced.length) {
      const full = resolve(root);
      kept = join(dirname(full), basename(full) + "-before-" + new Date().toISOString().replace(/[:.]/g, "-"));
      for (const f of replaced) {
        mkdirSync(dirname(join(kept, f.path)), { recursive: true });
        copyFileSync(join(root, f.path), join(kept, f.path));
      }
    }
    for (const f of files) {
      const path = join(root, f.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path + ".tmp", f.text, { mode: 0o600 });
      renameSync(path + ".tmp", path);
    }
    try {
      load(root);
    } catch (e) {
      // Back to where it was: old files return, new ones go.
      for (const f of files)
        if (f.old) copyFileSync(join(kept, f.path), join(root, f.path));
        else if (existsSync(join(root, f.path)) && readFileSync(join(root, f.path), "utf8") === f.text) rmSync(join(root, f.path));
      throw e;
    }
  }
  return {
    files: files.map((f) => f.path.replaceAll("\\", "/")),
    list: list.map((c) => `${name(c.person)} · ${c.field || c.kind}: ${c.before ? c.before + " → " : ""}${c.value} (${c.by})`),
    mentions,
    kept,
    waiting: rows.filter((c) => c.state === "waiting").length,
    research: rows.filter((c) => c.state === "research").length,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    root = args.find((a) => !a.startsWith("--"));
  if (!root || !(args.includes("--live") || args.includes("--local")))
    throw Error("Usage: npm run online:changes -- <archive folder> --live | --local [--write]");
  const local = args.includes("--local") ? localSettings() : undefined;
  const r = await copyChanges(
    root,
    local ? { origin: local.SITE_ORIGIN, key: local.OWNER_KEY } : { origin: liveOrigin(), key: liveKey() },
    args.includes("--write"),
  );
  // Text typed by relatives must not steer the terminal.
  const clean = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
  for (const l of r.list) console.log("- " + clean(l).slice(0, 300));
  console.log(
    !r.files.length
      ? "The archive already holds every accepted change."
      : args.includes("--write")
        ? `Written: ${r.files.length} files.` + (r.kept ? " The older versions are in " + r.kept : "")
        : `${r.files.length} files would change. Nothing was written. Add --write to save.`,
  );
  if (r.mentions.length) console.log("Still tells the old version, please check:\n" + r.mentions.map(clean).join("\n"));
  console.log(`On the site: ${r.waiting} waiting for you, ${r.research} marked for research.`);
}
