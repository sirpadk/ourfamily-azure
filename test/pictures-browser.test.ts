// Adding a picture, naming faces, approving and choosing a portrait, in a real browser.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { closeTo } from "../online/api/levels.ts";
import { sha256 } from "../online/api/crypto.ts";
import { openStore, personId } from "../online/api/store.ts";
import { buildOnline } from "../online/tools/build.ts";
import { startEmulator } from "../online/tools/emulator.ts";
import { fiction } from "../online/tools/fiction.ts";
import { newSettings } from "../online/tools/local-settings.ts";
import { pack } from "../online/tools/pack.ts";
import { serveOnline } from "../online/tools/serve.ts";
import { home } from "../src/files.ts";

const ports = { site: 8870, blob: 8871, queue: 8872, table: 8873 };
const local = newSettings(ports),
  origin = local.SITE_ORIGIN,
  shots = process.env.ONLINE_SHOTS;
let folder = "",
  browser: Browser,
  server: Awaited<ReturnType<typeof serveOnline>>,
  emulator: Awaited<ReturnType<typeof startEmulator>>;
before(async () => {
  mkdirSync(join(home, ".online"), { recursive: true });
  folder = mkdtempSync(join(home, ".online/test-"));
  [emulator, browser] = await Promise.all([
    startEmulator(local.STORAGE_ACCOUNT_KEY, ports),
    chromium.launch(process.platform === "win32" ? { channel: "msedge" } : {}),
    buildOnline(join(folder, "built")),
  ]);
  await pack(fiction(), local.STORAGE_CONNECTION);
  server = await serveOnline(join(folder, "built"), ports.site, local);
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  emulator?.stop();
  if (folder) rmSync(folder, { recursive: true, force: true });
});
const problems: string[] = [];
async function enter(email: string, name: string, tree: string, size = { width: 1280, height: 860 }) {
  const store = openStore(local.STORAGE_CONNECTION),
    id = personId(email);
  await store.add({
    id, email, name, about: "", country: "", pending: "", pendingAt: 1, approvedAt: 5, tries: 0, used: true,
    password: "set", epoch: "e", tree,
  });
  await store.addSession({ person: id, id: sha256(id), epoch: "e", expires: Date.now() + 1e8 });
  const context = await browser.newContext({ viewport: size, locale: "he-IL" });
  await context.addCookies([
    { name: "__Host-family", value: id + "." + id, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Strict" },
  ]);
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => {
    if (/Content Security Policy|Refused/.test(m.text())) problems.push(m.text());
  });
  page.on("dialog", (d) => d.accept());
  return page;
}
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: join(shots, name + ".png") });
};
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

test("a relative adds a picture, names the faces, and the owner approves it", async () => {
  const lea = await enter("lea@example.test", "לאה מרין", "marta"),
    tom = await enter("tom@example.test", "תום מרין", "luca", { width: 360, height: 740 }),
    owner = await enter(local.OWNER_EMAIL, "בעל האתר", "");
  const g = fiction().graph,
    far = [...closeTo(g, "luca")].find((id) => !closeTo(g, "marta").has(id))!;
  const name = (id: string) => g.people.find((p) => p.id === id)!.name;

  await lea.goto(origin + "/family/");
  await lea.getByRole("button", { name: /^(תמונות|Pictures)$/ }).click();
  await lea.waitForURL(/\/pictures\/$/);
  await lea.setInputFiles("#files", process.env.PICTURE || join(home, "test/fixtures/wedding.jpg"));
  await lea.locator(".upload input").fill("1951");
  await lea.locator(".upload textarea").fill("חתונה בחצר");
  await shot(lea, "pictures-upload");
  await lea.locator(".upload .solid").click();
  await lea.getByRole("button", { name: "זיהוי האנשים" }).click();
  await lea.locator("#viewer[open]").waitFor();
  const status = lea.locator(".search");
  await lea.waitForFunction(() => /[:.]/.test(document.querySelector(".search")?.textContent || "") && !/מחפש/.test(document.querySelector(".search")!.textContent!), undefined, { timeout: 60_000 });
  assert.match((await status.textContent())!, /נמצאו/, "the face search ran");
  if (process.env.PICTURE) console.log(await status.textContent());
  await shot(lea, "pictures-faces");
  const tag = async (page: Page, id: string, at: { x: number; y: number }) => {
    const free = page.locator(".frame:not(.named)").first();
    if (await free.count()) await free.click();
    else await page.locator(".frames").click({ position: at });
    await page.locator(".finder input").fill(name(id));
    await shot(page, "pictures-choose");
    await page.locator(".finder li button").first().click();
    await page.locator(".frame.named", { hasText: name(id) }).waitFor();
  };
  await tag(lea, "marta", { x: 60, y: 60 });
  await lea.getByRole("button", { name: "סיום" }).click();
  await shot(lea, "pictures-waiting");

  await owner.goto(origin + "/admin/");
  await owner.locator("#pictures a", { hasText: "1" }).click();
  await owner.locator("#gallery .state.waiting").waitFor();
  await owner.locator("#gallery a").click();
  await shot(owner, "pictures-approve");
  await owner.getByRole("button", { name: "אישור", exact: true }).click();
  await owner.getByRole("button", { name: "תמונה ראשית" }).click();
  await owner.locator(".crop").waitFor();
  await shot(owner, "pictures-portrait");
  await owner.getByRole("button", { name: "שמירה כתמונה ראשית" }).click();
  await owner.getByText("התמונה הראשית נשמרה").waitFor();

  // Tom is too far away, until Lea names somebody from his side.
  await tom.goto(origin + "/pictures/");
  await tom.locator("#empty").waitFor();
  assert.equal(await tom.locator("#gallery a").count(), 0);
  await lea.getByRole("button", { name: "זיהוי האנשים" }).click();
  await tag(lea, far, { x: 200, y: 90 });
  await lea.keyboard.press("Escape");
  await lea.locator("#viewer").waitFor({ state: "hidden" });
  await lea.locator("#gallery a").waitFor();
  await shot(lea, "pictures-gallery");
  await tom.reload();
  await tom.locator("#gallery a").click();
  await tom.locator("#viewer[open]").waitFor();
  await tom.waitForTimeout(300);
  assert.equal(await wide(tom), false);
  await shot(tom, "pictures-phone");
  await tom.getByRole("button", { name: "זיהוי האנשים" }).click();
  await tom.getByRole("button", { name: "סימון באמצע התמונה" }).click();
  await tom.locator(".finder").waitFor();
  await tom.waitForTimeout(300);
  await shot(tom, "pictures-phone-choose");
  await tom.getByRole("button", { name: "ביטול" }).click();

  // The card and the tree show it.
  await lea.goto(origin + "/family/#Tree/marta/person/marta");
  await lea.locator("dialog img[src*='/file/r-']").first().waitFor();
  await lea.waitForTimeout(500);
  await shot(lea, "pictures-card");
  await lea.goto(origin + "/family/#Tree/marta");
  await lea.reload();
  await lea.locator(".person[data-id=marta] img").waitFor();

  await lea.goto(origin + "/pictures/");
  await lea.click("#language");
  await lea.locator("#gallery a").click();
  await lea.getByRole("button", { name: "Delete the picture" }).click();
  await lea.locator("#gallery a").waitFor({ state: "detached" });
  await tom.goto(origin + "/pictures/");
  await tom.reload();
  await tom.locator("#empty").waitFor();
  assert.deepEqual(problems, []);
});
// phone.heic is made of invented colours and built like an iPhone picture: tiles, turned on its side,
// Display P3 colours, and a camera name with an invented place. This browser cannot read it by itself.
test("an iPhone HEIC picture becomes an upright JPG without place or camera", async () => {
  const mia = await enter("mia@example.test", "מיה מרין", "marta"),
    asked: string[] = [];
  mia.context().on("request", (r) => asked.push(new URL(r.url()).pathname));
  await mia.goto(origin + "/pictures/");
  assert.ok(!asked.some((p) => p.includes("/heic/")), "the reader is not loaded before it is needed");
  await mia.setInputFiles("#files", join(home, "test/fixtures/phone.heic"));
  const saved = mia.waitForResponse((r) => r.url().endsWith("/api/pictures/upload"), { timeout: 60_000 });
  await mia.locator(".upload .solid").click();
  const answer = await saved;
  assert.equal(answer.status(), 200);
  const { item } = await answer.json();
  await mia.waitForFunction(() => document.querySelector<HTMLImageElement>(".upload img")?.naturalWidth);
  await shot(mia, "pictures-heic");
  const seen = await mia.evaluate(async (id) => {
    const bytes = await (await fetch("/api/pictures/file/" + id)).arrayBuffer(),
      b = await createImageBitmap(new Blob([bytes])),
      c = Object.assign(document.createElement("canvas"), { width: b.width, height: b.height }),
      pen = c.getContext("2d")!;
    pen.drawImage(b, 0, 0);
    return {
      size: [b.width, b.height],
      text: new TextDecoder("latin1").decode(bytes),
      corners: [[20, 20], [b.width - 20, 20], [20, b.height - 20], [b.width - 20, b.height - 20]].map(([x, y]) => [
        ...pen.getImageData(x, y, 1, 1).data.slice(0, 3),
      ]),
    };
  }, item.id);
  assert.deepEqual(seen.size, [600, 900]);
  assert.ok(seen.text.startsWith("\u00ff\u00d8\u00ff"), "a JPG");
  assert.ok(!/SECRETPHONE|Exif/.test(seen.text));
  if (shots) console.log(seen.corners);
  const [blue, red, yellow, green] = seen.corners;
  assert.ok(blue[2] > 170 && blue[0] < 70, "blue " + blue);
  // 200 in Display P3 is about 217 in ordinary colours.
  assert.ok(red[0] >= 211 && red[1] < 60, "red " + red);
  assert.ok(yellow[0] > 220 && yellow[2] < 60, "yellow " + yellow);
  assert.ok(green[1] > 130 && green[0] < 40, "green " + green);

  // Something that only calls itself HEIC gets a clear answer.
  await mia.setInputFiles("#files", { name: "broken.heic", mimeType: "image/heic", buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic") });
  await mia.locator(".upload").last().locator(".solid").click();
  await mia.getByText("לא הצלחנו לקרוא את תמונת ה־HEIC הזאת").waitFor({ timeout: 30_000 });
  assert.deepEqual(problems, []);
});
