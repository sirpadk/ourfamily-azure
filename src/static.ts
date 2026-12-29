import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { check, counts } from "./graph.ts";
import { digest, filtered, home, load, regular, write } from "./files.ts";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Static output never shares a directory with the server's viewer assets.
export async function buildSite(
  root: string,
  dest: string,
  siteUrl?: string,
  redirectsFile?: string,
) {
  dest = resolve(dest);
  check(
    !existsSync(dest),
    "Choose a fresh output folder. Refusing to overwrite " + dest,
  );
  const base = siteUrl ? new URL(siteUrl.replace(/\/?$/, "/")) : undefined;
  if (base)
    check(
      /^https?:$/.test(base.protocol) &&
        !base.username &&
        !base.password &&
        !base.search &&
        !base.hash,
      "Use a public HTTP(S) site URL without credentials, query or fragment.",
    );
  const archive = load(root),
    warnings: string[] = [];
  const graph = filtered(archive, warnings);
  for (const message of warnings) console.warn(message);
  check(
    graph.people.length,
    "No published people. Review the archive and set published to true on selected records.",
  );
  const dist = join(home, "dist");
  const page = readFileSync(join(dist, "index.html"), "utf8");
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = mkdtempSync(join(dirname(dest), ".building-"));
  try {
    for (const asset of [
      "assets",
      "crossing.png",
      "swallow.svg",
      "oak.svg",
      "notices.txt",
    ])
      cpSync(join(dist, asset), join(tmp, asset), { recursive: true });
    const attached: string[] = [];
    for (const m of graph.media) {
      if (!m.filename) continue;
      const dir = join(tmp, "files", m.id),
        target = join(dir, m.filename);
      mkdirSync(dir, { recursive: true });
      copyFileSync(archive.files.get(m.id)!, target);
      check(digest(target) === m.sha256, "Media changed during build: " + m.id);
      attached.push(m.id);
      if (/\.(png|jpe?g|webp)$/.test(m.filename)) {
        const { default: sharp } = await import("sharp");
        await sharp(target, { limitInputPixels: 80000000 })
          .rotate()
          .resize(720, 540, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82 })
          .toFile(join(dir, "preview.webp"));
      }
    }
    write(join(tmp, "tree.json"), {
      graph,
      attached,
      site: { ...archive.config.site, contributions: false },
      mode: "static",
      ai: false,
      web: false,
    });
    const routes = new Set<string>();
    const render = (kind = "", id = "", name = graph.title) => {
      const path = id ? kind + "/" + id + "/" : "";
      routes.add(path);
      const title = escape(
        (id ? name.slice(0, 120) + " · " : "") + graph.title,
      );
      const tags = [
        "<title>" + title + "</title>",
        '<meta property="og:title" content="' + title + '">',
        '<meta property="og:type" content="website">',
        ...(base
          ? [
              '<meta property="og:url" content="' +
                escape(new URL(path, base).href) +
                '">',
              '<meta property="og:image" content="' +
                escape(new URL("crossing.png", base).href) +
                '">',
            ]
          : []),
      ];
      const html = page
        .replace(
          "<head>",
          () =>
            '<head><base href="' +
            (id ? "../../" : "./") +
            '"><meta name="family-static" content="' +
            path +
            '">',
        )
        .replace(/<title>.*?<\/title>/, () => tags.join("\n"));
      write(join(tmp, path, "index.html"), html);
    };
    render();
    for (const p of graph.people) render("person", p.id, p.name);
    for (const p of graph.places) render("place", p.id, p.name);
    for (const e of graph.events) render("event", e.id, e.text);
    for (const m of graph.media) render("media", m.id, m.caption);
    for (const s of graph.sources) render("source", s.id, s.title);
    for (const o of graph.study?.organizations || [])
      render("organization", o.id, o.name);
    if (redirectsFile) {
      const aliases = JSON.parse(readFileSync(regular(redirectsFile), "utf8"));
      check(
        aliases && typeof aliases === "object" && !Array.isArray(aliases),
        "Expected a map of old paths to new paths",
      );
      for (const [old, path] of Object.entries(aliases)) {
        check(
          /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9][a-zA-Z0-9._-]*\/$/.test(old) &&
            !/^(assets|files)\//i.test(old) &&
            !routes.has(old),
          "Invalid or conflicting redirect " + old,
        );
        check(
          typeof path === "string" && !!path && routes.has(path),
          "Redirect target must be a published page for " + old,
        );
        const html = readFileSync(join(tmp, path, "index.html"), "utf8");
        write(
          join(tmp, old, "index.html"),
          html.replace(
            "<head>",
            '<head><meta http-equiv="refresh" content="0;url=../../' +
              path +
              '">',
          ),
        );
      }
    }
    write(join(tmp, ".nojekyll"), "");
    renameSync(tmp, dest);
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
  return {
    ...counts(graph),
    organizations: graph.study?.organizations?.length || 0,
    output: dest,
  };
}
