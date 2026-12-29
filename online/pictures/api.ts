// The routes of the pictures. Every right is checked here on the server, on every request.
// Before approval only the uploader and the owner see a picture. Afterwards also everybody with full
// access to somebody who is named on it. Naming somebody new opens it to that person's family at once.
import type { Context } from "hono";
import { z } from "zod";
import { isPrivate } from "../../src/graph.ts";
import type { Answer, Parts } from "../api/app.ts";
import { familyView, type Account, type FamilyView } from "./family.ts";
import { cleanJpeg } from "./jpeg.ts";
import { choices } from "./labels.ts";
import { inHebrew } from "../changes/facts.ts";
import { limits, uploadBody } from "./limits.ts";
import { hash, newId, openPictures, type Picture, type Pictures, type Portrait, type Step, type Words } from "./store.ts";

const hour = 3_600_000;
export const uploads = {
  "/api/pictures/upload": uploadBody,
  "/api/owner/pictures/portrait": limits.thumbBytes + 20_000,
};
const recordId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
const key = z.string().regex(recordId);
// Control characters and marks that reverse the reading direction can disguise a text.
const tidy = (s: string) =>
  s.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
const words = {
  year: z.string().max(limits.year * 4).transform((s) => tidy(s).replace(/\s+/gu, " ")).pipe(z.string().max(limits.year)),
  text: z.string().max(limits.text * 4).transform(tidy).pipe(z.string().max(limits.text)),
};
const percent = z.number().min(0).max(100);
const spot = { x: percent, y: percent, w: percent.min(0.3), h: percent.min(0.3) };
const inside = (s: { x: number; y: number; w: number; h: number }) => s.x + s.w <= 100.01 && s.y + s.h <= 100.01;
const heic = (b: Buffer) =>
  b.toString("latin1", 4, 8) === "ftyp" && /hei|hev|mif1|msf1|avif/.test(b.toString("latin1", 8, 32));

const today = { he: "תמונה משפחתית", en: "Family photo" };
// What the family reads under a picture, in the tree and in the copy in the archive.
export const caption = (p: Words, hebrew: boolean) =>
  ([p.text.replace(/\s+/g, " "), p.year && "(" + p.year + ")"].filter(Boolean).join(" ") || today[hebrew ? "he" : "en"]).slice(0, 2000);
export function pictures(options: { storage: string; store?: Pictures }) {
  const store = options.store || openPictures(options.storage);
  // Only people who asked not to appear are on it.
  const hiddenOnly = (v: FamilyView, p: Picture) => p.tags.length > 0 && p.tags.every((t) => !!v.veil?.ids.has(t.person));
  // The same picture without the names of people who are hidden.
  const veiled = ({ veil }: FamilyView, p: Picture): Picture => {
    if (!veil) return p;
    const clean = p.tags.some((t) => veil.ids.has(t.person)) ? veil.scrub.near : veil.scrub.far;
    return {
      ...p, by: veil.by(p.account, p.by), text: clean(p.text), ...(p.next && { next: { ...p.next, text: clean(p.next.text) } }),
      tags: p.tags.filter((t) => !veil.ids.has(t.person)).map((t) => ({ ...t, by: veil.by(t.account, t.by) })),
    };
  };
  // An approved picture is open to whoever has full access to at least one person on it. Without a
  // name on it, it stays with the uploader and the owner.
  const sees = (v: FamilyView, s: Account, p?: Picture): p is Picture =>
    !!p &&
    p.state !== "deleting" &&
    !hiddenOnly(v, p) &&
    (s.owner ||
      p.account === s.person.id ||
      (p.state === "approved" && p.tags.some((t) => v.open(t.person))));
  // A portrait goes with its picture and with the name on it.
  const portraitsOf = (v: FamilyView, s: Account, all: Picture[], rows: Portrait[]) => {
    const found = new Map(all.map((p) => [p.id, p]));
    return rows.filter((r) => {
      const p = found.get(r.picture);
      return (
        v.open(r.person) && p?.state === "approved" && sees(v, s, p) && p.tags.some((t) => t.person === r.person)
      );
    });
  };
  return {
    uploads,
    store,
    extend: (parts: Parts) => routes(parts),
    // Puts the approved pictures into the answer of the tree, so cards and faces show them.
    async dress(answer: Answer, s: Account): Promise<Answer> {
      const all = await store.all();
      if (!all.length) return answer;
      const v = familyView(answer),
        portraits = portraitsOf(v, s, all, await store.portraits()),
        replaced = new Set(portraits.map((r) => r.person)),
        english = answer.english && { ...answer.english, [today.he]: today.en };
      const shown = all.filter((p) => p.state === "approved" && sees(v, s, p)).map((p) => veiled(v, p));
      const media = [
        ...answer.graph.media.map((m) =>
          m.kind === "portrait" && m.people.length === 1 && replaced.has(m.people[0])
            ? { ...m, kind: "photo" as const }
            : m,
        ),
        ...shown.map((p) => ({
          id: p.id,
          filename: p.id + ".jpg",
          kind: "photo" as const,
          caption: caption(p, inHebrew(answer.graph)),
          people: p.tags.map((t) => t.person).filter((id) => v.known.has(id)),
        })),
        ...portraits.map((r) => ({
          id: r.file,
          filename: r.file + ".jpg",
          kind: "portrait" as const,
          caption: v.graph.people.find((p) => p.id === r.person)!.name,
          people: [r.person],
          derivedFrom: { media: r.picture },
        })),
      ];
      return {
        ...answer,
        graph: { ...answer.graph, media },
        attached: [...answer.attached, ...shown.map((p) => p.id), ...portraits.map((r) => r.file)],
        ...(english && { english }),
      };
    },
  };

  function routes({ app, now, signedIn, locked, allow, family: answerFor }: Parts) {
    const family = async (s: Account) => {
      const a = await answerFor(s);
      return a && familyView(a);
    };
    const input = (c: Context) => c.json({ error: "input" }, 400);
    const missing = (c: Context) => c.json({ error: "missing" }, 404);
    const slow = (c: Context) => c.json({ error: "slow" }, 429);
    const body = (c: Context) => c.req.json().catch(() => undefined);
    const closed = (c: Context) => c.json({ error: "Unable to open this record." }, 503);
    const send = (bytes: Buffer | undefined, c: Context) =>
      bytes
        ? new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Content-Disposition": "inline" } })
        : missing(c);
    const step = (s: Account, what: string, more: Partial<Step> = {}): Step => ({
      at: now(),
      account: s.person.id,
      by: s.person.name,
      what,
      ...more,
    });
    type Work = (c: Context, s: Account, v: FamilyView) => Promise<Response>;
    const member = (work: Work, kind?: string, max = limits.editsPerHour) => async (c: Context) => {
      const s = await signedIn(c);
      if (!s) return locked(c);
      if (kind && !(await allow(c, kind, s.person.id, max, hour))) return slow(c);
      const v = await family(s);
      return v ? work(c, s, v) : closed(c);
    };
    // app.ts has already checked the owner for every /owner address. His script has no account.
    const owner = (work: Work) => async (c: Context) => {
      const s: Account = { person: (await signedIn(c))?.person || { id: "owner", name: "" }, owner: true };
      const v = await family(s);
      return v ? work(c, s, v) : closed(c);
    };
    // One picture as this person may see it.
    const shape = (whole: Picture, s: Account, v: FamilyView) => {
      const p = veiled(v, whole);
      const mine = p.account === s.person.id;
      return {
        id: p.id,
        state: p.state,
        rev: p.rev,
        mine,
        by: p.by,
        at: p.at,
        year: p.year,
        text: p.text,
        width: p.width,
        height: p.height,
        ...((mine || s.owner) && p.next && { next: p.next }),
        tags: p.tags
          .filter((t) => s.owner || v.known.has(t.person))
          .map(({ id, person, x, y, w, h, by, at }) => ({
            id,
            person,
            x,
            y,
            w,
            h,
            ...(s.owner && { by, at, ...(!v.known.has(person) && { gone: true }) }),
          })),
      };
    };
    const one = (c: Context, p: Picture, s: Account, v: FamilyView) =>
      // Removing a name can close the picture for the very person who removed it.
      c.json(sees(v, s, p) ? { item: shape(p, s, v) } : { closed: true });

    app.get(
      "/pictures",
      member(async (c, s, v) => {
        const all = await store.all(),
          items = all.filter((p) => sees(v, s, p));
        return c.json({
          owner: s.owner,
          self: v.veil?.ids.get(s.person.tree || "") || s.person.tree || "",
          limits: { fileBytes: limits.fileBytes, side: limits.side, thumbSide: limits.thumbSide, portraitSide: limits.portraitSide, year: limits.year, text: limits.text },
          people: choices(v.graph),
          items: items.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).map((p) => shape(p, s, v)),
          ...(s.owner && { portraits: portraitsOf(v, s, all, await store.portraits()) }),
        });
      }),
    );
    for (const kind of ["file", "thumb"] as const)
      app.get(
        "/pictures/" + kind + "/:id",
        member(async (c, s, v) => {
          const id = c.req.param("id") || "";
          const p = recordId.test(id) ? await store.picture(id) : undefined;
          if (!sees(v, s, p)) return missing(c);
          return send(await store.bytes(kind + "s/" + p.file), c);
        }),
      );
    // The viewer asks for every picture at the same address. The archive answers for its own.
    app.get("/file/:id", async (c, next) => {
      const id = c.req.param("id");
      if (!/^(pic|r)-[a-f0-9]{32}$/.test(id)) return next();
      const show = member(async (c, s, v) => {
        if (id.startsWith("r-")) {
          const r = portraitsOf(v, s, await store.all(), await store.portraits()).find((r) => r.file === id);
          return r ? send(await store.bytes("portraits/" + r.file), c) : missing(c);
        }
        const p = await store.picture(id);
        if (!sees(v, s, p) || p.state !== "approved") return missing(c);
        return send(await store.bytes((c.req.query("preview") === "1" ? "thumbs/" : "files/") + p.file), c);
      });
      return show(c);
    });

    // The browser already made the picture small and clean. The server trusts none of that.
    const small = (bytes: Buffer, side: number) => {
      const t = cleanJpeg(bytes);
      if (Math.max(t.width, t.height) > side) throw Error("format");
      return t.bytes;
    };
    const part = async (form: FormData, name: string) => {
      const f = form.get(name);
      return f instanceof File ? Buffer.from(await f.arrayBuffer()) : undefined;
    };
    app.post(
      "/pictures/upload",
      member(
        async (c, s, v) => {
          if ((await store.total()) >= limits.total) return c.json({ error: "full" }, 409);
          const form = await c.req.formData().catch(() => undefined);
          const data = z
            .strictObject({ key: z.string().regex(/^[a-f0-9]{32}$/), ...words })
            .safeParse({ key: form?.get("key"), year: form?.get("year") ?? "", text: form?.get("text") ?? "" });
          const file = form && (await part(form, "file")),
            thumb = form && (await part(form, "thumb"));
          if (!data.success || !file || !thumb) return input(c);
          if (file.length > limits.fileBytes || thumb.length > limits.thumbBytes) return c.json({ error: "large" }, 413);
          if (heic(file)) return c.json({ error: "heic" }, 400);
          let checked: ReturnType<typeof cleanJpeg>, preview: Buffer;
          try {
            checked = cleanJpeg(file);
            preview = small(thumb, limits.thumbSide);
          } catch {
            return c.json({ error: "format" }, 400);
          }
          if (Math.max(checked.width, checked.height) > limits.side) return c.json({ error: "pixels" }, 413);
          const p: Picture = {
            // The same upload sent again after a lost answer gets the same name.
            id: "pic-" + hash(s.person.id + "/" + data.data.key).slice(0, 32),
            state: "waiting",
            rev: 1,
            account: s.person.id,
            by: s.person.name,
            at: now(),
            year: data.data.year,
            text: data.data.text,
            file: newId("f"),
            size: checked.bytes.length,
            sha256: hash(checked.bytes),
            thumbSha256: hash(preview),
            width: checked.width,
            height: checked.height,
            tags: [],
          };
          const saved = await store.add(p, checked.bytes, preview, limits.total, s.owner ? Infinity : limits.each);
          if (saved === "full" || saved === "quota") return c.json({ error: saved }, 409);
          const kept = saved === "exists" ? await store.picture(p.id) : p;
          return sees(v, s, kept) ? one(c, kept, s, v) : missing(c);
        },
        "picture-upload",
        limits.uploadsPerHour,
      ),
    );
    const edit = (work: Work) => member(work, "picture-edit");
    const answer = (c: Context, r: Picture | string, s: Account, v: FamilyView) =>
      typeof r === "string" ? c.json({ error: r }, r === "missing" ? 404 : r === "yours" ? 403 : 409) : one(c, r, s, v);
    app.post(
      "/pictures/text",
      edit(async (c, s, v) => {
        const data = z.strictObject({ id: key, ...words }).safeParse(await body(c));
        if (!data.success) return input(c);
        const { id, year, text } = data.data;
        const r = await store.change<"missing" | "yours">(id, (p) => {
          if (!sees(v, s, p)) return "missing";
          if (!s.owner && p.account !== s.person.id) return "yours";
          const { next: _, ...rest } = p,
            same = p.year === year && p.text === text;
          // What the family already reads stays until the owner approves the new text.
          if (p.state === "approved" && !s.owner)
            return {
              picture: same ? rest : { ...p, next: { year, text, at: now() } },
              step: step(s, "text-suggested"),
            };
          return { picture: { ...rest, year, text }, step: step(s, "text") };
        });
        return answer(c, r, s, v);
      }),
    );
    app.post(
      "/pictures/tag",
      edit(async (c, s, v) => {
        const data = z.strictObject({ id: key, person: key, ...spot }).refine(inside).safeParse(await body(c));
        if (!data.success) return input(c);
        const { id, person, ...at } = data.data;
        if (!v.known.has(person) || isPrivate(person)) return c.json({ error: "person" }, 400);
        const tag = { id: newId("t"), person, ...at, account: s.person.id, by: s.person.name, at: now() };
        const r = await store.change<"missing" | "already" | "many">(id, (p) => {
          if (!sees(v, s, p)) return "missing";
          if (p.tags.some((t) => t.person === person)) return "already";
          if (p.tags.length >= limits.tagsPerPicture) return "many";
          return { picture: { ...p, tags: [...p.tags, tag] }, step: step(s, "tag", { person, tag: tag.id }) };
        });
        return answer(c, r, s, v);
      }),
    );
    app.post(
      "/pictures/untag",
      edit(async (c, s, v) => {
        const data = z.strictObject({ id: key, tag: key }).safeParse(await body(c));
        if (!data.success) return input(c);
        const r = await store.change<"missing" | "changed">(data.data.id, (p) => {
          if (!sees(v, s, p)) return "missing";
          const t = p.tags.find((t) => t.id === data.data.tag);
          if (!t || (!s.owner && !v.known.has(t.person))) return "changed";
          return {
            picture: { ...p, tags: p.tags.filter((x) => x !== t) },
            step: step(s, "untag", { person: t.person, tag: t.id }),
          };
        });
        return answer(c, r, s, v);
      }),
    );
    app.post(
      "/pictures/delete",
      edit(async (c, s, v) => {
        const data = z.strictObject({ id: key }).safeParse(await body(c));
        if (!data.success) return input(c);
        const r = await store.change<"missing" | "yours">(data.data.id, (p) => {
          if (!sees(v, s, p)) return "missing";
          if (!s.owner && p.account !== s.person.id) return "yours";
          return { picture: { ...p, state: "deleting" }, step: step(s, "delete") };
        });
        if (typeof r === "string") return answer(c, r, s, v);
        // It is already gone for everybody. If the files resist now, the next tidy() removes them.
        const done = await store.finish(r.id).then(
          () => true,
          () => false,
        );
        return c.json({ ok: true, ...(!done && { later: true }) });
      }),
    );

    app.get(
      "/owner/pictures",
      owner(async (c, s, v) => {
        // Also the moment to complete deletions that stopped half way.
        await store.tidy(now()).catch(() => {});
        const items = (await store.all()).filter((p) => p.state !== "deleting" && !hiddenOnly(v, p)).sort((a, b) => a.at - b.at);
        return c.json({
          at: now(),
          items: items.map((p) => ({ ...shape(p, s, v), sha256: p.sha256 })),
          total: items.length,
          max: limits.total,
        });
      }),
    );
    app.get(
      "/owner/pictures/history",
      owner(async (c, _, { veil }) =>
        c.json({
          items: (await store.history())
            .filter((l) => !l.person || !veil?.ids.has(l.person))
            .map((l) => ({ ...l, by: veil?.by(l.account, l.by) ?? l.by })),
        }),
      ),
    );
    app.get("/owner/pictures/file/:id", async (c) => {
      const id = c.req.param("id") || "",
        p = recordId.test(id) ? await store.picture(id) : undefined;
      return p && p.state !== "deleting" ? send(await store.bytes("files/" + p.file), c) : missing(c);
    });
    // Approving publishes the picture with its text, its year and its names, as they were shown.
    app.post(
      "/owner/pictures/decide",
      owner(async (c, s, v) => {
        const data = z
          .strictObject({ id: key, rev: z.number().int(), to: z.enum(["approved", "rejected"]) })
          .safeParse(await body(c));
        if (!data.success) return input(c);
        const { id, rev, to } = data.data;
        const r = await store.change<"changed">(id, (p) =>
          p.rev !== rev || p.state === to ? "changed" : { picture: { ...p, state: to }, step: step(s, to) },
        );
        return answer(c, r, s, v);
      }),
    );
    // The newer text of a picture that is already approved.
    app.post(
      "/owner/pictures/words",
      owner(async (c, s, v) => {
        const data = z.strictObject({ id: key, at: z.number(), accept: z.boolean() }).safeParse(await body(c));
        if (!data.success) return input(c);
        const { id, at, accept } = data.data;
        const r = await store.change<"changed">(id, ({ next, ...p }) => {
          if (next?.at !== at) return "changed";
          const text: Words = accept ? { year: next.year, text: next.text } : { year: p.year, text: p.text };
          return { picture: { ...p, ...text }, step: step(s, accept ? "text-approved" : "text-rejected") };
        });
        return answer(c, r, s, v);
      }),
    );
    // The owner's browser cuts the square out. The place is kept, so it can be changed later.
    app.post(
      "/owner/pictures/portrait",
      owner(async (c, s, v) => {
        const form = await c.req.formData().catch(() => undefined);
        const number = (name: string) => Number(form?.get(name) || NaN);
        const data = z
          .strictObject({ person: key, picture: key, ...spot })
          .refine(inside)
          .safeParse({
            person: form?.get("person"),
            picture: form?.get("picture"),
            x: Number(form?.get("x") ?? NaN),
            y: Number(form?.get("y") ?? NaN),
            w: number("w"),
            h: number("h"),
          });
        const image = form && (await part(form, "image"));
        if (!data.success || !image) return input(c);
        if (!v.known.has(data.data.person) || isPrivate(data.data.person)) return c.json({ error: "person" }, 400);
        let cut: Buffer;
        try {
          cut = small(image, limits.portraitSide);
        } catch {
          return c.json({ error: "format" }, 400);
        }
        const r = await store.setPortrait(
          { ...data.data, file: newId("r"), sha256: hash(cut), at: now() },
          cut,
          step(s, "portrait", { person: data.data.person }),
        );
        return r === "ok" ? c.json({ ok: true }) : c.json({ error: "unapproved" }, 409);
      }),
    );
    app.post(
      "/owner/pictures/portrait/clear",
      owner(async (c, s) => {
        const data = z.strictObject({ person: key }).safeParse(await body(c));
        if (!data.success) return input(c);
        const done = await store.clearPortrait(data.data.person, step(s, "portrait-cleared", { person: data.data.person }));
        return done ? c.json({ ok: true }) : missing(c);
      }),
    );
  }
}
