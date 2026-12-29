// Copies the approved pictures of the site into the archive on this computer, with their text and names.
// The site stays in charge of them, so pack.ts never sends these copies back. Nothing is deleted here.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../../src/files.ts";
import { schemas } from "../../src/graph.ts";
import { inHebrew } from "../changes/facts.ts";
import { caption } from "../pictures/api.ts";
import { liveKey, liveOrigin } from "./live.ts";
import { localSettings } from "./local-settings.ts";

export const fromSite = /^pic-[a-f0-9]{32}$/;
const replace = (file: string, content: string | Buffer) => {
  writeFileSync(file + ".tmp", content, { flag: "wx", mode: 0o600 });
  renameSync(file + ".tmp", file);
};
export async function copyPictures(root: string, site: { origin: string; key: string }) {
  const { graph } = load(root),
    known = new Set(graph.people.map((p) => p.id));
  const get = async (path: string) => {
    const res = await fetch(site.origin + "/api/owner/pictures" + path, {
      headers: { "X-Owner-Key": site.key },
      redirect: "error",
    });
    if (!res.ok) throw Error("The site answered " + res.status);
    return res;
  };
  const { items } = (await (await get("")).json()) as { items: any[] };
  const done = { added: 0, changed: 0, same: 0, gone: [] as string[] },
    approved = items.filter((p) => p.state === "approved" && fromSite.test(p.id));
  for (const p of approved) {
    const row = schemas.media.parse({
      id: p.id,
      filename: p.id + ".jpg",
      sha256: p.sha256,
      caption: caption(p, inHebrew(graph)),
      people: p.tags.map((t: any) => t.person).filter((id: string) => known.has(id)),
      kind: "photo",
    });
    const folder = join(root, "documents", p.id),
      picture = join(folder, row.filename!),
      record = join(root, "media", p.id + ".json"),
      text = JSON.stringify(row, null, 2) + "\n";
    if (!existsSync(picture)) {
      const bytes = Buffer.from(await (await get("/file/" + p.id)).arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") !== p.sha256)
        throw Error("The picture did not arrive whole: " + p.id);
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      replace(picture, bytes);
    }
    if (!existsSync(record)) done.added++;
    else if (readFileSync(record, "utf8") !== text) done.changed++;
    else {
      done.same++;
      continue;
    }
    mkdirSync(join(root, "media"), { recursive: true });
    rmSync(record + ".tmp", { force: true });
    replace(record, text);
  }
  const now = new Set(approved.map((p) => p.id));
  done.gone = graph.media.filter((m) => fromSite.test(m.id) && !now.has(m.id)).map((m) => m.id);
  load(root);
  return done;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    root = args.find((a) => !a.startsWith("--"));
  if (!root || !(args.includes("--live") || args.includes("--local")))
    throw Error("Usage: npm run online:pictures -- <archive folder> --live | --local");
  const local = args.includes("--local") ? localSettings() : undefined;
  const r = await copyPictures(
    root,
    local ? { origin: local.SITE_ORIGIN, key: local.OWNER_KEY } : { origin: liveOrigin(), key: liveKey() },
  );
  console.log(`Pictures copied: ${r.added} new, ${r.changed} changed, ${r.same} unchanged.`);
  if (r.gone.length)
    console.log("In the archive but no longer approved on the site, nothing was deleted: " + r.gone.join(", "));
}
