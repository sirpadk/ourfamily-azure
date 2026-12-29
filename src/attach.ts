// Local addition: save photos added on the private local site. Originals are never replaced.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, schemas, type Media } from "./graph.ts";
import { load, write } from "./files.ts";

const formats: Record<string, string> = {
  jpeg: ".jpg",
  png: ".png",
  webp: ".webp",
};
function replace(root: string, m: Media) {
  const file = join(root, "media", m.id + ".json"),
    tmp = join(root, "." + m.id + "-" + randomUUID() + ".tmp");
  write(tmp, m);
  renameSync(tmp, file);
}
// One portrait per person appears in the tree. The others stay as photos.
export function choosePortrait(root: string, id: string) {
  const { graph } = load(root);
  const chosen = graph.media.find((m) => m.id === id);
  check(
    chosen && chosen.people.length === 1 && chosen.kind !== "document",
    "Choose a photo of one person.",
  );
  if (chosen.kind !== "portrait") replace(root, { ...chosen, kind: "portrait" });
  for (const m of graph.media)
    if (
      m.id !== id &&
      m.kind === "portrait" &&
      m.people.length === 1 &&
      m.people[0] === chosen.people[0]
    )
      replace(root, { ...m, kind: "photo" });
}
export async function attach(root: string, form: FormData) {
  const { graph } = load(root);
  const upload = form.get("file");
  check(upload instanceof File && upload.size, "Choose a photo.");
  const people = String(form.get("people") ?? "")
    .split(",")
    .filter(Boolean);
  const event = String(form.get("event") ?? "");
  check(
    people.length && people.every((id) => graph.people.some((p) => p.id === id)),
    "Choose a person in the archive.",
  );
  check(
    !event || graph.events.some((e) => e.id === event),
    "Choose an event in the archive.",
  );
  const bytes = Buffer.from(await upload.arrayBuffer());
  const { default: sharp } = await import("sharp");
  const format = await sharp(bytes, { limitInputPixels: 80000000 })
    .metadata()
    .then(
      (m) => m.format ?? "",
      () => "",
    );
  check(Object.hasOwn(formats, format), "Use a JPG, PNG or WebP picture.");
  const id = "photo-" + randomUUID().slice(0, 8);
  const kind = String(form.get("kind"));
  const row = schemas.media.safeParse({
    id,
    filename: id + formats[format],
    sha256: createHash("sha256").update(bytes).digest("hex"),
    caption: form.get("caption"),
    people,
    ...(event && { events: [event] }),
    kind: kind === "portrait" ? "photo" : kind,
  });
  check(row.success, "Check the description and type.");
  const folder = join(root, "documents", id);
  check(!existsSync(folder), "Please try again.");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(join(folder, row.data.filename!), bytes, {
      flag: "wx",
      mode: 0o600,
    });
    write(join(root, "media", id + ".json"), row.data);
  } catch (e) {
    rmSync(folder, { recursive: true, force: true });
    throw e;
  }
  if (kind === "portrait") choosePortrait(root, id);
  return id;
}
