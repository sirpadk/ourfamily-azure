// Asking not to appear in the tree, and the owner who decides about it, in a real browser.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { sha256 } from "../online/api/crypto.ts";
import { openStore, personId } from "../online/api/store.ts";
import { buildOnline } from "../online/tools/build.ts";
import { startEmulator } from "../online/tools/emulator.ts";
import { fiction } from "../online/tools/fiction.ts";
import { newSettings } from "../online/tools/local-settings.ts";
import { pack } from "../online/tools/pack.ts";
import { serveOnline } from "../online/tools/serve.ts";
import { home } from "../src/files.ts";

const ports = { site: 8890, blob: 8891, queue: 8892, table: 8893 };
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
  context.setDefaultTimeout(8000);
  await context.addInitScript(() => localStorage.setItem("family.language", "he"));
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

test("a relative hides, is declined, asks again and changes their mind", async () => {
  const marta = await enter("marta@example.test", "מרתה סרה", "marta", { width: 360, height: 740 }),
    nina = await enter("nina@example.test", "נינה סרה", "nina"),
    owner = await enter(local.OWNER_EMAIL, "בעל האתר", "");
  const limb = (page: Page) => page.locator(".person", { hasText: "אדם פרטי" });
  const tree = async (page: Page) => {
    await page.goto(origin + "/family/#Tree/rosa");
    await page.reload();
    await page.locator(".person[data-id=rosa]").waitFor();
  };
  await marta.goto(origin + "/privacy/");
  await marta.locator('article[lang=he] a[href="/hide/"]').click();
  await marta.getByRole("heading", { name: "לא להופיע בעץ בשם" }).waitFor();
  await shot(marta, "hide-ask");
  assert.equal(await wide(marta), false);
  await marta.getByRole("button", { name: "להסתיר אותי" }).click();
  await marta.getByText("אתם מוסתרים. הבקשה מחכה לבעל האתר.").waitFor();
  await shot(marta, "hide-waiting");
  // For a relative and for the owner there is a place without a name, and no card behind it.
  for (const page of [nina, owner]) {
    await tree(page);
    await limb(page).first().waitFor();
    assert.equal(await page.getByText("Marta Serra").count(), 0);
    await limb(page).first().click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator("dialog[open]").count(), 0);
  }
  await shot(nina, "hide-tree");
  await owner.goto(origin + "/admin/");
  await owner.getByRole("link", { name: "בקשות שמחכות להחלטה: 1" }).click();
  await owner.getByRole("heading", { name: "Marta Serra" }).waitFor();
  await shot(owner, "hide-owner");
  assert.equal(await wide(owner), false);
  await owner.getByRole("button", { name: "לדחות ולהחזיר לעץ" }).click();
  await owner.locator("textarea").fill("נדבר קודם בטלפון");
  await owner.getByRole("button", { name: "לדחות את הבקשה" }).click();
  await owner.getByText("אין בקשות פתוחות.").waitFor();
  await marta.reload();
  await marta.getByText("נדבר קודם בטלפון").waitFor();
  await shot(marta, "hide-declined");
  await tree(nina);
  assert.equal(await limb(nina).count(), 0);
  // Asked again: hidden only after the approval, and still possible to take back.
  await marta.getByRole("button", { name: "לשלוח בקשה חדשה" }).click();
  await marta.getByText("הבקשה החדשה מחכה לבעל האתר").waitFor();
  await owner.reload();
  await owner.getByRole("heading", { name: "Marta Serra" }).waitFor();
  const papers = owner.locator(".paper-choice");
  if (await papers.count()) {
    await owner.getByRole("button", { name: "לאשר את המחיקה" }).click();
    await owner.getByText("צריך להחליט על כל מסמך לפני האישור.").waitFor();
    for (const p of await papers.all()) await p.getByLabel("להשאיר את המסמך כמו שהוא").check();
  }
  await owner.getByRole("button", { name: "לאשר את המחיקה" }).click();
  await owner.getByText("אושר, עוד לא נמחק").waitFor();
  await marta.reload();
  await marta.getByRole("button", { name: "התחרטתי, לבטל את הבקשה" }).click();
  await marta.getByRole("button", { name: "להסתיר אותי" }).waitFor();
  await tree(nina);
  assert.equal(await limb(nina).count(), 0);
  // In English as well.
  await marta.getByRole("button", { name: "English" }).click();
  await marta.getByRole("heading", { name: "Not to appear by name" }).waitFor();
  assert.deepEqual(problems, []);
});
