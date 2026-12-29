// Creates the only two folders that may ever be published: dist-online/site and dist-online/api.
import { build } from "esbuild";
import { build as viewer } from "vite";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { home } from "../../src/files.ts";
export const output = join(home, "dist-online");
export async function buildApi(dest: string) {
  mkdirSync(dest, { recursive: true });
  await build({
    entryPoints: [join(home, "online/api/index.ts")],
    outfile: join(dest, "index.cjs"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    // The Azure Functions worker supplies this module itself.
    external: ["@azure/functions-core"],
    logLevel: "error",
  });
  for (const file of ["host.json", "package.json"])
    cpSync(join(home, "online/api", file), join(dest, file));
  cpSync(
    join(
      home,
      "node_modules/@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb",
    ),
    join(dest, "countries.mmdb"),
  );
}
export async function buildOnline(dest = output) {
  rmSync(dest, { recursive: true, force: true });
  const site = join(dest, "site");
  if (!existsSync(join(home, "web/public/notices.txt")))
    for (const args of [["--import", "tsx", "scripts/schema.ts"], ["scripts/licenses.mjs"]])
      if (spawnSync(process.execPath, args, { cwd: home, stdio: "inherit" }).status !== 0)
        throw Error("Could not prepare the viewer. Run npm ci first.");
  await viewer({
    root: join(home, "web"),
    configFile: join(home, "web/vite.config.ts"),
    build: { outDir: join(site, "family"), emptyOutDir: true },
    logLevel: "error",
  });
  // Every page of every feature: files and folders under online/pages are copied as they are.
  cpSync(join(home, "online/pages"), site, { recursive: true });
  mkdirSync(join(site, "fonts"));
  for (const part of ["hebrew", "latin"])
    cpSync(
      join(
        home,
        "node_modules/@fontsource-variable/noto-sans-hebrew/files/noto-sans-hebrew-" +
          part +
          "-wght-normal.woff2",
      ),
      join(site, "fonts", part + ".woff2"),
    );
  cpSync(
    join(
      home,
      "node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2",
    ),
    join(site, "fonts/newsreader.woff2"),
  );
  if (!readFileSync(join(site, "index.html"), "utf8").includes("/login.js"))
    throw Error("The login page is missing");
  await buildApi(join(dest, "api"));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildOnline();
  console.log("Built " + output);
}
