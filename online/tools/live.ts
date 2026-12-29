// The address and the owner key of the real site. Both stay in the git-ignored folder .online.
// Windows encrypts the key for this user (DPAPI). Elsewhere it is a file that only this user can read.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha256 } from "../api/crypto.ts";
import { privateFolder } from "./local-settings.ts";
const windows = process.platform === "win32";
export const keyFile = join(privateFolder, windows ? "owner-key.dpapi" : "owner-key");
export const siteFile = join(privateFolder, "site.json");
export function setLiveOrigin(text: string, file = siteFile) {
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (url?.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw Error("Give the address of the site only, like https://family.example.org");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ origin: url.origin }, null, 2) + "\n", { mode: 0o600 });
  return url.origin;
}
export function liveOrigin(file = siteFile): string {
  if (!existsSync(file))
    throw Error("Tell me the address of your site first: npm run owner live site https://family.example.org");
  return JSON.parse(readFileSync(file, "utf8")).origin;
}
// The text goes through stdin and stdout, so it never shows up in a list of processes.
function powershell(script: string, input: string) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    input,
    encoding: "utf8",
    windowsHide: true,
  });
  const out = r.stdout?.trim();
  if (r.status !== 0 || !out) throw Error("Windows could not encrypt or open the owner key.");
  return out;
}
const encrypt = (key: string) =>
  windows
    ? powershell(
        "[Console]::In.ReadLine() | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString",
        key + "\n",
      )
    : key;
const decrypt = (text: string) =>
  windows
    ? powershell(
        "[Net.NetworkCredential]::new('', ([Console]::In.ReadLine() | ConvertTo-SecureString)).Password",
        text + "\n",
      )
    : text;
export function liveKey(file = keyFile) {
  if (!existsSync(file))
    throw Error("There is no owner key on this computer yet: npm run owner live key");
  if (!windows) chmodSync(file, 0o600);
  return decrypt(readFileSync(file, "utf8").trim());
}
// Creates the key once and returns only its hash, which is what the site needs.
export function createLiveKey(file = keyFile) {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, encrypt(randomBytes(32).toString("base64url")) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  return sha256(liveKey(file));
}
