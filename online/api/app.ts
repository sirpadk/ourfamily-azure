import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import * as rules from "./rules.ts";
import {
  checkPassword,
  hashPassword,
  keyed,
  oneTimeCode,
  same,
  sha256,
  token,
} from "./crypto.ts";
import { countryOf, visitorAddress, visitorNetwork } from "./country.ts";
import { isPrivate } from "../../src/graph.ts";
import { hasDied, memberView, type Tree } from "./levels.ts";
import { mail, minutes } from "./mail.ts";
import { personId, type Person, type Store } from "./store.ts";
import type { Settings } from "./settings.ts";

const cookie = "__Host-family";
const minute = 60_000,
  hour = 60 * minute,
  day = 24 * hour;
export const maxTries = 5;
const maxPending = 200;
const recordId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
const picks = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-f0-9]{64}$/),
        at: z.number(),
      }),
    )
    .min(1)
    .max(maxPending),
});
const uploadTypes = new Set([
  "application/json",
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/webm",
  "audio/mp4",
]);
export const uploadLimit = 20_000_000;
const oneEmail = z.strictObject({ email: rules.email });

// A feature needs the account id, the name and the place in the tree. The owner's script has no account.
export type Account = { person: { id: string; name: string; tree?: string }; owner: boolean };
// The tree as one account may see it.
export type Answer = Tree & {
  limited?: string[];
  // Who gave which detail, and what this person sent that still waits, see online/changes.
  changes?: {
    told: { person: string; field: string; by: string; at: number }[];
    // People whom this account changes without waiting for the owner.
    mine: string[];
    waiting: { person: string; field: string; kind: string; value: string; asked: boolean }[];
  };
};
// What another feature may rely on. person.id is the stable account id.
export type Parts = {
  app: Hono;
  settings: Settings;
  store: Store;
  now: () => number;
  // The account behind this request, checked against storage, or undefined.
  signedIn: (
    c: Context,
  ) => Promise<{ person: Person; owner: boolean } | undefined>;
  // The 401 answer that sends the browser to the login page.
  locked: (c: Context) => Response;
  // Undefined when the archive cannot be read.
  family: (account: Account) => Promise<Answer | undefined>;
  // The archive exactly as it was uploaded, for the server only.
  archive: () => Promise<Tree | undefined>;
  hasOwnerKey: (c: Context) => boolean;
  // Counts one attempt per kind and subject. False means too many.
  allow: (
    c: Context,
    kind: string,
    who: string,
    max: number,
    ms: number,
  ) => Promise<boolean>;
};
export function createApi(options: {
  settings: Settings;
  store: Store;
  countries: string;
  now?: () => number;
  // Answers about an email take at least this long, so that speed tells nothing.
  floor?: number;
  log?: (message: string) => void;
  // Adds routes of another feature. It runs before the archive routes, so it can also replace them.
  extend?: (parts: Parts) => void;
  // Puts accepted changes into the tree, before the access rules look at it.
  revise?: (tree: Tree, owner: boolean) => Promise<Tree>;
  dress?: (answer: Answer, account: Account) => Promise<Answer>;
  // Exact paths with a larger body limit, see features.ts.
  uploads?: Record<string, number>;
}) {
  const { settings, store } = options,
    now = options.now || Date.now,
    floor = options.floor ?? 900,
    log = options.log || console.error;
  const app = new Hono().basePath("/api");

  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
  });
  const limited = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => c.json({ error: "large" }, 413) });
  const usual = limited(45_000),
    larger = new Map(
      Object.entries({
        "/api/owner/archive": uploadLimit,
        ...options.uploads,
      }).map(([path, max]) => [path, limited(max)]),
    );
  app.use("*", (c, next) => (larger.get(c.req.path) || usual)(c, next));

  const hasOwnerKey = (c: Context) => {
    const key = c.req.header("X-Owner-Key");
    return !!key && same(sha256(key), settings.ownerKeyHash);
  };
  // A foreign page can neither send our Origin nor add the header. The key is not sent by browsers.
  app.use("*", async (c, next) => {
    if (
      c.req.method !== "GET" &&
      !hasOwnerKey(c) &&
      (c.req.header("Origin") !== settings.origin ||
        c.req.header("X-Family") !== "1")
    )
      return c.json({ error: "origin" }, 403);
    await next();
  });

  async function signedIn(c: Context) {
    const [id, secret, extra] = (getCookie(c, cookie) || "").split(".");
    if (!/^[a-f0-9]{64}$/.test(id) || !secret || extra !== undefined) return;
    const session = await store.session(id, sha256(secret));
    if (!session || session.expires <= now()) return;
    // The person is read on every request, so removing one ends access at once.
    const person = await store.person(id);
    if (!person?.password || person.epoch !== session.epoch) return;
    return { person, session, owner: settings.owners.includes(person.email) };
  }
  const locked = (c: Context) => {
    c.header("X-Family-Login", "1");
    return c.json({ error: "signin" }, 401);
  };
  const address = (c: Context) =>
    visitorAddress(c.req.header(settings.ipHeader), settings);
  const network = (c: Context) => visitorNetwork(address(c));
  // Counters hold a keyed hash that changes meaning with the secret, not an address or email.
  const allow = async (
    _: Context,
    kind: string,
    who: string,
    max: number,
    ms: number,
  ) =>
    store.allow(
      kind,
      keyed(settings.codeSecret, ["limit/1", kind, who]).toString("hex"),
      max,
      ms,
      now(),
    );
  const body = async (c: Context) => {
    try {
      return await c.req.json();
    } catch {
      return;
    }
  };
  // The same delay for every outcome, errors included.
  const steady =
    (work: (c: Context) => Promise<Response>) => async (c: Context) => {
      const until = Date.now() + floor;
      try {
        return await work(c);
      } finally {
        await new Promise((r) =>
          setTimeout(r, Math.max(0, until - Date.now())),
        );
      }
    };
  const slow = (c: Context) => c.json({ error: "slow" }, 429);

  app.get("/session", async (c) => {
    const s = await signedIn(c);
    return c.json({ signedIn: !!s, owner: !!s?.owner });
  });

  app.post(
    "/login",
    steady(async (c) => {
      const input = z
        .strictObject({
          email: rules.email,
          password: z.string().min(1).max(200),
          remember: z.boolean(),
        })
        .safeParse(await body(c));
      if (!input.success) return c.json({ error: "login" }, 401);
      const { email, password, remember } = input.data;
      if (
        !(await allow(c, "login-address", network(c), 60, 15 * minute)) ||
        // One visitor is stopped early, and only their own tries count towards the higher limit for
        // everybody together. So a stranger in one place cannot keep a relative out.
        !(await allow(c, "login-pair", email + " " + network(c), 10, 15 * minute)) ||
        !(await allow(c, "login-email", email, 100, 15 * minute))
      )
        return slow(c);
      const person = await store.person(personId(email));
      if (!(await checkPassword(password, person?.password)) || !person)
        return c.json({ error: "login" }, 401);
      const secret = token(),
        life = remember ? 30 * day : 12 * hour,
        at = now();
      await store.endSessions(
        person.id,
        (s) => s.expires > at && s.epoch === person.epoch,
      );
      await store.addSession({
        person: person.id,
        id: sha256(secret),
        epoch: person.epoch,
        expires: at + life,
      });
      setCookie(c, cookie, person.id + "." + secret, {
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Strict",
        ...(remember && { maxAge: life / 1000 }),
      });
      return c.json({ ok: true });
    }),
  );
  app.post("/logout", async (c) => {
    const [id, secret] = (getCookie(c, cookie) || "").split(".");
    if (/^[a-f0-9]{64}$/.test(id) && secret)
      await store.endSession(id, sha256(secret));
    deleteCookie(c, cookie, {
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
    });
    return c.json({ ok: true });
  });

  app.post(
    "/request",
    steady(async (c) => {
      const input = z
        .strictObject({
          email: rules.email,
          name: rules.personName,
          about: rules.about.optional(),
        })
        .safeParse(await body(c));
      if (!input.success) return c.json({ error: "input" }, 400);
      const { email, name, about = "" } = input.data;
      if (
        !(await allow(c, "request-address", network(c), 10, hour)) ||
        !(await allow(c, "request-email", email, 5, hour))
      )
        return slow(c);
      // Checked before the email is looked up, so a full list looks the same to everyone.
      if (
        (await store.everyone()).filter((p) => p.pending).length >= maxPending
      )
        return slow(c);
      await store.add({
        id: personId(email),
        email,
        name,
        about,
        country: countryOf(address(c), options.countries),
        pending: "access",
        pendingAt: now(),
        approvedAt: 0,
        tries: 0,
        used: false,
        password: "",
        epoch: "",
tree: "",
      });
      return c.json({ ok: true });
    }),
  );
  app.post(
    "/forgot",
    steady(async (c) => {
      const input = oneEmail.safeParse(await body(c));
      if (!input.success) return c.json({ error: "input" }, 400);
      const { email } = input.data;
      if (
        !(await allow(c, "forgot-address", network(c), 10, hour)) ||
        !(await allow(c, "forgot-email", email, 5, hour))
      )
        return slow(c);
      const country = countryOf(address(c), options.countries);
      // The old password keeps working, or anyone could lock a relative out.
      await store.change(personId(email), (p) =>
        p.pending || !p.approvedAt
          ? undefined
          : { ...p, pending: "reset", pendingAt: now(), country },
      );
      return c.json({ ok: true });
    }),
  );
  app.post(
    "/code",
    steady(async (c) => {
      const raw = await body(c);
      const input = z
        .strictObject({
          email: rules.email,
          code: rules.code,
          password: rules.password,
        })
        .safeParse(raw);
      if (!input.success)
        return c.json(
          {
            error: rules.password.safeParse(raw?.password).success
              ? "code"
              : "password",
          },
          400,
        );
      const { email, code, password } = input.data;
      if (
        !(await allow(c, "code-address", network(c), 60, 15 * minute)) ||
        !(await allow(c, "code-email", email, 15, 15 * minute))
      )
        return slow(c);
      const open = (p: Person) =>
        !!p.approvedAt &&
        !p.used &&
        p.tries < maxTries &&
        now() < p.approvedAt + minutes * minute;
      // The try is spent before the comparison, so parallel guesses cannot share one.
      const tried = await store.change(personId(email), (p) =>
        open(p) ? { ...p, tries: p.tries + 1 } : undefined,
      );
      const hash = await hashPassword(password);
      const right = same(
        code,
        tried ? oneTimeCode(settings.codeSecret, tried) : token(),
      );
      const saved =
        tried &&
        right &&
        (await store.change(tried.id, (p) =>
          p.used || p.approvedAt !== tried.approvedAt
            ? undefined
            : { ...p, used: true, password: hash, epoch: token() },
        ));
      if (!saved) return c.json({ error: "code" }, 400);
      // Older sessions are already dead by their epoch. This only tidies up.
      await store
        .endSessions(saved.id)
        .catch(() => log("Old sessions were not deleted"));
      return c.json({ ok: true });
    }),
  );

  // Checked here for every owner call. Hiding the button protects nothing.
  app.use("/owner/*", async (c, next) => {
    if (!hasOwnerKey(c)) {
      const s = await signedIn(c);
      if (!s) return locked(c);
      if (!s.owner) return c.json({ error: "owner" }, 403);
    }
    await next();
  });
  // The whole archive lies under owner/. Members get the part that levels.ts allows, never the file itself.
  const read = (name: string) => store.read("owner/" + name);
  const archive = async (): Promise<Tree | undefined> => {
    const file = await read("tree.json");
    return file && JSON.parse(file.bytes.toString("utf8"));
  };
  const current = async (owner: boolean) => {
    const tree = await archive();
    return tree && (options.revise ? options.revise(tree, owner) : tree);
  };
  const view = (tree: Tree, s: Account): Answer =>
    s.owner ? tree : { ...memberView(tree, s.person.tree || ""), veil: tree.veil };
  const family = async (s: Account) => {
    const tree = await current(s.owner);
    return tree && view(tree, s);
  };
  options.extend?.({
    app: app as unknown as Hono,
    settings,
    store,
    now,
    signedIn,
    locked,
    hasOwnerKey,
    allow,
    family,
    archive,
  });

  const part =
    /^(tree\.json|(files|previews)\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,95})$/;
  // Uploads come from the owner's computer with the key. A browser session is not enough.
  app.post("/owner/archive", async (c) => {
    if (!hasOwnerKey(c)) return c.json({ error: "owner" }, 403);
    const name = c.req.query("name") || "",
      type = c.req.header("Content-Type") || "";
    if (!part.test(name) || !uploadTypes.has(type))
      return c.json({ error: "input" }, 400);
    await store.write(
      "owner/" + name,
      Buffer.from(await c.req.arrayBuffer()),
      type,
    );
    return c.json({ ok: true });
  });
  // Last step of an upload: files that are no longer in the archive disappear.
  app.post("/owner/archive/keep", async (c) => {
    if (!hasOwnerKey(c)) return c.json({ error: "owner" }, 403);
    const input = z
      .strictObject({ names: z.array(z.string().regex(part)).min(1) })
      .safeParse(await body(c));
    if (!input.success) return c.json({ error: "input" }, 400);
    const removed = await store.prune(
      "owner/",
      new Set(input.data.names.map((n) => "owner/" + n)),
    );
    return c.json({ removed });
  });

  // Protected archive content, with the same shapes as the local site.
  app.get("/tree", async (c) => {
    const s = await signedIn(c);
    if (!s) return locked(c);
    const tree = await family(s);
    if (!tree) return c.json({ error: "Unable to open this record." }, 503);
    const { veil: _, ...answer } = (await options.dress?.(tree, s)) || tree;
    return c.json({
      ...answer,
      ...(s.owner && { admin: true }),
      // This site has pages for pictures, changes, invitations and privacy, so the viewer links to them.
      pages: true,
    });
  });
  app.get("/file/:id", async (c) => {
    const s = await signedIn(c);
    if (!s) return locked(c);
    const id = c.req.param("id");
    if (!recordId.test(id)) return c.json({ error: "missing" }, 404);
    if (!s.owner) {
      const tree = await current(false);
      if (!tree || !view(tree, s).attached.includes(id))
        return c.json({ error: "missing" }, 404);
    }
    const file = await read(
      (c.req.query("preview") === "1" ? "previews/" : "files/") + id,
    );
    if (!file) return c.json({ error: "missing" }, 404);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.type,
        "Content-Disposition":
          file.type === "application/pdf" ? "attachment" : "inline",
      },
    });
  });

  const issue = (p: Person): Person => ({
    ...p,
    pending: "",
    // Always later than before, so a new code never repeats the old input.
    approvedAt: Math.max(now(), p.approvedAt + 1),
    tries: 0,
    used: false,
  });
  const ticket = (p: Person) => {
    const code = oneTimeCode(settings.codeSecret, p);
    return {
      email: p.email,
      name: p.name,
      code,
      expires: p.approvedAt + minutes * minute,
      mail: mail({ ...p, reset: !!p.password }, code, settings.origin, settings.language),
    };
  };
  app.get("/owner/pending", async (c) =>
    c.json({
      items: (await store.everyone())
        .filter((p) => p.pending)
        .sort((a, b) => a.pendingAt - b.pendingAt)
        .map((p) => ({
          id: p.id,
          at: p.pendingAt,
          kind: p.pending,
          name: p.name,
          about: p.about,
          email: p.email,
          country: p.country,
        })),
    }),
  );
  app.get("/owner/people", async (c) =>
    c.json({
      items: (await store.everyone())
        .filter((p) => p.approvedAt)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => ({
          id: p.id,
          name: p.name,
          about: p.about,
          email: p.email,
          owner: settings.owners.includes(p.email),
          active: !!p.password,
          code: p.used
            ? "used"
            : p.tries >= maxTries
              ? "locked"
              : now() < p.approvedAt + minutes * minute
                ? "open"
                : "expired",
          approvedAt: p.approvedAt,
          tree: p.tree,
        })),
    }),
  );
  // Who an account can be linked to. Parents tell people with the same name apart.
  app.get("/owner/tree-people", async (c) => {
    const g = (await current(true))?.graph;
    const name = new Map(g?.people.map((p) => [p.id, p.name]));
    return c.json({
      items: (g?.people || [])
        .filter((p) => !hasDied(p) && !isPrivate(p.id))
        .map((p) => ({
          id: p.id,
          name: p.name,
          born: p.born || "",
          parents: g!.relationships
            .filter((r) => r.kind === "parent" && r.to === p.id)
            .map((r) => name.get(r.from)),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
  });
  // Decides whose details this account sees. An empty person ends the link.
  app.post("/owner/link", async (c) => {
    const input = z
      .strictObject({ email: rules.email, person: z.string().max(100) })
      .safeParse(await body(c));
    if (!input.success) return c.json({ error: "input" }, 400);
    const { email, person } = input.data;
    if (settings.owners.includes(email)) return c.json({ error: "self" }, 400);
    if (person) {
      const found = (await current(true))?.graph.people.find((p) => p.id === person);
      if (!found || isPrivate(person)) return c.json({ error: "person" }, 404);
      if (hasDied(found)) return c.json({ error: "deceased" }, 400);
      if ((await store.everyone()).some((p) => p.tree === person && p.email !== email))
        return c.json({ error: "taken" }, 409);
    }
    const p = await store.change(personId(email), (p) =>
      p.approvedAt ? { ...p, tree: person } : undefined,
    );
    return p ? c.json({ ok: true }) : c.json({ error: "unknown" }, 404);
  });
  // Each pick names a request and its time. A request that changed since it was shown is skipped.
  // One failure is reported on its own, so that codes already issued still reach the owner.
  const each = async (
    c: Context,
    work: (item: { id: string; at: number }) => Promise<object>,
  ) => {
    const input = picks.safeParse(await body(c));
    if (!input.success) return c.json({ error: "input" }, 400);
    const results = [];
    for (const item of input.data.items)
      try {
        results.push({ id: item.id, ...(await work(item)) });
      } catch (e) {
        note(e);
        results.push({ id: item.id, error: "save" });
      }
    return c.json({ results });
  };
  app.post("/owner/approve", (c) =>
    each(c, async ({ id, at }) => {
      const p = await store.change(id, (p) =>
        p.pending && p.pendingAt === at ? issue(p) : undefined,
      );
      return p ? { ticket: ticket(p) } : { error: "changed" };
    }),
  );
  app.post("/owner/reject", (c) =>
    each(c, async ({ id, at }) => {
      const p = await store.change(id, (p) =>
        !p.pending || p.pendingAt !== at
          ? undefined
          : p.pending === "access"
            ? "delete"
            : { ...p, pending: "" },
      );
      return p ? { rejected: true } : { error: "changed" };
    }),
  );
  app.post("/owner/code", async (c) => {
    const input = oneEmail.safeParse(await body(c));
    if (!input.success) return c.json({ error: "input" }, 400);
    const p = await store.change(personId(input.data.email), (p) =>
      p.approvedAt ? issue(p) : undefined,
    );
    return p
      ? c.json({ ticket: ticket(p) })
      : c.json({ error: "unknown" }, 404);
  });
  app.post("/owner/remove", async (c) => {
    const input = oneEmail.safeParse(await body(c));
    if (!input.success) return c.json({ error: "input" }, 400);
    const { email } = input.data;
    if (settings.owners.includes(email)) return c.json({ error: "self" }, 400);
    const p = await store.change(personId(email), (p) =>
      p.approvedAt ? "delete" : undefined,
    );
    if (!p) return c.json({ error: "unknown" }, 404);
    // Without the person no session is valid. This only tidies up.
    await store
      .endSessions(p.id)
      .catch(() => log("Old sessions were not deleted"));
    return c.json({ ok: true });
  });
  // The first code of the owner, for the address in the settings only and with the key only.
  app.post("/owner/start", async (c) => {
    if (!hasOwnerKey(c)) return c.json({ error: "owner" }, 403);
    const id = personId(settings.owner);
    await store.add({
      id,
      email: settings.owner,
      name: settings.language === "he" ? "בעל האתר" : "Site owner",
      about: "",
      country: "",
      pending: "access",
      pendingAt: now(),
      approvedAt: 0,
      tries: 0,
      used: false,
      password: "",
      epoch: "",
tree: "",
    });
    const p = await store.change(id, issue);
    return p ? c.json({ ticket: ticket(p) }) : c.json({ error: "save" }, 503);
  });

  // Only the kind of failure is logged: messages can hold an email or an address.
  const note = (e: unknown) => {
    const x = e as any;
    log(
      "Failed: " + [x?.name, x?.code, x?.statusCode].filter(Boolean).join(" "),
    );
  };
  app.notFound((c) => c.json({ error: "missing" }, 404));
  app.onError((e, c) => {
    note(e);
    return c.json({ error: "Please try again." }, 503);
  });
  return app;
}
