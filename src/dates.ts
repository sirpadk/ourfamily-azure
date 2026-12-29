import { z } from "zod";
// Normalized civil dates are optional. Never guess a conversion or fill in a day.
const partial = z
  .string()
  .regex(/^\d{4}(-\d\d(-\d\d)?)?$/)
  .refine(
    (v) => z.iso.date().safeParse((v + "-01-01").slice(0, 10)).success,
    "Invalid calendar date",
  );
export const dating = z.strictObject({
  original: z.string().trim().min(1).max(450),
  calendar: z.string().trim().min(1).max(64).optional(),
  normalized: z
    .discriminatedUnion("kind", [
      z.strictObject({
        kind: z.enum(["on", "about", "before", "after", "since", "until"]),
        date: partial,
      }),
      z.strictObject({
        kind: z.enum(["between", "period"]),
        start: partial,
        end: partial,
      }),
      z.strictObject({
        kind: z.enum(["alternatives", "multiple"]),
        dates: z.array(partial).min(2).max(100),
      }),
    ])
    .optional(),
});
export type Dating = z.infer<typeof dating>;
export function dateYears(d: Dating) {
  const n = d.normalized;
  const yr = (s: string) => Number(s.slice(0, 4));
  if (!n) return [];
  if ("dates" in n) return [...new Set(n.dates.map(yr))].sort((a, b) => a - b);
  if ("start" in n) return [yr(n.start), yr(n.end)];
  return [yr(n.date)];
}
export function decades(when?: Dating, year?: number, endYear?: number) {
  const years = when
    ? dateYears(when)
    : year == null
      ? []
      : [year, endYear ?? year];
  if (!years.length) return ["Undated"];
  if (
    when?.normalized &&
    ["before", "after", "since", "until"].includes(when.normalized.kind)
  )
    return ["Open dates"];
  const values = years.map((y) => Math.floor(y / 10) * 10);
  if (when?.normalized && "dates" in when.normalized)
    return [...new Set(values.map((y) => y + "s"))];
  return Array.from(
    { length: (values[values.length - 1] - values[0]) / 10 + 1 },
    (_, i) => values[0] + i * 10 + "s",
  );
}
