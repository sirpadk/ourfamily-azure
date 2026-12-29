// Every value that differs between this computer and Azure is read here and nowhere else.
// On Azure they are app settings of the Static Web App. infra/azure.json fills them in.
import { email } from "./rules.ts";
export type Settings = {
  origin: string;
  // The language of the mail text that the owner sends with a code.
  language: "en" | "he";
  storage: string;
  // Everyone who may manage access. The first one gets the start code.
  owner: string;
  owners: string[];
  codeSecret: string;
  ownerKeyHash: string;
  ipHeader: string;
  ipHops: number;
};
export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const bad = (name: string, rule: string): never => {
    // Name the setting only. Its value may be a secret.
    throw Object.assign(Error("Setting " + name + " " + rule), { setting: name });
  };
  const local = /^http:\/\/localhost:\d+$/;
  const origin = env.SITE_ORIGIN || "";
  if (
    !local.test(origin) &&
    !(URL.canParse(origin) && /^https:/.test(origin) && new URL(origin).origin === origin)
  )
    bad("SITE_ORIGIN", "must look like https://example.org, with no path");
  const owners = (env.OWNER_EMAIL || "").split(",").map((v) => email.safeParse(v));
  if (!owners.every((o) => o.success))
    bad("OWNER_EMAIL", "must be an email address, or several with commas between");
  if ((env.CODE_SECRET || "").length < 43)
    bad("CODE_SECRET", "must hold at least 32 random bytes in base64");
  if (!/^[a-f0-9]{64}$/.test(env.OWNER_KEY_HASH || ""))
    bad("OWNER_KEY_HASH", "must be a SHA-256 in hex");
  const language = env.SITE_LANGUAGE || "en";
  if (language !== "en" && language !== "he") bad("SITE_LANGUAGE", "must be en or he");
  if (!env.STORAGE_CONNECTION) bad("STORAGE_CONNECTION", "is missing");
  const hops = Number(env.CLIENT_IP_HOPS || 2);
  if (!Number.isInteger(hops) || hops < 1 || hops > 9)
    bad("CLIENT_IP_HOPS", "must be 1 to 9");
  return {
    origin,
    language: language as Settings["language"],
    storage: env.STORAGE_CONNECTION!,
    owner: owners[0].data!,
    owners: owners.map((o) => o.data!),
    codeSecret: env.CODE_SECRET!,
    ownerKeyHash: env.OWNER_KEY_HASH!,
    ipHeader: env.CLIENT_IP_HEADER || "x-forwarded-for",
    ipHops: hops,
  };
}
