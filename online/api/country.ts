import { Reader, type CountryResponse } from "mmdb-lib";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import type { Settings } from "./settings.ts";
// The address of the visitor, used for the country and for counting attempts, never stored.
// Proxies append to the header, so only its last entries can be trusted.
// Azure Static Web Apps appends two: the visitor, then its own server. Measured in December 2026.
export function visitorAddress(header: string | undefined, s: Pick<Settings, "ipHops">) {
  const list = (header || "").split(",").map((v) => v.trim());
  const raw = list[Math.max(0, list.length - s.ipHops)] || "";
  const bare =
    raw.match(/^\[([^\]]+)\](?::\d+)?$/)?.[1] ||
    raw.match(/^(\d+\.\d+\.\d+\.\d+):\d+$/)?.[1] ||
    raw;
  return isIP(bare) ? bare : "";
}
let reader: Reader<any> | undefined;
export function countryOf(address: string, file: string) {
  if (!address) return "";
  reader ??= new Reader<CountryResponse>(readFileSync(file));
  const code = (reader.get(address) as any)?.country_code;
  return /^[A-Z]{2}$/.test(code || "") ? (code as string) : "";
}
