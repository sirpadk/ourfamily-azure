// Copies an archive into the private container that the API reads.
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { load, types, type Archive } from "../../src/files.ts";
import { translations } from "../api/levels.ts";
import { connect } from "../api/store.ts";
import { liveKey, liveOrigin } from "./live.ts";
import { memoryFromSite } from "./changes.ts";
import { fromSite } from "./pictures.ts";
import { localSettings } from "./local-settings.ts";

type Source = Pick<Archive, "graph" | "files" | "config">;
export function prepare(a: Source, english?: Record<string, string>) {
  // Research logs always stay out.
  const { study, ...records } = a.graph;
  const graph = {
    ...records,
    // Copies of pictures that relatives added on the site. The site has its own.
    media: records.media
      .filter((m) => !fromSite.test(m.id))
      .map(({ derivedFrom, ...m }) =>
        derivedFrom && !fromSite.test(derivedFrom.media) ? { ...m, derivedFrom } : m,
      ),
    // The same for memories that relatives wrote there.
    notes: records.notes.filter((n) => !memoryFromSite.test(n.id)),
    ...(study?.organizations?.length && {
      study: { organizations: study.organizations },
    }),
  };
  const attached = graph.media
    .filter((m) =>
      Object.hasOwn(types, extname(a.files.get(m.id) || "").toLowerCase()),
    )
    .map((m) => m.id);
  return {
    attached,
    tree: {
      graph,
      attached,
      site: { ...a.config.site, contributions: false },
      mode: "host",
      ai: false,
      web: false,
      english: translations(graph, english),
    },
  };
}
type Put = (name: string, bytes: Buffer, type: string) => Promise<unknown>;
// Sends every file and then the tree, so that the tree never names a file that is not there yet.
async function send(
  a: Source,
  { attached, tree }: ReturnType<typeof prepare>,
  put: Put,
) {
  const names = new Set<string>();
  const add: Put = async (name, bytes, type) => {
    await put(name, bytes, type);
    names.add(name);
  };
  const left = [...attached];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let id = left.shift(); id; id = left.shift()) {
        const path = a.files.get(id)!,
          type = types[extname(path).toLowerCase()],
          bytes = readFileSync(path);
        await add("files/" + id, bytes, type);
        if (type.startsWith("image/"))
          await add(
            "previews/" + id,
            await sharp(bytes, { limitInputPixels: 80000000 })
              .rotate()
              .resize(720, 540, { fit: "inside", withoutEnlargement: true })
              .webp({ quality: 82 })
              .toBuffer(),
            "image/webp",
          );
      }
    }),
  );
  await add("tree.json", Buffer.from(JSON.stringify(tree)), "application/json");
  return names;
}
// Straight into the storage, for the tests and the invented family.
export async function pack(a: Source, storage: string) {
  const { archive } = connect(storage);
  // No public access level is given, so the container is private.
  await archive.createIfNotExists();
  await send(a, prepare(a), (name, bytes, type) =>
    archive
      .getBlockBlobClient("owner/" + name)
      .uploadData(bytes, { blobHTTPHeaders: { blobContentType: type } }),
  );
}
// The whole archive, through the site with the owner key. The site decides who sees what.
export async function upload(
  a: Source,
  site: { origin: string; key: string },
  english?: Record<string, string>,
) {
  const post = async (path: string, body: string | Buffer, type: string) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(site.origin + "/api/owner/archive" + path, {
        method: "POST",
        redirect: "error",
        headers: { "X-Owner-Key": site.key, "Content-Type": type },
        body: typeof body === "string" ? body : new Uint8Array(body),
      });
      if (res.ok) return res.json() as Promise<any>;
      if (attempt === 4 || res.status < 500)
        throw Error("Upload failed: the site answered " + res.status);
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  };
  const prepared = prepare(a, english);
  const names = await send(a, prepared, (name, bytes, type) =>
    post("?name=" + encodeURIComponent(name), bytes, type),
  );
  const { removed } = await post(
    "/keep",
    JSON.stringify({ names: [...names] }),
    "application/json",
  );
  return {
    people: prepared.tree.graph.people.length,
    files: prepared.attached.length,
    removed,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    root = args.find((a) => !a.startsWith("--"));
  if (!root)
    throw Error(
      "Usage: npm run online:pack -- <archive folder> [--live | --local]",
    );
  const a = load(root),
    file = join(root, "translations/en.json"),
    english = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8")).strings
      : undefined;
  if (args.includes("--live") || args.includes("--local")) {
    const local = args.includes("--local") ? localSettings() : undefined;
    const done = await upload(
      a,
      local
        ? { origin: local.SITE_ORIGIN, key: local.OWNER_KEY }
        : { origin: liveOrigin(), key: liveKey() },
      english,
    );
    console.log(
      `Uploaded: ${done.people} people, ${done.files} files. Removed ${done.removed} old files.`,
    );
  } else {
    const { attached, tree } = prepare(a, english);
    console.log(
      `${tree.graph.people.length} people and ${attached.length} files. Nothing was uploaded.`,
    );
  }
}
