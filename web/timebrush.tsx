import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { ui, isHebrew } from "./language";
import {
  density,
  shiftPeriod,
  type Span,
  type Selection,
  type Period,
} from "./periods";
import "./timebrush.css";

const label = ({ start, end }: Period) =>
  start === end ? String(start) : start + "–" + end;
const countLabel = (n: number) =>
  n === 1 && isHebrew()
    ? "אירוע אחד"
    : n + " " + ui(n === 1 ? "event" : "events");
const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
type Drag = {
  id: number;
  kind: "start" | "end" | "move" | "draw";
  x: number;
  anchor: number;
  range: Period;
  dragged: boolean;
};

function ticks(start: number, end: number, width: number) {
  if (start === end) return [start];
  const gap = (end - start) / Math.max(1, Math.floor(width / 74));
  const power = 10 ** Math.floor(Math.log10(gap));
  const stride =
    ([1, 2, 2.5, 5, 10].find((n) => n * power >= gap) ?? 10) * power;
  const years = [start];
  const guard = ((end - start) * 55) / width;
  for (
    let y = Math.ceil(start / stride) * stride;
    y < end - guard;
    y += stride
  ) {
    if (y > start + guard && Number.isInteger(y)) years.push(y);
  }
  years.push(end);
  return years;
}

export function TimeBrush({
  spans,
  selection,
  change,
  total,
  personFilter,
}: {
  spans: Span[];
  selection: Selection;
  change: (s: Selection) => void;
  total: number;
  personFilter: React.ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [width, setWidth] = useState(760);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = container.current!;
    const ro = new ResizeObserver(() =>
      setWidth(Math.max(1, track.current?.clientWidth ?? el.clientWidth)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const data = useMemo(
    () => density(spans, Math.floor(width / 10)),
    [spans, width],
  );
  const special = (["Undated", "Open dates"] as const).filter((key) =>
    spans.includes(key),
  );
  const range = typeof selection === "object" ? selection : data;
  const focused = typeof selection === "object";
  const enabled = selection === "all" || focused;
  const hovered = hover == null ? null : data?.bins[hover];
  const percentage = (year: number) =>
    data ? (100 * (year - data.start)) / data.years : 0;
  function select(p: Period) {
    change(p.start === data?.start && p.end === data.end ? "all" : p);
  }
  function yearAt(x: number) {
    const rect = track.current!.getBoundingClientRect();
    return (
      data!.start +
      clamp(
        Math.floor(((x - rect.left) * data!.years) / rect.width),
        0,
        data!.years - 1,
      )
    );
  }
  function down(e: React.PointerEvent) {
    if (!data || !range || e.button !== 0 || drag.current) return;
    const anchor = yearAt(e.clientX);
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-end]")
      ?.dataset.end as "start" | "end" | undefined;
    const inside = focused && anchor >= range.start && anchor <= range.end;
    const kind = handle ?? (inside ? "move" : "draw");
    drag.current = {
      kind,
      x: e.clientX,
      anchor,
      range,
      id: e.pointerId,
      dragged: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setHover(null);
  }
  function move(e: React.PointerEvent) {
    if (!data) return;
    const d = drag.current,
      y = yearAt(e.clientX);
    if (!d) {
      if ((e.target as Element).closest("[data-end]")) setHover(null);
      else if (e.pointerType === "mouse")
        setHover(Math.floor((y - data.start) / data.step));
      return;
    }
    if (d.id !== e.pointerId) return;
    if (!d.dragged && Math.abs(d.x - e.clientX) < 3) return;
    d.dragged = true;
    const { start, end } = d.range;
    const delta = Math.round(
      ((e.clientX - d.x) * data.years) /
        track.current!.getBoundingClientRect().width,
    );
    if (d.kind === "start")
      select({ start: clamp(start + delta, data.start, end), end });
    if (d.kind === "end")
      select({ start, end: clamp(end + delta, start, data.end) });
    if (d.kind === "move") select(shiftPeriod(d.range, delta, data));
    if (d.kind === "draw")
      select({ start: Math.min(y, d.anchor), end: Math.max(y, d.anchor) });
  }
  function up(e: React.PointerEvent) {
    const d = drag.current;
    if (!data || !d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.dragged && (d.kind === "draw" || d.kind === "move")) {
      const { start, end } =
        data.bins[Math.floor((d.anchor - data.start) / data.step)];
      select({ start, end });
    }
  }
  function handle(side: "start" | "end") {
    if (!data || !range || data.years === 1) return null;
    const left = side === "start";
    const min = left ? data.start : range.start,
      max = left ? range.end : data.end;
    const year = range[side];
    return (
      <div
        data-end={side}
        tabIndex={0}
        role="slider"
        aria-label={ui(left ? "First year" : "Last year")}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={year}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1;
          const actions: Record<string, number> = {
            ArrowLeft: year - step,
            ArrowRight: year + step,
            ArrowUp: year + step,
            ArrowDown: year - step,
            PageUp: year + 10,
            PageDown: year - 10,
            Home: min,
            End: max,
          };
          if (e.key === "Escape") {
            change("all");
            e.preventDefault();
            return;
          }
          if (!Object.hasOwn(actions, e.key)) return;
          e.preventDefault();
          select({
            start: range.start,
            end: range.end,
            [side]: clamp(actions[e.key], min, max),
          });
        }}
        style={{ left: percentage(year + (left ? 0 : 1)) + "%" }}
      >
        <i />
      </div>
    );
  }

  return (
    <div ref={container} className="timeBrush">
      <div className="timeSummary">
        <div className="periodText" aria-live="polite" aria-atomic="true">
          <strong>
            {typeof selection === "object" ? (
              <bdi dir="ltr">{label(selection)}</bdi>
            ) : (
              ui(selection === "all" ? "All years" : selection)
            )}
          </strong>
          <span>{countLabel(total)}</span>
        </div>
        {personFilter}
        <div className="dateTools">
          {selection !== "all" && (
            <button
              type="button"
              className="clearPeriod"
              aria-label={ui("All years")}
              onClick={() => change("all")}
            >
              <RotateCcw />
              <span>{ui("All years")}</span>
            </button>
          )}
          {special.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={selection === key}
              onClick={() => change(selection === key ? "all" : key)}
            >
              {ui(key)} <bdi>{spans.filter((s) => s === key).length}</bdi>
            </button>
          ))}
        </div>
      </div>
      {data && range && (
        <div className="timeScale" dir="ltr">
          <div
            className="timeTrack"
            ref={track}
            data-focused={focused}
            data-enabled={enabled}
            onPointerDown={down}
            onPointerMove={move}
            onPointerLeave={() => setHover(null)}
            onPointerUp={up}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onDoubleClick={() => change("all")}
          >
            {enabled && (
              <div
                className="timeWindow"
                style={{
                  left: percentage(range.start) + "%",
                  width:
                    ((range.end - range.start + 1) * 100) / data.years + "%",
                }}
              />
            )}
            {data.bins.map((b, i) => {
              const active =
                enabled && b.start <= range.end && b.end >= range.start;
              return (
                <span
                  key={b.start}
                  className="timeBin"
                  data-active={active}
                  data-over={i === hover}
                  data-empty={!b.count}
                  style={{
                    left: percentage(b.start) + "%",
                    width: ((b.end - b.start + 1) * 100) / data.years + "%",
                  }}
                >
                  <i
                    style={{
                      height: b.count
                        ? (100 * b.count) / data.peak + "%"
                        : "2px",
                    }}
                  />
                </span>
              );
            })}
            {handle("start")}
            {handle("end")}
            {hovered && (
              <output
                className="periodTip"
                dir={isHebrew() ? "rtl" : "ltr"}
                style={{
                  left: `clamp(88px,${percentage((hovered.start + hovered.end + 1) / 2)}%,calc(100% - 88px))`,
                }}
              >
                <bdi dir="ltr">{label(hovered)}</bdi> ·{" "}
                {countLabel(hovered.count)}
              </output>
            )}
          </div>
          <div className="timeTicks" aria-hidden="true">
            {ticks(data.start, data.end, width).map((y) => (
              <span key={y} style={{ left: percentage(y + 0.5) + "%" }}>
                {y}
              </span>
            ))}
          </div>
        </div>
      )}
      {data && data.years > 1 && (
        <div className="brushHelp">
          {ui(
            focused
              ? "Move the selection or drag either edge"
              : "Drag across the chart to focus on a period",
          )}
        </div>
      )}
    </div>
  );
}
