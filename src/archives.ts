import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { load } from "./files.ts";
import { check } from "./graph.ts";
import { key, type Study } from "./study.ts";

const gist = "danmunz/85b7725536aed8730d5b7f25018d78c2";
const directory = `https://gist.github.com/${gist}/2584bf3d55c0911d838e4f96f2c7d1d441537538`;
const raw = `https://gist.githubusercontent.com/${gist}/raw/861c3f75f2830fa555ee8ef841998ed43c9c9e75/genealogy-sources-by-country.json`;
const sha = "3d7a3802ad6c1b4d20a3c3eb98070ca243193c544ec1b9f2e38c2eb559b1588a";
const cache = join(homedir(), ".cache", "ourfamily.md", sha + ".json");

// Allow only directory data. In particular, discard embedded agent instructions.
const entries = z.array(
  z.object({
    source: z.string(),
    url: z.url({ protocol: /^https?$/ }),
    language: z.array(z.string()),
    notes: z.string().nullable(),
    url_note: z.string().optional(),
    references: z.array(z.string()),
  }),
);
export const catalog = z.object({
  metadata: z.object({
    repositories: z.array(z.object({ url: z.string(), credit: z.string() })),
  }),
  general: entries,
  regional_and_community: z.record(z.string(), entries),
  countries: z.record(z.string(), entries),
});

function verified(bytes: Buffer) {
  check(
    createHash("sha256").update(bytes).digest("hex") === sha,
    "Directory checksum mismatch. Discard this copy and retry npm run archives -- download.",
  );
  return catalog.parse(JSON.parse(bytes.toString("utf8")));
}

const term = z.string().trim().min(1);
const options = z.strictObject({
  sections: z.array(term).min(1),
  query: term.optional(),
  question: key.optional(),
  limit: z.int().min(1).max(20).default(6),
  offset: z.int().nonnegative().default(0),
});
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const urlKey = (url: string) => new URL(url).href.replace(/\/$/, "");

export function lookup(
  data: z.infer<typeof catalog>,
  input: unknown,
  study?: Study,
) {
  const { sections, query, question, limit, offset } = options.parse(input);
  if (question)
    check(
      study?.questions?.some((q) => q.id === question),
      "Unknown research question. Supply the archive folder and a valid question ID.",
    );
  const history = new Map<string, { id: string; outcome: string }[]>();
  for (const search of study?.searches ?? []) {
    if (search.question !== question) continue;
    const hit = { id: search.id, outcome: search.outcome };
    const keys = ["name:" + fold(search.repository)];
    if (search.url) keys.push(urlKey(search.url));
    for (const key of keys) {
      if (!history.has(key)) history.set(key, []);
      history.get(key)!.push(hit);
    }
  }
  const groups: Record<string, z.infer<typeof entries>> = {
    General: data.general,
    ...data.countries,
    ...data.regional_and_community,
  };
  const names = Object.keys(groups);
  const selected = new Set(
    sections.map((name) => {
      const match = names.find((n) => fold(n) === fold(name));
      if (match) return match;
      const candidates = names.filter((n) => fold(n).includes(fold(name)));
      check(
        candidates.length === 1,
        `Unknown or ambiguous section "${name}". Run npm run archives -- list for exact names.`,
      );
      return candidates[0];
    }),
  );
  const words = query ? fold(query).split(/\s+/) : [];
  // Interleave sections so larger collections don't crowd out smaller ones.
  const matches = [...selected]
    .flatMap((section) =>
      groups[section]
        .filter((row) => {
          const text = fold(
            [row.source, row.url, row.notes, ...row.language].join(" "),
          );
          return words.every((word) => text.includes(word));
        })
        .map((row, index) => {
          const prior = [
            ...new Set([
              ...(history.get(urlKey(row.url)) ?? []),
              ...(history.get("name:" + fold(row.source)) ?? []),
            ]),
          ];
          return { index, entry: { section, ...row, prior } };
        }),
    )
    .sort(
      (a, b) =>
        Number(a.entry.prior.length > 0) - Number(b.entry.prior.length > 0) ||
        a.index - b.index,
    );
  const results = matches.slice(offset, offset + limit).map((m) => m.entry);
  const credits = data.metadata.repositories
    .filter((repo) =>
      results.some((r) =>
        r.references.some((ref) => ref.startsWith(repo.url + "/")),
      ),
    )
    .map((repo) => repo.credit);
  return {
    directory,
    credits,
    total: matches.length,
    nextOffset: offset + limit < matches.length ? offset + limit : null,
    results,
  };
}

export async function archives(args: string[], path = cache) {
  const [action, json] = args;
  check(
    args.length === 1 ||
      (args.length === 2 && !["download", "list"].includes(action)),
    'Usage: archives download | list | [folder] \'{"sections":["Italy"]}\'',
  );
  if (action === "download") {
    const response = await fetch(raw, {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    check(
      response.ok && response.body,
      "Directory download failed: HTTP " + response.status,
    );
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      check(size <= 784286, "Unexpected directory size");
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    verified(bytes);
    mkdirSync(dirname(path), { recursive: true });
    const tmp = path + "." + randomUUID();
    writeFileSync(tmp, bytes, { flag: "wx" });
    renameSync(tmp, path);
    return { directory, cached: true };
  }
  check(
    existsSync(path),
    "Optional directory unavailable. Run npm run archives -- download once to enable offline lookup.",
  );
  const data = verified(readFileSync(path));
  if (action === "list")
    return {
      directory,
      general: "General",
      countries: Object.keys(data.countries),
      groups: Object.keys(data.regional_and_community),
    };
  const input = JSON.parse(json ?? action);
  check(
    !json || input?.question,
    "Include a question ID when supplying a family folder.",
  );
  return lookup(data, input, json ? load(action).graph.study : undefined);
}
