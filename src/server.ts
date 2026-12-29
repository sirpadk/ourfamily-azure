import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { getCookie, setCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "@hono/node-server/serve-static";
import { z } from "zod";
import {
  randomUUID,
  randomBytes,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { join, extname, resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { check, type Graph } from "./graph.ts";
import {
  load,
  filtered,
  regular,
  directory,
  home,
  write,
  types,
  settings,
} from "./files.ts";
import { attach, choosePortrait } from "./attach.ts";
import { answer, chatInput } from "./chat.ts";
import { key } from "./study.ts";
export const proposal = z.strictObject({
  name: z.string().trim().min(1).max(90),
  text: z.string().trim().min(1).max(6000),
  person: key.optional(),
  at: z.iso.datetime(),
});
const hash = (v: string) => createHash("sha256").update(v).digest();
function quota(max: number, ms: number) {
  let remaining = max,
    until = Date.now() + ms;
  return () => {
    if (Date.now() > until) {
      remaining = max;
      until = Date.now() + ms;
    }
    return remaining-- > 0;
  };
}
type Mode = "serve" | "demo" | "host";
export function application(
  root: string,
  mode: Mode,
  origin: string,
  sample?: Graph,
  env: NodeJS.ProcessEnv = process.env,
) {
  const hosted = mode === "host",
    demo = mode === "demo";
  const password = hosted ? env.FAMILY_PASSWORD : undefined;
  if (hosted)
    check(
      password && password.trim().length >= 16,
      "Set FAMILY_PASSWORD to a long unique passphrase (at least 16 characters).",
    );
  const app = new Hono(),
    sessions = new Map<string, number>();
  const login = quota(25, 60000),
    post = quota(30, 60000);
  const ai = !!(
    env.OPENAI_API_KEY &&
    env.OPENAI_MODEL &&
    env.FAMILY_CHAT === "1" &&
    !demo
  );
  const web = ai && env.FAMILY_WEB === "1";
  const max = Number(env.FAMILY_CHAT_LIMIT || 30);
  check(
    Number.isInteger(max) && max >= 1 && max <= 500,
    "FAMILY_CHAT_LIMIT must be 1 to 500.",
  );
  const asks = quota(max, 3600000);
  const cookie = "family_session";
  const ready = () => {
    if (sample)
      return {
        graph: {
          ...sample,
          study: { organizations: sample.study?.organizations },
        },
        attached: sample.media.map((m) => m.id),
        files: new Map(
          sample.media.map((m) => [
            m.id,
            join(home, "test/fixtures", m.id + ".jpg"),
          ]),
        ),
        config: settings.parse({
          version: 2,
          title: sample.title,
          site: { contributions: false },
        }),
      };
    const a = load(root);
    const graph = hosted ? filtered(a) : a.graph;
    // Send the display graph only. Research logs always stay off the wire.
    const { study, ...records } = graph;
    const display = {
      ...records,
      ...(study?.organizations?.length && {
        study: { organizations: study.organizations },
      }),
    };
    const attached = display.media
      .filter(
        (m) =>
          a.files.has(m.id) &&
          Object.hasOwn(types, extname(a.files.get(m.id)!).toLowerCase()),
      )
      .map((m) => m.id);
    return { graph: display, attached, files: a.files, config: a.config };
  };
  const release = hosted ? ready() : undefined;
  if (release)
    check(
      release.graph.people.length,
      "No published people. Set published to true on reviewed records.",
    );
  const current = () => release || ready();
  if (!hosted) current();
  const u = new URL(origin);
  app.use("*", async (c, next) => {
    if (c.req.header("Host") !== u.host) return c.text("Unknown host", 403);
    await next();
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:",
    );
  });
  const small = bodyLimit({ maxSize: 45000 }),
    large = bodyLimit({ maxSize: 40_000_000 });
  app.use("/api/*", (c, next) =>
    (mode === "serve" && c.req.path === "/api/media" ? large : small)(c, next),
  );
  app.use("/api/*", async (c, next) => {
    if (
      c.req.method !== "GET" &&
      (c.req.method !== "POST" ||
        c.req.header("Origin") !== origin ||
        c.req.header("X-Family") !== "1")
    )
      return c.json({ error: "Open the family site first." }, 403);
    if (password && c.req.path !== "/api/login") {
      const id = getCookie(c, cookie) || "";
      if ((sessions.get(id) || 0) <= Date.now()) {
        if (release && release.config.site.language !== "auto")
          c.header("X-Family-Language", release.config.site.language);
        return c.json({ error: "Enter the family password." }, 401);
      }
    }
    await next();
  });
  app.post("/api/login", async (c) => {
    if (!password || !login())
      return c.json({ error: "Try again in a minute." }, 429);
    const b = await c.req.json();
    if (
      typeof b?.password !== "string" ||
      !timingSafeEqual(hash(password), hash(b.password))
    )
      return c.json({ error: "Incorrect password." }, 401);
    for (const [id, exp] of sessions)
      if (exp <= Date.now()) sessions.delete(id);
    if (sessions.size >= 1000)
      return c.json({ error: "Session limit reached." }, 429);
    const token = randomBytes(32).toString("hex");
    sessions.set(token, Date.now() + 86400000);
    setCookie(c, cookie, token, {
      path: "/api",
      sameSite: "Strict",
      httpOnly: true,
      secure: u.protocol === "https:",
      maxAge: 86400,
    });
    return c.json({ ok: true });
  });
  app.post("/api/logout", (c) => {
    sessions.delete(getCookie(c, cookie) || "");
    return c.json({ ok: true });
  });
  app.get("/api/tree", (c) => {
    const { graph, config, attached } = current();
    // Local addition: translations are private, so only the local site gets them.
    const file = root && join(root, "translations", "en.json");
    const english =
      mode === "serve" && file && existsSync(file)
        ? JSON.parse(readFileSync(file, "utf8")).strings
        : undefined;
    return c.json({ graph, site: config.site, attached, mode, ai, web, english });
  });
  app.get("/api/file/:id", async (c) => {
    const { attached, files } = current(),
      id = c.req.param("id");
    if (!attached.includes(id)) return c.notFound();
    const path = regular(files.get(id)!);
    const type = types[extname(path).toLowerCase()];
    if (c.req.query("preview") === "1") {
      if (!type?.startsWith("image/")) return c.notFound();
      const { default: sharp } = await import("sharp");
      const preview = await sharp(path, { limitInputPixels: 80000000 })
        .rotate()
        .resize(720, 540, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      return new Response(new Uint8Array(preview), {
        headers: { "Content-Type": "image/webp" },
      });
    }
    return new Response(new Uint8Array(readFileSync(path)), {
      headers: {
        "Content-Type": type,
        "Content-Disposition":
          type === "application/pdf" ? "attachment" : "inline",
      },
    });
  });
  app.post("/api/propose", async (c) => {
    const { graph, config } = current();
    if (!config.site.contributions || demo) return c.notFound();
    if (!post()) return c.json({ error: "Try again later." }, 429);
    const row = proposal.safeParse({
      ...(await c.req.json()),
      at: new Date().toISOString(),
    });
    if (
      !row.success ||
      (row.data.person && !graph.people.some((p) => p.id === row.data.person))
    )
      return c.json({ error: "Check your name, message and person." }, 400);
    const inbox = join(root, ".inbox");
    if (!existsSync(inbox)) mkdirSync(inbox, { mode: 0o700 });
    if (
      readdirSync(directory(inbox)).filter((n) => n.endsWith(".json")).length >=
      500
    )
      return c.json({ error: "The family inbox is full." }, 409);
    write(join(inbox, randomUUID() + ".json"), row.data);
    return c.json({ received: true });
  });
  // Local addition: only the owner's private site can write to the archive.
  if (mode === "serve" && root) {
    app.post("/api/media", async (c) =>
      c.json({ id: await attach(root, await c.req.formData()) }),
    );
    app.post("/api/portrait", async (c) => {
      const { id } = z.strictObject({ id: key }).parse(await c.req.json());
      choosePortrait(root, id);
      return c.json({ ok: true });
    });
  }
  app.post("/api/chat", async (c) => {
    if (!ai) return c.notFound();
    const b = chatInput.safeParse(await c.req.json());
    if (!b.success || (b.data.web && !web))
      return c.json({ error: "Check the question or search settings." }, 400);
    if (!asks())
      return c.json(
        { error: "The hourly family chat allowance has been used." },
        429,
      );
    try {
      return c.json({
        chunks: await answer(
          release?.graph ?? filtered(load(root)),
          b.data,
          env.OPENAI_API_KEY!,
          env.OPENAI_MODEL!,
        ),
      });
    } catch {
      return c.json(
        {
          error:
            "The assistant did not answer. Check model and account limits.",
        },
        502,
      );
    }
  });
  app.get("/api/*", (c) => c.notFound());
  app.onError((e, c) =>
    c.json({ error: hosted ? "Unable to open this record." : e.message }, 400),
  );
  app.get("*", serveStatic({ root: join(home, "dist") }));
  return app;
}
export async function serveSite(root: string, mode: Mode, example?: Graph) {
  const port = Number(process.env.PORT || 8820);
  const origin =
    mode === "host" && process.env.PUBLIC_ORIGIN
      ? new URL(process.env.PUBLIC_ORIGIN).origin
      : "http://127.0.0.1:" + port;
  const url = new URL(origin);
  check(
    url.protocol === "https:" || origin === "http://127.0.0.1:" + port,
    "Use an HTTPS proxy with PUBLIC_ORIGIN.",
  );
  const host =
    mode === "host" && process.env.BIND === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1";
  check(
    !resolve(root).startsWith(join(home, "dist")),
    "Keep your archive outside the site assets",
  );
  const app = application(root, mode, origin, example);
  serve({ fetch: app.fetch, hostname: host, port }, () =>
    console.log("Family site · " + origin + " · " + mode),
  );
}
