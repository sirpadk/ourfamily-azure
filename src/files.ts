import { createHash } from "node:crypto";
import { z } from "zod";
import {
  openSync,
  closeSync,
  readSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  existsSync,
  writeFileSync,
  lstatSync,
  copyFileSync,
  mkdtempSync,
  renameSync,
  constants,
} from "node:fs";
import { resolve, join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  groups,
  schemas,
  merge,
  empty,
  project,
  check,
  format,
  type Graph,
} from "./graph.ts";
import { studyGroups, studySchemas, key } from "./study.ts";

export const home = fileURLToPath(new URL("..", import.meta.url));
const views = z.enum(["Tree", "Timeline", "Globe", "Sources"]);
export const settings = z.strictObject({
  version: z.literal(format),
  title: z.string().trim().min(1).max(450),
  root: key.optional(),
  site: z
    .strictObject({
      start: views.default("Tree"),
      language: z.enum(["auto", "he", "en"]).default("auto"),
      accent: z.enum(["pine", "ocean", "clay"]).default("pine"),
      contributions: z.boolean().default(true),
    })
    .default({
      start: "Tree",
      language: "auto",
      accent: "pine",
      contributions: true,
    }),
  // Read old configurations without treating their lists as consent.
  shareMedia: z.array(key).max(10000).optional(),
});
export const collections = { ...schemas, ...studySchemas };
export type Collection = keyof typeof collections;
const all = Object.keys(collections) as Collection[];
export const folder = (k: Collection) =>
  Object.hasOwn(studySchemas, k) ? "research/" + k : k;
export function write(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(
    file,
    typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
export function regular(path: string) {
  check(lstatSync(path).isFile(), "Expected a regular file at " + path);
  return path;
}
export function directory(path: string) {
  check(lstatSync(path).isDirectory(), "Expected a directory at " + path);
  return path;
}
function json(file: string) {
  const path = regular(file);
  check(lstatSync(path).size <= 6_000_000, "Oversized record " + path);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw Error("Invalid JSON in " + file);
  }
}
function safeId(id: string) {
  check(
    key.safeParse(id).success &&
      !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(id) &&
      !id.endsWith("."),
    "Choose a portable ID for " + id,
  );
}
export const types: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
};
export function load(root: string) {
  directory(root);
  const config = settings.parse(json(join(root, "family.json")));
  const data: any = {
    version: format,
    title: config.title,
    root: config.root,
    study: {},
  };
  if (existsSync(join(root, "research"))) directory(join(root, "research"));
  let size = 0;
  for (const k of all) {
    const path = join(root, folder(k));
    if (!existsSync(path)) continue;
    const list = [],
      seen = new Set<string>();
    for (const file of readdirSync(directory(path)).sort()) {
      if (file.startsWith(".")) continue;
      check(
        file.endsWith(".json"),
        "Expected one .json record per file in " +
          path +
          " (found " +
          file +
          ")",
      );
      const target = join(path, file);
      size += lstatSync(target).size;
      check(size <= 12_000_000, "Family files exceed 12 MB before compaction");
      const row = json(target);
      const r = collections[k].safeParse(row);
      if (!r.success)
        throw Error(
          folder(k) +
            "/" +
            file +
            " " +
            r.error.issues
              .map((i) => i.path.join(".") + " " + i.message)
              .join(", "),
        );
      const id = r.data.id;
      safeId(id);
      check(file === id + ".json", "Filename must match ID in " + target);
      check(
        !seen.has(id.toLowerCase()),
        "Case collision in " + path + " at " + id,
      );
      seen.add(id.toLowerCase());
      list.push(r.data);
    }
    if (list.length)
      (Object.hasOwn(studySchemas, k) ? data.study : data)[k] = list;
  }
  const graph = merge(empty(config.title), data);
  const documents = join(root, "documents");
  if (existsSync(documents)) directory(documents);
  const files = new Map<string, string>();
  for (const m of graph.media) {
    if (!m.filename) continue;
    check(
      !/[\x00-\x1f:]/.test(m.filename) && ![".", ".."].includes(m.filename),
      "Unsafe filename " + m.id,
    );
    const dir = join(documents, m.id);
    if (!existsSync(dir)) continue;
    const file = join(directory(dir), m.filename);
    if (existsSync(file)) files.set(m.id, regular(file));
  }
  return {
    config,
    graph,
    files,
    missing: graph.media.filter((m) => !files.has(m.id)).map((m) => m.id),
  };
}
export type Archive = ReturnType<typeof load>;
export function digest(path: string) {
  const hash = createHash("sha256"),
    bytes = Buffer.allocUnsafe(256 * 1024);
  const fd = openSync(regular(path), "r");
  try {
    let count;
    while ((count = readSync(fd, bytes, 0, bytes.length, null)))
      hash.update(bytes.subarray(0, count));
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}
function verified(m: Graph["media"][number], file: string) {
  const sha256 = digest(file);
  check(
    !m.sha256 || m.sha256 === sha256,
    "Checksum mismatch for media:" + m.id,
  );
  return sha256;
}
// Only fill missing hashes on explicit request or creation, never re-baseline changes.
export function verifyFiles(a: Archive, root?: string) {
  const pending = [];
  for (const m of a.graph.media) {
    const file = a.files.get(m.id);
    if (!file) continue;
    const sha256 = verified(m, file);
    if (!m.sha256) pending.push({ id: m.id, sha256 });
  }
  if (root)
    for (const { id, sha256 } of pending) {
      const file = join(root, "media", id + ".json");
      const row = json(file);
      check(!row.sha256, "Media changed during validation: " + id);
      const tmp = file + ".tmp";
      write(tmp, { ...row, sha256 });
      renameSync(tmp, file);
    }
  return pending.map((p) => p.id);
}
export function filtered(a: Archive, warnings: string[] = []) {
  const g = project(a.graph, warnings);
  const originals = new Map(a.graph.media.map((m) => [m.id, m]));
  g.media = g.media.map((m) => {
    const file = a.files.get(m.id);
    if (!file) {
      check(
        !originals.get(m.id)?.filename && !m.sha256,
        "Missing published file " + m.id,
      );
      return m;
    }
    const ext = extname(file).toLowerCase();
    check(Object.hasOwn(types, ext), "Unsupported public media " + m.id);
    return { ...m, filename: "original" + ext, sha256: verified(m, file) };
  });
  return merge(empty(g.title), g);
}
export function create(
  root: string,
  g: Graph,
  options: {
    edition?: Archive;
    fictional?: boolean;
    original?: { id: string; bytes: Uint8Array; report: unknown };
  } = {},
) {
  const dest = resolve(root);
  check(
    !existsSync(dest),
    "Choose a new folder. Refusing to overwrite " + root,
  );
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = mkdtempSync(join(dirname(dest), ".creating-"));
  const source = options.edition;
  const lines = [
    "# " + g.title,
    "",
    "## Start here",
    "",
    ...g.people
      .filter((p) => p.id === g.root)
      .map((p) => "[" + p.name + "](people/" + p.id + ".json)"),
    "",
    g.people.length +
      " people · " +
      g.events.length +
      " events · " +
      g.sources.length +
      " sources",
    "",
    source
      ? "This is a family edition. Ask the archive owner before redistributing it."
      : "Keep this page as a short, hand-written guide. The structured files contain the evidence.",
    "",
    "## Next steps",
    "",
    ...(source
      ? ["Use a branch to propose corrections, or send the author a memory."]
      : g.study?.questions?.length
        ? g.study.questions.map(
            (q) => "[" + q.question + "](research/questions/" + q.id + ".json)",
          )
        : ["Describe the most useful next check here."]),
    "",
  ];
  write(join(tmp, "OURFAMILY.md"), lines.join("\n"));
  write(
    join(tmp, "family.json"),
    settings.parse({
      title: g.title,
      version: format,
      root: g.root,
      site: source?.config.site,
    }),
  );
  for (const k of all) {
    const dir = join(tmp, folder(k));
    mkdirSync(dir, { recursive: true });
    const rows =
      (Object.hasOwn(studySchemas, k)
        ? g.study?.[k as keyof typeof g.study]
        : g[k as keyof Graph]) || [];
    for (const row of rows as { id: string }[]) {
      safeId(row.id);
      write(join(dir, row.id + ".json"), row);
    }
  }
  mkdirSync(join(tmp, "documents"));
  if (options.fictional)
    for (const m of g.media) {
      const dir = join(tmp, "documents", m.id);
      mkdirSync(dir);
      copyFileSync(
        regular(join(home, "test/fixtures", m.id + ".jpg")),
        join(dir, m.filename!),
        constants.COPYFILE_EXCL,
      );
    }
  if (source)
    for (const m of g.media) {
      if (!m.filename) continue;
      const dir = join(tmp, "documents", m.id);
      mkdirSync(dir);
      copyFileSync(
        regular(source.files.get(m.id)!),
        join(dir, m.filename!),
        constants.COPYFILE_EXCL,
      );
    }
  if (options.original) {
    const { id, bytes, report } = options.original;
    const dir = join(tmp, "documents", id);
    mkdirSync(dir);
    writeFileSync(join(dir, "original.ged"), bytes, {
      flag: "wx",
      mode: 0o600,
    });
    write(join(tmp, "import-report.json"), report);
  }
  for (const name of [
    "AGENTS.md",
    "CLAUDE.md",
    "README.md",
    "PULL_REQUEST_TEMPLATE.md",
    "ignore",
  ]) {
    const dest =
      name === "ignore"
        ? ".gitignore"
        : name === "PULL_REQUEST_TEMPLATE.md"
          ? ".github/" + name
          : name;
    write(join(tmp, dest), readFileSync(join(home, "starter", name), "utf8"));
  }
  for (const name of readdirSync(join(home, "starter")).filter((x) =>
    /^[a-z]+\.md$/.test(x),
  ))
    write(
      join(tmp, "guides", name),
      readFileSync(join(home, "starter", name), "utf8"),
    );
  write(
    join(tmp, "schema", "records.json"),
    readFileSync(join(home, "web/public/records.json"), "utf8"),
  );
  write(
    join(tmp, "schema", "study-example.json"),
    readFileSync(join(home, "test/study.json"), "utf8"),
  );
  write(
    join(tmp, "schema", "FORMAT.md"),
    readFileSync(join(home, "FORMAT.md"), "utf8"),
  );
  verifyFiles(load(tmp), tmp);
  renameSync(tmp, dest);
}
