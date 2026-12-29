import { existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { check, counts, empty, groups, merge, project } from "./graph.ts";
import {
  create,
  load,
  filtered,
  verifyFiles,
  write,
  regular,
  home,
  directory,
} from "./files.ts";
import { Directory } from "./navigate.ts";
import { sample } from "../web/sample.ts";
import { importGedcom } from "./gedcom.ts";
import { proposal, serveSite } from "./server.ts";

function example() {
  const g = merge(
    merge(
      empty("Marin"),
      JSON.parse(JSON.stringify(sample, (_, v) => (v === "" ? undefined : v))),
    ),
    {
      study: {
        questions: [
          {
            id: "crossing",
            question: "Which ship brought Rosa to New York?",
            subjects: ["people:rosa"],
            state: "open",
            next: "Continue at scan 18 and compare the passenger’s occupation with Rosa’s letters.",
            by: "Example researcher",
            at: "2026-01-02T10:00:00Z",
          },
        ],
        searches: [
          {
            id: "passengers",
            question: "crossing",
            repository: "Fictional port archive",
            scope: "1948 arrivals, volume 1",
            query: "Marin",
            variants: ["Marin", "Marini"],
            pages: [{ first: 1, last: 17 }],
            method: "browse",
            outcome: "partial",
            resume: "Scan 18",
            result:
              "An R. Marin appears at the bottom of scan 17. Occupations are on the facing page.",
            by: "Example researcher",
            at: "2026-01-02T10:05:00Z",
          },
        ],
      },
    },
  );
  for (const kind of groups) for (const row of g[kind]) row.published = true;
  for (const org of g.study?.organizations || []) org.published = true;
  return g;
}
const help = `init [new-folder] [--example]    Create an archive, optionally fictional
demo                            Explore the fictional family
serve [folder]                  Local preview of all records
validate [folder] [--seal]      Check records and files, optionally save missing hashes
schema [collection]             Print a single field specification
import file.ged|tree.json [new-folder]
resume [folder] [people:id|JSON]
find [folder] [name|JSON]
archives download | list | [folder] JSON   Find repositories for a research question
export [folder] [new.json]      Private JSON snapshot without binaries
edition [folder] new-folder     Copy only published records and files
build [folder] [new-folder]     Generate a static site
host [edition]                  Serve a filtered, password-protected site
inbox [folder]                  List pending contributions
accept [folder] proposal-id [archive]   Save a private reported note`;
export async function run(args: string[]) {
  const [cmd, v, w, target] = args.filter(
    (x) => x !== "--example" && x !== "--media" && x !== "--seal",
  );
  const out = (data: unknown) => console.log(JSON.stringify(data, null, 2));
  const root = resolve(v || (cmd === "host" ? "edition" : "family"));
  if (!cmd || cmd === "--help") {
    console.log(help);
    return;
  }
  if (cmd === "archives") {
    const { archives } = await import("./archives.ts");
    out(await archives(args.slice(1)));
    return;
  }
  if (cmd === "build") {
    if (!v && !existsSync(join(root, "family.json"))) {
      console.log(
        "Viewer built. To generate a website run npm run build -- ARCHIVE NEW_FOLDER",
      );
      return;
    }
    const { buildSite } = await import("./static.ts");
    out(
      await buildSite(
        root,
        w || "site",
        process.env.SITE_URL,
        process.env.SITE_REDIRECTS,
      ),
    );
    console.log(
      "Public static files. Review before uploading. No password or server is included.",
    );
    return;
  }
  if (cmd === "schema") {
    const schema = JSON.parse(
      readFileSync(join(home, "web/public/records.json"), "utf8"),
    );
    if (v) check(Object.hasOwn(schema, v), "Unknown record collection");
    out(v ? schema[v] : Object.keys(schema));
    return;
  }
  if (cmd === "import" || cmd === "init") {
    const folder = cmd === "init" ? root : resolve(w || "family");
    if (cmd === "init")
      create(
        folder,
        args.includes("--example") ? example() : empty("My family"),
        { fictional: args.includes("--example") },
      );
    else {
      check(v, "Choose an input GEDCOM or JSON file");
      const b = readFileSync(regular(root));
      if (/\.ged(com)?$/i.test(root)) {
        const { graph, source, digest, version, unmapped } = importGedcom(b);
        create(folder, graph, {
          original: {
            id: source,
            bytes: b,
            report: { digest, version, unmapped },
          },
        });
        console.log(
          unmapped.length +
            " tags left in the original. See import-report.json.",
        );
      } else {
        const content = JSON.parse(b.toString("utf8"));
        check(
          content.title && Array.isArray(content.people),
          "Expected an OurFamily.md JSON snapshot",
        );
        create(folder, merge(empty(content.title), content));
      }
    }
    console.log(
      "Your archive is at " +
        folder +
        "\nOpen it with your agent and ask it to read AGENTS.md.\nPreview with npm start -- " +
        JSON.stringify(folder),
    );
    return;
  }
  if (["serve", "demo", "host"].includes(cmd)) {
    if (!existsSync(join(home, "dist/index.html"))) {
      const r = spawnSync(
        process.platform === "win32" ? "npm.cmd" : "npm",
        ["run", "build:viewer"],
        { cwd: home, stdio: "inherit", shell: process.platform === "win32" },
      );
      check(r.status === 0, "Build failed. Run npm ci first.");
    }
    if (cmd === "serve" && !existsSync(root) && !v) {
      create(root, empty("My family"));
      console.log("Created " + root);
    }
    await serveSite(
      root,
      cmd as "serve" | "demo" | "host",
      cmd === "demo" ? example() : undefined,
    );
    return;
  }
  check(
    [
      "validate",
      "resume",
      "find",
      "export",
      "edition",
      "inbox",
      "accept",
    ].includes(cmd),
    help,
  );
  const a = load(root);
  const { graph: g } = a;
  if (cmd === "validate") {
    const missing = g.media.filter(
      (m) => (m.filename || m.sha256) && !a.files.has(m.id),
    );
    check(
      !missing.length,
      "Missing files: " + missing.map((m) => m.id).join(", "),
    );
    const unsealed = verifyFiles(a, args.includes("--seal") ? root : undefined);
    const warnings: string[] = [];
    const visible = project(g, warnings);
    out({
      valid: true,
      published: {
        ...counts(visible),
        organizations: visible.study?.organizations?.length || 0,
      },
      warnings,
      ...(args.includes("--seal")
        ? { sealed: unsealed.length }
        : { missingHashes: unsealed }),
      ...counts(g),
      research: Object.fromEntries(
        Object.entries(g.study || {}).map(([k, v]) => [k, v.length]),
      ),
      files: a.files.size,
      missing: a.missing,
    });
    return;
  }
  if (cmd === "find" || cmd === "resume") {
    const dir = new Directory(g);
    const opts = w?.startsWith("{")
      ? JSON.parse(w)
      : w
        ? cmd === "resume"
          ? { subject: w }
          : { search: w }
        : {};
    out(cmd === "find" ? dir.find(opts) : dir.resume(opts));
    return;
  }
  if (cmd === "export") {
    if (w) write(resolve(w), g);
    else out(g);
    return;
  }
  if (cmd === "edition") {
    check(w, "Choose a fresh destination folder.");
    const warnings: string[] = [];
    const safe = filtered(a, warnings);
    for (const warning of warnings) console.warn(warning);
    check(
      safe.people.length,
      "No published people. Set published to true on reviewed records.",
    );
    create(w, safe, { edition: a });
    out(counts(safe));
    console.log(
      "Review every field, URL, ID and file before sharing. No publication was performed.",
    );
    return;
  }
  const inbox = join(root, ".inbox");
  if (cmd === "inbox" && !existsSync(inbox)) {
    out([]);
    return;
  }
  const paths = readdirSync(directory(inbox)).filter((x) =>
    /^[a-f0-9-]{36}\.json$/.test(x),
  );
  const read = (file: string) =>
    proposal.parse(
      JSON.parse(readFileSync(regular(join(inbox, file)), "utf8")),
    );
  if (cmd === "inbox") {
    out(paths.map((p) => ({ id: p.slice(0, -5), ...read(p) })));
    return;
  }
  const name = w + ".json";
  check(paths.includes(name), "Unknown proposal ID");
  const note = read(name);
  const dest = target ? resolve(target) : root;
  const archive = target ? load(dest).graph : g;
  const changes = {
    id: "memory-" + w,
    kind: "memory",
    people: note.person ? [note.person] : [],
    published: false,
    status: "reported",
    text: note.text,
    by: note.name,
    date: note.at.slice(0, 10),
  };
  check(!archive.notes.some((n) => n.id === changes.id), "Already accepted");
  merge(archive, { notes: [changes] });
  if (existsSync(join(dest, "notes"))) directory(join(dest, "notes"));
  write(join(dest, "notes", changes.id + ".json"), changes);
  renameSync(join(inbox, name), join(inbox, name + ".reviewed"));
  console.log(
    "Saved private note " + changes.id + ". Review it before sharing.",
  );
}
