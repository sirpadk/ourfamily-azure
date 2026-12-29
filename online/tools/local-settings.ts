// Throwaway settings for this computer, created once in the git-ignored folder .online.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { home } from "../../src/files.ts";
import { sha256 } from "../api/crypto.ts";
export const privateFolder = join(home, ".online");
export const settingsFile = join(privateFolder, "settings.json");
export type Ports = { site: number; blob: number; queue: number; table: number };
// Another base keeps two copies of the software apart.
const base = Number(process.env.ONLINE_PORT || 8830);
export const ports: Ports = {
  site: base,
  blob: base + 1,
  queue: base + 2,
  table: base + 3,
};
export type LocalSettings = Record<
  | "SITE_ORIGIN"
  | "OWNER_EMAIL"
  | "CODE_SECRET"
  | "OWNER_KEY"
  | "OWNER_KEY_HASH"
  | "STORAGE_ACCOUNT_KEY"
  | "STORAGE_CONNECTION",
  string
>;
export function newSettings(p: Ports): LocalSettings {
  const ownerKey = randomBytes(32).toString("base64url"),
    account = randomBytes(64).toString("base64");
  return {
    SITE_ORIGIN: "http://localhost:" + p.site,
    OWNER_EMAIL: "owner@example.test",
    CODE_SECRET: randomBytes(32).toString("base64"),
    OWNER_KEY: ownerKey,
    OWNER_KEY_HASH: sha256(ownerKey),
    STORAGE_ACCOUNT_KEY: account,
    STORAGE_CONNECTION: [
      "DefaultEndpointsProtocol=http",
      "AccountName=local",
      "AccountKey=" + account,
      "BlobEndpoint=http://127.0.0.1:" + p.blob + "/local",
      "TableEndpoint=http://127.0.0.1:" + p.table + "/local",
      "",
    ].join(";"),
  };
}
export function localSettings(): LocalSettings {
  if (!existsSync(settingsFile)) {
    mkdirSync(privateFolder, { recursive: true });
    writeFileSync(settingsFile, JSON.stringify(newSettings(ports), null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  const saved: LocalSettings = JSON.parse(readFileSync(settingsFile, "utf8"));
  if (saved.SITE_ORIGIN !== "http://localhost:" + ports.site)
    throw Error(
      "The saved settings are for " + saved.SITE_ORIGIN + ". Set ONLINE_PORT to match.",
    );
  return saved;
}
