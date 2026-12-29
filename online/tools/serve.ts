// A small stand-in for Azure Static Web Apps. It serves the built public folder with the rules of
// staticwebapp.config.json and hands /api to the built function, the same bundle that Azure would run.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, normalize, sep } from "node:path";
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
type Rule = { route: string; statusCode?: number; headers?: Record<string, string> };
const matches = (route: string, path: string) =>
  route.endsWith("*") ? path.startsWith(route.slice(0, -1)) : path === route;
export async function serveOnline(
  folder: string,
  port: number,
  env: Record<string, string>,
) {
  for (const [k, v] of Object.entries(env)) if (k !== "OWNER_KEY") process.env[k] = v;
  const { handler } = createRequire(import.meta.url)(join(folder, "api/index.cjs"));
  const site = join(folder, "site");
  const config = JSON.parse(readFileSync(join(site, "staticwebapp.config.json"), "utf8"));
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, "http://localhost:" + port);
      if (url.pathname.startsWith("/api/")) {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) headers.set(k, String(v));
        // Azure adds the caller and then its own server at the end of this header.
        headers.set(
          "x-forwarded-for",
          [headers.get("x-forwarded-for"), req.socket.remoteAddress, "10.0.0.1"]
            .filter(Boolean)
            .join(", "),
        );
        const out = await handler({
          url: url.href,
          method: req.method,
          headers,
          arrayBuffer: async () => Buffer.concat(chunks),
        });
        res.statusCode = out.status;
        for (const [k, v] of new Headers(out.headers)) res.setHeader(k, v);
        res.end(out.body ?? JSON.stringify(out.jsonBody));
        return;
      }
      // Azure uses the first rule that matches.
      const rule: Rule | undefined = config.routes.find((r: Rule) =>
        matches(r.route, url.pathname),
      );
      for (const [k, v] of Object.entries({ ...config.globalHeaders, ...rule?.headers }))
        if (v) res.setHeader(k, v as string);
      res.setHeader("Cache-Control", "no-cache");
      const missing = () => res.writeHead(404).end("Not found");
      let file = normalize(join(site, decodeURIComponent(url.pathname)));
      if (
        rule?.statusCode === 404 ||
        !(file + sep).startsWith(site + sep) ||
        file.endsWith("staticwebapp.config.json") ||
        !existsSync(file)
      )
        return missing();
      if (statSync(file).isDirectory()) {
        if (!url.pathname.endsWith("/"))
          return res.writeHead(301, { Location: url.pathname + "/" }).end();
        file = join(file, "index.html");
        if (!existsSync(file)) return missing();
      }
      res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
      res.end(readFileSync(file));
    } catch (e) {
      console.error((e as Error).name);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, "localhost", done);
  });
  return server;
}
