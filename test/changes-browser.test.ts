// Changing a card, sending a suggestion and deciding about it, in a real browser.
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

const ports = { site: 8880, blob: 8881, queue: 8882, table: 8883 };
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

test("a relative changes a card, suggests on another, and the owner decides", async () => {
  const lea = await enter("lea@example.test", "לאה מרין", "marta"),
    phone = await enter("nina@example.test", "נינה סרה", "nina", { width: 360, height: 740 }),
    owner = await enter(local.OWNER_EMAIL, "בעל האתר", "");
  const card = async (page: Page, id: string) => {
    await page.goto(origin + "/family/#Tree/" + id + "/person/" + id);
    await page.reload();
    await page.locator("dialog .editCard").waitFor();
  };
  const field = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(": " + name + "$") });
  // Her own card: saved at once.
  await lea.goto(origin + "/family/");
  await lea.locator(".explorer nav button").first().waitFor();
  await lea.waitForTimeout(600);
  await shot(lea, "changes-menu");
  assert.equal(await wide(lea), false);
  await card(lea, "marta");
  await lea.waitForTimeout(400);
  await shot(lea, "changes-card");
  await lea.getByRole("button", { name: "עריכה" }).click();
  await field(lea, "מקצוע").click();
  await lea.locator(".editForm input[name=value]").fill("מורה לפסנתר");
  await lea.locator(".editForm input[name=how]").fill("זאת אני");
  await shot(lea, "changes-edit");
  await lea.getByRole("button", { name: "שמירה" }).click();
  await lea.getByText("נשמר. המשפחה כבר רואה את זה.").waitFor();
  await lea.locator(".editLine", { hasText: "מורה לפסנתר" }).waitFor();
  // Something typed is not lost by a wrong key.
  await field(lea, "סיפור חיים").click();
  await lea.locator(".editForm textarea").fill("סיפור שעוד לא נשמר");
  lea.removeAllListeners("dialog");
  lea.once("dialog", (d) => d.dismiss());
  await lea.keyboard.press("Escape");
  assert.equal(await lea.locator(".editForm textarea").inputValue(), "סיפור שעוד לא נשמר");
  lea.on("dialog", (d) => d.accept());
  await lea.getByRole("button", { name: "סיום" }).click();
  await lea.locator(".given", { hasText: "מקצוע: נמסר מהמשפחה, לאה מרין" }).waitFor();
  // Her sister's card on a phone, by the sister of the person it is about: a suggestion.
  await card(phone, "marta");
  await phone.getByRole("button", { name: "הצעת שינוי" }).click();
  await field(phone, "מקצוע").click();
  await phone.locator(".editForm input[name=value]").fill("זמרת");
  await phone.waitForTimeout(300);
  await shot(phone, "changes-phone");
  assert.equal(await wide(phone), false);
  await phone.getByRole("button", { name: "שליחה לבדיקה" }).click();
  await phone.getByText(/נשלח\. בעל האתר/).waitFor();
  await phone.getByRole("button", { name: "הוספת משהו" }).click();
  await shot(phone, "changes-phone-add");
  await phone.getByRole("button", { name: "ילד או ילדה" }).click();
  await phone.locator(".editForm input[name=value]").fill("עדן סרה");
  await phone.locator(".editForm input[name=born]").fill("בקיץ");
  await phone.getByRole("button", { name: "שליחה לבדיקה" }).click();
  await phone.getByText(/שנה בת ארבע ספרות/).waitFor();
  await phone.locator(".editForm input[name=born]").fill("1980");
  await phone.getByRole("button", { name: "שליחה לבדיקה" }).click();
  await phone.locator(".said", { hasText: "נשלח" }).waitFor();
  await phone.getByRole("button", { name: "סיום" }).click();
  await phone.locator(".given .waits").first().waitFor();
  await shot(phone, "changes-phone-waiting");
  // The owner asks about one and accepts the other.
  await owner.goto(origin + "/admin/");
  await owner.locator("#changes a", { hasText: "2" }).click();
  await owner.locator(".change").nth(1).waitFor();
  await shot(owner, "changes-review");
  const about = owner.locator(".change", { hasText: "זמרת" });
  assert.match((await about.textContent())!, /מורה לפסנתר/);
  await about.getByRole("button", { name: "שאלה לשולח" }).click();
  await about.locator("textarea").fill("ממי שמעת?");
  await about.getByRole("button", { name: "שליחה" }).click();
  await owner.getByRole("heading", { name: "ממתינות לתשובה מהשולח" }).waitFor();
  await owner.locator(".change", { hasText: "עדן" }).getByRole("button", { name: "אישור" }).click();
  await owner.getByText("אין הצעות שממתינות לך.").waitFor();
  await phone.goto(origin + "/changes/");
  await phone.getByText("ממי שמעת?").waitFor();
  await shot(phone, "changes-phone-mine");
  assert.equal(await wide(phone), false);
  await phone.getByRole("button", { name: "התשובה שלך" }).click();
  await phone.locator(".change textarea").fill("מאמא");
  await phone.getByRole("button", { name: "שליחה" }).click();
  await phone.locator(".state.waiting").waitFor();
  await phone.getByRole("button", { name: "לכתוב הצעה" }).click();
  await phone.locator("#new textarea").fill("יש לי מכתבים ישנים");
  await phone.locator("#new .finder button").first().click();
  assert.equal(await phone.locator("#new textarea").inputValue(), "יש לי מכתבים ישנים");
  await phone.locator("#new .solid").click();
  await phone.getByText("נשלח. בעל האתר יבדוק את זה.").waitFor();
  await owner.reload();
  await owner.locator(".change", { hasText: "זמרת" }).getByRole("button", { name: "אישור" }).click();
  await owner.locator(".change", { hasText: "מכתבים" }).getByRole("button", { name: "טופל" }).click();
  await owner.getByText("אין הצעות שממתינות לך.").waitFor();
  await owner.locator("summary").click();
  await shot(owner, "changes-past");
  await card(lea, "marta");
  await lea.locator(".given", { hasText: "נינה סרה" }).waitFor();
  await lea.getByRole("button", { name: /עדן סרה/ }).first().waitFor();
  // Taking it back brings her own words back.
  await owner.locator(".change", { hasText: "זמרת" }).getByRole("button", { name: "ביטול השינוי" }).click();
  await owner.locator(".change", { hasText: "זמרת" }).getByText("בוטל").waitFor();
  await card(lea, "marta");
  await lea.locator(".given", { hasText: "לאה מרין" }).waitFor();
  assert.deepEqual(problems, []);
});
