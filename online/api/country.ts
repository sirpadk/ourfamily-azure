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
// What counts as one visitor. A home gets a whole IPv6 network, so its first half stands for all of it.
export function visitorNetwork(address: string) {
  const old = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (old || isIP(address) !== 6) return old || address;
  const [start, end] = address.split("%")[0].split("::"),
    groups = (s = "") => s.split(":").filter(Boolean),
    // An IPv4 ending takes the room of two groups.
    size = (list: string[]) => list.length + (list.at(-1)?.includes(".") ? 1 : 0),
    head = groups(start),
    tail = groups(end),
    zeros = end === undefined ? 0 : 8 - size(head) - size(tail);
  return [...head, ...Array(Math.max(0, zeros)).fill("0"), ...tail]
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":");
}
let reader: Reader<any> | undefined;
export function countryOf(address: string, file: string) {
  if (!address) return "";
  reader ??= new Reader<CountryResponse>(readFileSync(file));
  const code = (reader.get(address) as any)?.country_code;
  return /^[A-Z]{2}$/.test(code || "") ? (code as string) : "";
}
