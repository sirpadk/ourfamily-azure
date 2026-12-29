// The whole login in a real browser, against the same bundle that is published.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { buildOnline } from "../online/tools/build.ts";
import { startEmulator } from "../online/tools/emulator.ts";
import { fiction } from "../online/tools/fiction.ts";
import { newSettings } from "../online/tools/local-settings.ts";
import { run } from "../online/tools/owner.ts";
import { pack } from "../online/tools/pack.ts";
import { serveOnline } from "../online/tools/serve.ts";
import { home } from "../src/files.ts";

const ports = { site: 8860, blob: 8861, queue: 8862, table: 8863 };
const local = newSettings(ports),
  origin = local.SITE_ORIGIN,
  shots = process.env.ONLINE_SHOTS;
let folder = "",
  browser: Browser,
  server: Awaited<ReturnType<typeof serveOnline>>,
  emulator: Awaited<ReturnType<typeof startEmulator>>;
before(async () => {
  // Inside the project, so that the bundle resolves @azure/functions-core like on Azure.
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
async function script(...args: string[]) {
  const lines: string[] = [];
  await run(
    args,
    { origin, key: local.OWNER_KEY, listFile: join(folder, "list.json") },
    (s) => lines.push(s),
  );
  return lines.join("\n");
}
const codeIn = (text: string) => text.match(/Code: (\d{6})/)![1];
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: join(shots, name + ".png") });
};
async function visit(size = { width: 1280, height: 860 }) {
  const context = await browser.newContext({ viewport: size, locale: "he-IL" });
  const page = await context.newPage(),
    problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => {
    if (/Content Security Policy|Refused/.test(m.text()))
      problems.push(m.text());
  });
  return { page, context, problems };
}
async function fill(page: Page, form: string, values: Record<string, string>) {
  for (const [k, v] of Object.entries(values))
    await page.fill(`#${form} [name=${k}]`, v);
  await shot(page, "form-" + form);
  await page.click(`#${form} button.solid`);
}
const password = "four quiet river stones";

test("a relative asks for access and gets in, and the owner manages it", async () => {
  const { page, context, problems } = await visit();
  await page.goto(origin + "/family/");
  await page.waitForURL(origin + "/");
  await page.waitForSelector("#login:not([hidden])");
  await shot(page, "login");
  await page.click('#login a[href="#request"]');
  await fill(page, "request", {
    name: "נועה מרין",
    email: "noa@example.test",
    about: "הבת של רוזה",
  });
  await page.waitForSelector("#done:not([hidden])");
  await shot(page, "sent");

  assert.match(await script("list"), /1\s+נועה מרין\s+noa@example\.test/);
  await assert.rejects(script("approve", "1", "is", "nobody"), /Nothing was changed/);
  assert.match(await script("list"), /הבת של רוזה/, "still waiting");
  const code = codeIn(await script("approve", "1"));
  await page.goto(origin + "/#code");
  await page.reload();
  const values = { email: "noa@example.test", code, password, again: password };
  await fill(page, "code", { ...values, again: "something else entirely" });
  await page.waitForSelector('#code [role="alert"]:not([hidden])');
  await fill(page, "code", {
    ...values,
    code: code === "000000" ? "000001" : "000000",
  });
  await page.waitForSelector("#code button:enabled");
  await shot(page, "code");
  await fill(page, "code", values);
  await page.waitForSelector("#done:not([hidden])");
  await page.click("#done a");

  await fill(page, "login", {
    email: "noa@example.test",
    password: "wrong password here",
  });
  await page.waitForSelector('#login [role="alert"]:not([hidden])');
  await page.check("#login [name=remember]");
  await fill(page, "login", { email: "noa@example.test", password });
  await page.waitForURL(/\/family\//);
  await page.getByText("Marin").first().waitFor();
  await page.waitForTimeout(800);
  await shot(page, "family");
  const cookie = (await context.cookies()).find(
    (c) => c.name === "__Host-family",
  )!;
  assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === "Strict");
  assert.ok(cookie.expires > Date.now() / 1000 + 29 * 86400);
  assert.equal(await page.locator('a[href="/admin/"]').count(), 0);
  await page.goto(origin + "/admin/");
  await page.waitForURL(/\/family\//);
  // Not linked yet: the whole tree, and no card opens.
  const tabs = page.locator("main.explorer > header nav button");
  await page.locator('.fanPerson[data-name="Rosa Marin"]').waitFor();
  assert.equal(await tabs.count(), 5, "tree, pictures, suggestions, invite and privacy");
  await page.locator('.fanPerson[data-name="Ada Bellini"]').press("Enter");
  await page.waitForURL(/\/ada$/);
  assert.equal(await page.locator("dialog").count(), 0);
  await page.goto(origin + "/family/#Fan/rosa/person/ada");
  await page.reload();
  await page.locator(".fanPerson").first().waitFor();
  assert.equal(await page.locator("dialog").count(), 0);

  // The owner, in another browser.
  const own = await visit();
  await own.page.goto(origin + "/#code");
  const start = codeIn(await script("start"));
  const email = local.OWNER_EMAIL;
  await fill(own.page, "code", {
    email,
    code: start,
    password,
    again: password,
  });
  await own.page.waitForSelector("#done:not([hidden])");
  await own.page.click("#done a");
  await fill(own.page, "login", { email, password });
  await own.page.waitForURL(/\/family\//);
  await own.page.click('a[href="/admin/"]');
  const row = own.page.locator("#people li", { hasText: "noa@example.test" });
  await row.waitFor();
  await row.locator("select").selectOption("marta");
  await own.page.waitForResponse((r) => r.url().endsWith("/owner/people"));
  await own.page.waitForFunction(
    () => document.querySelector<HTMLSelectElement>("#people select")?.value === "marta",
  );
  await shot(own.page, "admin");
  // Linked: her own card opens, her great-grandmother's does not.
  await page.goto(origin + "/family/#Tree/rosa");
  await page.reload();
  await page.locator('.person[data-id="marta"]').press("Enter");
  await page.locator("dialog").waitFor();
  await shot(page, "own-card");
  await page.goto(origin + "/family/");
  await page.locator('.fanPerson[data-depth="0"][data-name="Marta Serra"]').waitFor();
  await shot(page, "own-fan");
  // Somebody without parents in the archive starts in the classic tree.
  await page.route("**/api/tree", async (route) => {
    const answer = await route.fetch(),
      data = await answer.json();
    data.graph.root = "luca";
    await route.fulfill({ response: answer, json: data });
  });
  await page.goto(origin + "/privacy/");
  await page.goto(origin + "/family/");
  await page.locator('.person.chosen[data-id="luca"]').waitFor();
  await page.unroute("**/api/tree");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(500);
  await shot(page, "phone-menu");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const tab of await tabs.all()) {
    // The menu itself scrolls sideways.
    await tab.scrollIntoViewIfNeeded();
    const box = (await tab.boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= 360, "the menu fits a phone");
    assert.ok(await tab.evaluate((b) => b.scrollWidth <= b.clientWidth + 1), "no cut word");
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await tabs.nth(-2).click();
  await page.waitForURL(/\/invite\/$/);
  await page.locator('article[lang="he"] [data-copy]').click();
  await page.getByText("הועתק").waitFor();
  assert.ok((await page.evaluate(() => navigator.clipboard.readText())).endsWith(origin + "/#request"));
  if (shots) await page.screenshot({ path: join(shots, "invite.png"), fullPage: true });
  await page.goto(origin + "/family/");
  await tabs.last().click();
  await page.waitForURL(/\/privacy\/$/);
  await page.locator('article[lang="he"]').waitFor();
  await shot(page, "privacy");
  await page.click("#language");
  await page.locator('article[lang="en"]').waitFor();
  await shot(page, "privacy-english");
  await page.click("#language");
  await page.goto(origin + "/family/#Tree/marta");
  await page.reload();
  await page.locator('.person[data-id="clara"]').press("Enter");
  await page.waitForURL(/\/clara$/);
  assert.equal(await page.locator("dialog").count(), 0);
  await shot(page, "member-tree");
  own.page.once("dialog", (d) => d.accept());
  await row.locator("button").last().click();
  await row.waitFor({ state: "detached" });
  await own.page.click("#logout");
  await own.page.waitForSelector("#login:not([hidden])");
  assert.equal(
    (await own.page.request.get(origin + "/api/owner/people")).status(),
    401,
  );

  // Removed while signed in: the next visit asks for a login.
  await page.goto(origin + "/family/");
  await page.waitForSelector("#login:not([hidden])");
  assert.deepEqual([...problems, ...own.problems], []);
});

test("the login fits a phone and switches language", async () => {
  const { page, problems } = await visit({ width: 360, height: 740 });
  await page.goto(origin);
  await page.waitForSelector("#login:not([hidden])");
  await shot(page, "phone");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.click("#language");
  await page.waitForTimeout(300);
  await shot(page, "phone-english");
  assert.equal(await page.getAttribute("html", "dir"), "ltr");
  assert.equal(
    await page.textContent("#login h1"),
    "Sign in to the family site",
  );
  assert.deepEqual(problems, []);
});
