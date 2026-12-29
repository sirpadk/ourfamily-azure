import { memo, useState } from "react";
import type { Graph, Person } from "../src/graph";
import { file, rtl, tentative, years, type Props } from "./common";
import { ui } from "./language";

const rad = Math.PI / 180;
const core = 74;
const ring = 112;

const point = (r: number, a: number) => [
  r * Math.sin(a * rad),
  -r * Math.cos(a * rad),
];
const palette = ["#cfbda5", "#afd6b2", "#a2bece", "#d3abae"];

type Sector = {
  path: string;
  person: Person;
  depth: number;
  start: number;
  end: number;
  color: string;
  uncertain: boolean;
};

// Slots belong to paths, not identities. An ancestor shared by two branches
// appears in both. Never manufacture people for gaps or infer parental sex.
export function fanLayout(g: Graph, focus: string, portrait = false) {
  // Wrap around the centre on narrow screens to use the available height.
  const spread = portrait ? 152 : 106;
  const people = new Map(g.people.map((p) => [p.id, p]));
  const parents = new Map<string, Graph["relationships"]>();
  for (const r of g.relationships) {
    if (r.kind !== "parent" || !people.has(r.from)) continue;
    const list = parents.get(r.to) ?? [];
    if (!list.some((a) => a.from === r.from)) list.push(r);
    parents.set(r.to, list);
  }
  const sectors: Sector[] = [];
  let depth = 0,
    truncated = false;
  function visit(child: Sector, seen: Set<string>, branch: number) {
    if (sectors.length >= 2048) {
      truncated = true;
      return;
    }
    sectors.push(child);
    depth = Math.max(child.depth, depth);
    const links = parents.get(child.person.id) ?? [];
    if (!links.length) return;
    // Reuse a narrow sector for a single known parent on a deep, sparse line.
    const angle =
      (child.end - child.start) /
      Math.max(child.depth < 5 ? 2 : 1, links.length);
    links.forEach((r, i) => {
      if (seen.has(r.from)) return;
      const person = people.get(r.from)!;
      const family =
        child.depth === 0 ? i * 2 : child.depth === 1 ? branch + i : branch;
      const color =
        child.depth === 0
          ? ["#c5b699", "#9db5bc"][i % 2]
          : palette[family % palette.length];
      visit(
        {
          path: child.path + i + "/",
          person,
          depth: child.depth + 1,
          start: child.start + i * angle,
          end: child.start + (i + 1) * angle,
          color,
          uncertain: tentative(r) || tentative(person),
        },
        new Set([...seen, r.from]),
        family,
      );
    });
  }
  const root = people.get(focus);
  if (root)
    visit(
      {
        path: "/",
        person: root,
        depth: 0,
        start: -spread,
        end: spread,
        color: "var(--paper)",
        uncertain: tentative(root),
      },
      new Set([focus]),
      0,
    );
  const radius = core + ring * depth;
  const bottom = Math.max(core, point(radius, spread)[1]);
  return { sectors, depth, radius, bottom, truncated, portrait };
}

// Include the arcs' extrema as well as their endpoints. Sparse fans can be
// heavily off-center when just one line extends into earlier generations.
export function fanBounds(sectors: Sector[], path = "/") {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const s of sectors) {
    if (!s.path.startsWith(path)) continue;
    if (!s.depth) {
      left = top = -core;
      right = bottom = core;
      continue;
    }
    const outer = core + s.depth * ring;
    for (const a of [s.start, s.end, -90, 0, 90]) {
      if (a < s.start || a > s.end) continue;
      for (const r of [outer - ring, outer]) {
        const [x, y] = point(r, a);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return { left, right, top, bottom };
}

function wedge(
  { start: a, end: b, depth }: Sector,
  thickness = ring,
  outer = core + ring * depth,
) {
  const inner = outer - thickness;
  return `M${point(inner, a)} L${point(outer, a)} A${outer},${outer} 0 0 1 ${point(outer, b)} L${point(inner, b)} A${inner},${inner} 0 0 0 ${point(inner, a)}Z`;
}

// Keep the fit bounds fixed. Only the bands outside the grandparents change
// as the reader zooms, so expanding a generation never recenters the camera.
export function branchPreview(
  pedigree: ReturnType<typeof fanLayout>,
  enabled = pedigree.portrait,
) {
  const extra = pedigree.depth - 2;
  if (!enabled || extra < 1) return null;
  const thickness = Math.min(15, 45 / extra);
  const arcs = pedigree.sectors
    .filter((s) => s.depth > 2)
    .map((s) => ({
      ...s,
      branch: s.path.split("/").slice(0, 3).join("/") + "/",
    }));
  return { arcs, padding: 4 + extra * thickness, thickness, extra };
}

export const fanZoomStep = 1.25;
export const labelThreshold = 0.8;
type Band = { outer: number; thickness: number; progress: number };

function smooth(t: number) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

export function fanBands(
  preview: NonNullable<ReturnType<typeof branchPreview>>,
  scale: number,
  fitted: number,
) {
  let outer = core + 2 * ring;
  // Each successive ring needs more magnification to read narrower sectors.
  // On short screens wait until even the first label has enough pixels.
  const zoom = scale / Math.max(fitted, 0.43);
  return Array.from({ length: preview.extra }, (_, i): Band => {
    // One + tap opens one more generation. A pinch can stop between steps.
    const progress = smooth((zoom / fanZoomStep ** i - 1) / (fanZoomStep - 1));
    const thickness = preview.thickness + progress * (ring - preview.thickness);
    if (!i) outer += 4 * (1 - progress);
    outer += thickness;
    return { outer, thickness, progress };
  });
}

function labelLines(name: string, split = false) {
  if ((!split && name.length <= 9) || !name.includes(" ")) return [name];
  // The family name from birth stays in one piece.
  const bracket = name.indexOf(" (");
  if (bracket > 0 && !split && name.length <= 2 * bracket + 3)
    return [name.slice(0, bracket), name.slice(bracket + 1)];
  const spaces = [...name.matchAll(/\s+/g)].map((m) => m.index!);
  const cut = spaces.sort(
    (a, b) => Math.abs(name.length / 2 - a) - Math.abs(name.length / 2 - b),
  )[0];
  return [name.slice(0, cut), name.slice(cut).trim()];
}

function Caption({
  sector: s,
  band,
  large,
  portrait,
}: {
  sector: Sector;
  band?: Band;
  large: boolean;
  portrait?: string;
}) {
  const [broken, fail] = useState("");
  const angle = (s.start + s.end) / 2;
  const r = band
    ? band.outer - band.thickness / 2
    : s.depth
      ? core + ring * (s.depth - 0.5)
      : 0;
  const [x, y] = point(r, angle);
  const narrow = (s.end - s.start) * rad * (r - ring / 2);
  const rotate = s.depth < 4 ? 0 : angle + (angle < 0 ? 90 : -90);
  const width = s.depth === 0 ? 119 : large ? 105 : s.depth < 3 ? 97 : 102;
  const lines =
    s.depth >= 3 && narrow < 36
      ? [s.person.name]
      : labelLines(s.person.name, large);
  const year =
    s.person.born || s.person.died ? years(s.person).replace(/ – /g, "–") : "";
  const date = year && !large && (s.depth < 3 || narrow > 51);
  const photoSizes = large ? [48, 42, 42, 30] : [46, 34, 34, 29];
  const sizePhoto =
    portrait && broken !== portrait ? (photoSizes[s.depth] ?? 0) : 0;
  const height = sizePhoto
    ? (s.depth === 0 ? 124 : large ? 101 : 94) - sizePhoto - 6
    : s.depth < 3
      ? 90
      : narrow - Math.min(5, narrow * 0.15);
  const fontSizes = large ? [26, 23, 23, 21, 20, 19] : [22, 18.5, 18.5];
  const size = Math.min(
    fontSizes[s.depth] ?? 16.5,
    height / (lines.length * 1.1 + (date ? 1 : 0)),
    width /
      ((large && rtl(s.person.name) ? 0.56 : 0.61) *
        Math.max(...lines.map((l) => l.length))),
  );
  if (size < 3) return null;
  const step = size * 1.06;
  const top = (-(lines.length - 1) * step) / 2 - (date ? size * 0.51 : 0);
  return (
    <g
      transform={`translate(${x} ${y + (sizePhoto ? sizePhoto / 2 + 3 : 0)}) rotate(${rotate})`}
      opacity={band && 0.75 + 0.25 * band.progress}
      textAnchor="middle"
      fill="#20231f"
      pointerEvents="none"
    >
      {sizePhoto > 0 && (
        <image
          x={-sizePhoto / 2}
          y={top - size * 0.61 - 5 - sizePhoto}
          height={sizePhoto}
          width={sizePhoto}
          clipPath="circle(50%)"
          href={portrait}
          preserveAspectRatio="xMidYMid slice"
          onError={() => fail(portrait!)}
        />
      )}
      {lines.map((l, i) => (
        <text
          key={i}
          direction={rtl(s.person.name) ? "rtl" : "ltr"}
          y={top + i * step + size * 0.32}
          fontSize={size}
          fontWeight={large || !s.depth ? 600 : 500}
          fontFamily="var(--serif)"
        >
          {l}
        </text>
      ))}
      {date && (
        <text
          y={top + lines.length * step + size * 0.28}
          fontSize={Math.min(13.5, size * 0.76, width / (year.length * 0.6))}
          className="fanYear"
          opacity=".76"
        >
          {year}
        </text>
      )}
    </g>
  );
}

export const Fan = memo(function Fan({
  chart,
  pick,
  scale,
  portraits,
  preview,
  bands,
  compact,
  expand,
}: {
  preview: ReturnType<typeof branchPreview>;
  bands: Band[];
  compact: boolean;
  expand: (path: string) => void;
  chart: ReturnType<typeof fanLayout>;
  pick: Props["pick"];
  scale: number;
  portraits: Props["portraits"];
}) {
  const [active, trace] = useState("");
  const { radius, bottom, sectors } = chart;
  const shown: (Sector & { branch?: string })[] = preview
    ? [...sectors, ...preview.arcs]
    : sectors;
  return (
    <svg
      data-detail={scale < 0.45 ? "small" : scale < 0.68 ? "medium" : "full"}
      className="fanArt"
      width={radius * 2 + 8}
      height={radius + bottom + 8}
      style={{ left: -radius - 4, top: -radius - 4 }}
      viewBox={`${-radius - 4} ${-radius - 4} ${radius * 2 + 8} ${radius + bottom + 8}`}
      aria-label={ui("Ancestor fan")}
      onPointerLeave={() => trace("")}
    >
      <defs>
        <pattern
          id="uncertainLink"
          patternUnits="userSpaceOnUse"
          width="7"
          height="7"
          patternTransform="rotate(35)"
        >
          <path
            d="M0 0 V7"
            stroke="#274138"
            strokeOpacity=".27"
            strokeWidth="2"
          />
        </pattern>
      </defs>
      {shown.map((s) => {
        const band = bands[s.depth - 3];
        const shape = s.depth ? wedge(s, band?.thickness, band?.outer) : "";
        const branch =
          band && band.progress < labelThreshold ? s.branch : undefined;
        const fullColor = Math.max(0.48, 1 - (s.depth - 1) * 0.105);
        const previewColor = Math.max(0.5, 1 - (s.depth - 3) * 0.13);
        const name = [
          s.person.name,
          years(s.person),
          s.uncertain ? ui("Uncertain") : "",
        ]
          .filter(Boolean)
          .join(", ");
        const photo = portraits.get(s.person.id);
        const open = () =>
          branch ? expand(branch) : pick("person", s.person.id);
        return (
          <g
            key={s.path}
            className={branch ? "fanPreview" : "fanPerson"}
            data-depth={s.depth}
            data-name={s.person.name}
            role="button"
            tabIndex={branch ? -1 : 0}
            aria-hidden={branch ? true : undefined}
            aria-label={name}
            onClick={open}
            onPointerEnter={(e) => {
              if (!branch && e.pointerType === "mouse") trace(s.path);
            }}
            onPointerLeave={() => trace("")}
            onFocus={() => trace(s.path)}
            onBlur={() => trace("")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                open();
              }
            }}
            opacity={
              active && !active.startsWith(s.path) && !s.path.startsWith(active)
                ? 0.72
                : 1
            }
          >
            {s.depth ? (
              <>
                <path
                  className="sector"
                  d={shape}
                  fill={s.color}
                  fillOpacity={
                    band
                      ? previewColor +
                        (fullColor - previewColor) * band.progress
                      : fullColor
                  }
                  stroke={branch ? "var(--paper)" : undefined}
                  strokeWidth={branch ? 2 : undefined}
                />
                {s.uncertain && <path d={shape} fill="url(#uncertainLink)" />}
              </>
            ) : (
              <>
                <circle className="sector" r={core} fill={s.color} />
                {s.uncertain && (
                  <circle
                    r={core - 6}
                    fill="none"
                    stroke="var(--foil)"
                    strokeDasharray="4 4"
                  />
                )}
              </>
            )}
            {!branch && (
              <Caption
                sector={s}
                band={band}
                large={compact && scale < 0.84}
                portrait={photo ? file("", photo, true) : undefined}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
});
