// npm run online: the whole login site on this computer, with an invented family.
import { join } from "node:path";
import { buildOnline, output } from "./build.ts";
import { startEmulator, inUse } from "./emulator.ts";
import { fiction } from "./fiction.ts";
import { localSettings, ports, privateFolder } from "./local-settings.ts";
import { pack } from "./pack.ts";
import { serveOnline } from "./serve.ts";
if (await inUse(ports.site, "localhost")) {
  console.error("The site is already running at http://localhost:" + ports.site);
  process.exit(1);
}
const settings = localSettings();
console.log("Preparing the site...");
await buildOnline();
const emulator = await startEmulator(
  settings.STORAGE_ACCOUNT_KEY,
  ports,
  join(privateFolder, "storage"),
);
await pack(fiction(), settings.STORAGE_CONNECTION);
await serveOnline(output, ports.site, settings);
emulator.child.once("exit", () => {
  console.error("The storage emulator stopped, so the site stops too.");
  process.exit(1);
});
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => process.exit(0));
console.log(
  [
    "",
    "The site is open at " + settings.SITE_ORIGIN,
    "The family shown there is invented. Keep this window open. Ctrl+C stops the site.",
    "",
    "In a second window, in the same folder:",
    "  npm run owner start           a first code for the owner, " + settings.OWNER_EMAIL,
    "  npm run owner list            who asked for access",
    "  npm run owner approve all     or: npm run owner approve 2 and 3",
  ].join("\n"),
);
