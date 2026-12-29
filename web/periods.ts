import { dateYears } from "../src/dates.ts";
import type { Entry } from "../src/graph";
export type Period = { start: number; end: number };
export type Selection = "all" | "Undated" | "Open dates" | Period;
export type Span = Exclude<Selection, "all"> | { points: number[] };

// Preserve the distinctions in the archive. E.g., two candidate years
// do not support a match for any intervening years.
export function span(event: Pick<Entry, "year" | "endYear" | "when">): Span {
  if (!event.when)
    return event.year == null
      ? "Undated"
      : { start: event.year, end: event.endYear ?? event.year };
  const normalized = event.when.normalized;
  if (!normalized) return "Undated";
  const years = dateYears(event.when);
  if ("dates" in normalized) return { points: years };
  if ("start" in normalized) return { start: years[0], end: years[1] };
  if (normalized.kind === "on" || normalized.kind === "about")
    return { start: years[0], end: years[0] };
  return "Open dates";
}
export function matches(value: Span, selection: Selection) {
  if (selection === "all") return true;
  if (typeof value === "string" || typeof selection === "string")
    return value === selection;
  if ("points" in value)
    return value.points.some((y) => y >= selection.start && y <= selection.end);
  return value.start <= selection.end && value.end >= selection.start;
}
export function density(spans: Span[], maxBars: number) {
  let start = Infinity,
    end = -Infinity;
  for (const value of spans) {
    if (typeof value === "string") continue;
    start = Math.min(start, "points" in value ? value.points[0] : value.start);
    end = Math.max(
      end,
      "points" in value ? value.points[value.points.length - 1] : value.end,
    );
  }
  if (!Number.isFinite(start)) return null;
  const years = end - start + 1;
  const step = Math.ceil(years / Math.max(1, maxBars));
  const bins = Array.from({ length: Math.ceil(years / step) }, (_, i) => ({
    start: start + i * step,
    end: Math.min(end, start + (i + 1) * step - 1),
    count: 0,
  }));
  const index = (y: number) => Math.floor((y - start) / step);
  for (const value of spans) {
    if (typeof value === "string") continue;
    if ("points" in value) {
      for (const i of new Set(value.points.map(index))) bins[i].count++;
    } else
      for (let i = index(value.start); i <= index(value.end); i++)
        bins[i].count++;
  }
  return {
    start,
    end,
    years,
    bins,
    step,
    peak: Math.max(...bins.map((b) => b.count)),
  };
}
export function shiftPeriod(p: Period, amount: number, domain: Period) {
  const delta = Math.max(
    domain.start - p.start,
    Math.min(domain.end - p.end, amount),
  );
  return { start: p.start + delta, end: p.end + delta };
}
