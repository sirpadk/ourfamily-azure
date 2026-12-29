import { ui, isHebrew } from "./language";
import { beginTreePinch, treeScale } from "./navigation";
import {
  Fan,
  fanLayout,
  fanBounds,
  branchPreview,
  fanBands,
  labelThreshold,
  fanZoomStep,
} from "./fan";
import {
  useCallback,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Minus,
  Plus,
  Scan,
  LocateFixed,
  Undo2,
  Network,
  ChartPie,
  ChevronDown,
  Layers,
  GitFork,
  Expand,
  Shrink,
} from "lucide-react";

import { years, Face, Props, tentative } from "./common";
import { layout, kinship } from "./family-layout";
import {
  couples,
  coupleImages,
  divorceLabel,
  weddingYear,
  MarriagePeek,
  Rings,
  type Couple,
  type Peek,
} from "./marriage";
import { treeName } from "./names";
export { layout };
function isShortScreen() {
  return (
    window.innerWidth <= 960 &&
    window.innerHeight <= 500 &&
    window.innerHeight < window.innerWidth
  );
}

export function Tree({
  g: archive,
  pick,
  portraits,
  focus,
  onFocus,
  attached,
  mode,
  limited,

  fan,
  switchView,
}: Props & { fan: boolean; switchView: (view: string) => void }) {
  const g = useMemo(
    () => ({
      ...archive,
      people: archive.people.map((p) => ({ ...p, name: treeName(p) })),
    }),
    [archive],
  );
  const [tracing, trace] = useState("");
  const [phone, small] = useState(window.innerWidth < 650);
  const [landscape, setLandscape] = useState(isShortScreen);
  const compact = phone || landscape;
  const portrait = phone && !landscape;
  useEffect(() => {
    const resize = () => {
      small(window.innerWidth < 650);
      setLandscape(isShortScreen());
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const [limit, changeLimit] = useState<number | null>(null);
  const [branch, selectBranch] = useState("");
  const depth = limit ?? (compact ? 2 : 0);
  const pedigree = useMemo(
    () => (fan ? fanLayout(g, focus, portrait) : null),
    [fan, g, focus, portrait],
  );
  const chart = useMemo(() => {
    if (!pedigree) return null;
    if (!depth || depth >= pedigree.depth) return pedigree;
    return {
      ...pedigree,
      depth,
      truncated: false,
      sectors: pedigree.sectors.filter((s) => s.depth <= depth),
    };
  }, [depth, pedigree]);
  const preview = useMemo(
    () =>
      pedigree && limit === null ? branchPreview(pedigree, compact) : null,
    [pedigree, limit, compact],
  );
  const { nodes, lines } = useMemo(
    () =>
      fan
        ? { nodes: [], lines: [] }
        : layout(g, g.root || g.people[0]?.id, phone),
    [g, fan, phone],
  );
  const rings = useMemo(() => {
    const files = new Set(attached);
    return couples(g, nodes, phone ? 164 : 236).map((c) => ({
      ...c,
      year: weddingYear(c.event),
      pictures: coupleImages(g, c, files).length > 0,
    }));
  }, [g, nodes, phone, attached]);
  const [peek, setPeek] = useState<Peek | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const keepPeek = () => window.clearTimeout(peekTimer.current);
  const closePeek = useCallback(() => {
    window.clearTimeout(peekTimer.current);
    setPeek(null);
  }, []);
  const leavePeek = () => {
    keepPeek();
    peekTimer.current = window.setTimeout(closePeek, 220);
  };
  const openPeek = (couple: Couple, el: Element) => {
    keepPeek();
    const box = viewport.current!.getBoundingClientRect(),
      ring = el.getBoundingClientRect();
    const width = Math.min(320, box.width - 16);
    const center = ring.left + ring.width / 2 - box.left;
    const left = Math.max(
      8,
      Math.min(box.width - width - 8, center - width / 2),
    );
    const over = ring.top - box.top - 16,
      under = box.bottom - ring.bottom - 16;
    // Open where the whole card fits, below the ring when possible.
    const above = under < 360 && over > under;
    setPeek({
      couple,
      left,
      height: Math.max(140, above ? over : under),
      ...(above
        ? { bottom: box.bottom - ring.top + 8 }
        : { top: ring.bottom - box.top + 8 }),
    });
  };
  useEffect(() => keepPeek, []);
  const roles = useMemo(
    () => (tracing ? kinship(g, tracing) : null),
    [g, tracing],
  );
  const hold = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(hold.current), []);
  const minimum = useRef(0.18);
  const people = useMemo(() => new Map(g.people.map((p) => [p.id, p])), [g]);
  const sorted = useMemo(
    () =>
      fan ? [] : g.people.toSorted((a, b) => a.name.localeCompare(b.name)),
    [g, fan],
  );
  const direction = isHebrew() ? -1 : 1;
  const viewport = useRef<HTMLDivElement>(null),
    layer = useRef<HTMLDivElement>(null);
  const pose = useRef({ x: 0, y: 0, k: 1 }),
    drag = useRef(new Map<number, [number, number]>()),
    pinch = useRef<ReturnType<typeof beginTreePinch> | null>(null),
    moved = useRef(false);
  const hint = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [fitted, setFitted] = useState(1);
  const automatic = !!preview;
  const bands = preview ? fanBands(preview, scale, fitted) : [];
  const visibleDepth =
    (chart?.depth ?? 0) +
    bands.filter((b) => b.progress >= labelThreshold).length;
  const paint = () => {
    const { x, y, k } = pose.current;
    if (hint.current) hint.current.hidden = true;
    trace("");
    closePeek();
    layer.current!.style.transform =
      "translate(" + x + "px," + y + "px) scale(" + k + ")";
    setScale(k);
  };
  const branches = useMemo(
    () =>
      compact && pedigree && pedigree.depth > 2
        ? pedigree.sectors.filter(
            (s) =>
              s.depth === 2 &&
              pedigree.sectors.some(
                (child) => child.depth === 3 && child.path.startsWith(s.path),
              ),
          )
        : [],
    [compact, pedigree],
  );
  const showAll =
    chart && pedigree && (chart.depth < pedigree.depth || !!branch);
  const chooseDepth = (value: number | null) => {
    selectBranch("");
    changeLimit(value);
  };
  const expandBranch = useCallback((path: string) => {
    changeLimit(0);
    selectBranch(path);
  }, []);
  const fitFan = () => {
    if (!chart) return;
    const { width: w, height: h } = viewport.current!.getBoundingClientRect();
    // A branch jump changes the camera only. Neighbouring sectors stay on the canvas.
    const path = branches.some((s) => s.path === branch) ? branch : "/";
    const { left, right, top, bottom } = fanBounds(chart.sectors, path);
    const topPad = landscape ? 12 : focus !== g.root ? 64 : portrait ? 40 : 24;
    const bottomPad = portrait
      ? branches.length
        ? 136
        : 80
      : landscape
        ? 68
        : 84;
    const extent = 2 * (preview?.padding ?? 0);
    const z = Math.max(
      0.08,
      Math.min(
        branch ? 2.1 : 1.65,
        (w - (phone ? 24 : 56)) / (right - left + extent),
        (h - topPad - bottomPad) / (bottom - top + extent),
      ),
    );
    setFitted(z);
    pose.current = {
      x: w / 2 - (z * (left + right)) / 2,
      y: (h + topPad - bottomPad) / 2 - (z * (top + bottom)) / 2,
      k: z,
    };
    paint();
  };
  const fit = (person?: string, opening = false) => {
    if (chart) return fitFan();
    const { width: w, height: h } = viewport.current!.getBoundingClientRect();
    const xs = nodes.map((n) => n.x),
      ys = nodes.map((n) => n.y);
    const left = Math.min(...xs),
      right = Math.max(...xs);
    const top = Math.min(...ys) - 94,
      bottom = Math.max(...nodes.map((n) => n.y + (n.via ? 76 : 52)));
    const topPad = focus !== g.root ? 64 : phone ? 44 : 12;
    const bottomPad = w <= 740 ? 120 : 84;
    const overview = Math.min(
      1.12,
      (w - (phone ? 16 : 64)) / (right - left + (phone ? 136 : 198)),
      Math.max(64, h - topPad - bottomPad) / (bottom - top),
    );
    minimum.current = Math.min(0.18, overview);
    const target = nodes.find((n) => n.id === person);
    // Keep labels readable when the tree is many screens wide. Fit always
    // shows the entire drawing, including families outside the main line.
    const z = opening
      ? Math.max(phone ? 0.7 : 0.58, overview)
      : target
        ? Math.max(1, overview)
        : overview;
    const halfHeight = (h - topPad - bottomPad) / (2 * z);
    const midY = (top + bottom) / 2;
    const startY = target
      ? Math.max(
          target.y - halfHeight + 72,
          Math.min(target.y + halfHeight - 90, midY),
        )
      : midY;
    const centerX = (left + right) / 2;
    const x = opening && overview === z ? centerX : (target?.x ?? centerX);
    const y = opening ? startY : (target?.y ?? midY);
    pose.current = {
      x: w / 2 - direction * z * x,
      y: (h + topPad - bottomPad) / 2 - z * y,
      k: z,
    };
    paint();
  };
  const resetCamera = () => (branch ? chooseDepth(0) : fit());
  const zoom = (
    factor: number,
    x = viewport.current!.clientWidth / 2,
    y = viewport.current!.clientHeight / 2,
  ) => {
    const p = pose.current,
      k = treeScale(p.k * factor, fan, minimum.current);
    p.x = x - ((x - p.x) * k) / p.k;
    p.y = y - ((y - p.y) * k) / p.k;
    p.k = k;
    paint();
  };
  useLayoutEffect(() => {
    const openView = () => fit(focus, focus === g.root);
    const el = viewport.current!,
      ro = new ResizeObserver(openView);
    ro.observe(el);
    openView();
    function wheel(e: WheelEvent) {
      if ((e.target as Element).closest(".marriagePeek")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.deltaMode === 1 ||
        (Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY))
      )
        zoom(
          Math.exp(-e.deltaY * (e.ctrlKey ? 0.008 : 0.002)),
          e.clientX - r.left,
          e.clientY - r.top,
        );
      else {
        pose.current.x -= e.deltaX;
        pose.current.y -= e.deltaY;
        paint();
      }
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [focus, g, phone, direction, chart, branch, portrait, landscape, limit]);
  useLayoutEffect(() => {
    changeLimit(null);
    selectBranch("");
  }, [focus, compact, fan]);
  const drop = (e: React.PointerEvent) => {
    if (drag.current.delete(e.pointerId)) pinch.current = null;
    window.clearTimeout(hold.current);
    if (e.pointerType === "touch") trace("");
  };

  return (
    <section
      className={fan ? "tree fanTree" : "tree classicTree"}
      data-compact={
        compact && fan ? (portrait ? "portrait" : "landscape") : undefined
      }
      ref={viewport}
      aria-label={ui("Family tree")}
      tabIndex={0}
      onKeyDown={(e) => {
        if (
          e.target instanceof HTMLSelectElement ||
          (e.target as Element).closest(".marriagePeek")
        )
          return;
        if (e.key === "+" || e.key === "=") zoom(automatic ? fanZoomStep : 1.2);
        if (e.key === "-") zoom(0.8);
        if (e.key === "0") resetCamera();
        if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          pose.current.x +=
            e.key === "ArrowRight" ? -55 : e.key === "ArrowLeft" ? 55 : 0;
          pose.current.y +=
            e.key === "ArrowDown" ? -55 : e.key === "ArrowUp" ? 55 : 0;
          paint();
        }
      }}
      onPointerDown={(e) => {
        if (hint.current) hint.current.hidden = true;
        trace("");
        if (
          (e.target as Element).closest(
            ".treeControls,.reset,.branchList,.marriagePeek",
          )
        )
          return;
        const points = drag.current;
        if (points.size >= 2) return;
        points.set(e.pointerId, [e.clientX, e.clientY]);
        moved.current = points.size > 1;
        window.clearTimeout(hold.current);
        const touched = (e.target as Element).closest<HTMLElement>(".person")
          ?.dataset.id;
        if (touched && e.pointerType === "touch" && points.size === 1) {
          hold.current = window.setTimeout(() => {
            moved.current = true;
            trace(touched);
          }, 350);
        }
        if (points.size === 2) {
          const [a, b] = points.values();
          pinch.current = beginTreePinch(
            pose.current,
            a,
            b,
            e.currentTarget.getBoundingClientRect(),
            fan,
            minimum.current,
          );
        }
      }}
      onPointerMove={(e) => {
        const points = drag.current,
          prev = points.get(e.pointerId);
        const tip = hint.current;
        if (tip && e.pointerType === "mouse") {
          const label = (e.target as Element)
            .closest("[data-name]")
            ?.getAttribute("data-name");
          tip.hidden = !!prev || !label;
          if (!tip.hidden && label) {
            if (tip.textContent !== label) tip.textContent = label;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = Math.max(
              8,
              Math.min(
                rect.width - tip.offsetWidth - 8,
                e.clientX - rect.left - tip.offsetWidth / 2,
              ),
            );
            const y = e.clientY - rect.top;
            tip.style.transform =
              "translate(" +
              x +
              "px," +
              (y < 56 ? y + 20 : y - tip.offsetHeight - 14) +
              "px)";
          }
        }
        if (!prev) return;
        const dx = e.clientX - prev[0],
          dy = e.clientY - prev[1];
        if (!moved.current && Math.hypot(dx, dy) < 4) return;
        window.clearTimeout(hold.current);
        moved.current = true;
        if (!e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.setPointerCapture(e.pointerId);
        points.set(e.pointerId, [e.clientX, e.clientY]);
        if (pinch.current) {
          const [a, b] = points.values();
          pose.current = pinch.current(a, b);
        } else {
          pose.current.x += dx;
          pose.current.y += dy;
        }
        paint();
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={(e) => {
        // A child can lose implicit capture when the viewport takes over.
        if (e.target === e.currentTarget) drop(e);
      }}
      onPointerLeave={(e) => {
        if (
          e.pointerType === "mouse" &&
          !e.currentTarget.hasPointerCapture(e.pointerId)
        )
          drop(e);
        if (hint.current) hint.current.hidden = true;
      }}
      onClickCapture={(e) => {
        if (
          moved.current &&
          e.detail &&
          !(e.target as Element).closest(
            ".treeControls,.reset,.branchList,.marriagePeek",
          )
        ) {
          e.stopPropagation();
          moved.current = false;
        }
      }}
    >
      <div
        className="fanHint"
        dir="auto"
        aria-hidden="true"
        hidden
        ref={hint}
      />
      <div className="treeControls">
        <div className="treeMode">
          {chart && pedigree && pedigree.depth > 1 && (
            <label className="layoutChoice generations">
              <Layers />
              <span>
                {visibleDepth + 1}{" "}
                <span className="unit">{ui("generations")}</span>
              </span>
              <ChevronDown />
              <select
                aria-label={ui("Tree depth")}
                value={automatic ? "auto" : chart.depth}
                onChange={(e) =>
                  chooseDepth(
                    e.target.value === "auto"
                      ? null
                      : +e.target.value === pedigree.depth
                        ? 0
                        : +e.target.value,
                  )
                }
              >
                {compact && pedigree.depth > 2 && (
                  <option value="auto">{ui("Automatic with zoom")}</option>
                )}
                {Array.from({ length: pedigree.depth }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 2} {ui("generations")}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!fan && (
            <label className="layoutChoice">
              <LocateFixed />
              <span>{ui("Go to person")}</span>
              <ChevronDown />
              <select
                aria-label={ui("Go to person")}
                value=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (id === focus) fit(id);
                  else onFocus(id);
                }}
              >
                <option value="" disabled>
                  {ui("Go to person")}
                </option>
                {sorted.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="layoutChoice">
            {fan ? <ChartPie /> : <Network />}
            <span>{ui(fan ? "Fan chart" : "Classic tree")}</span>
            <ChevronDown />
            <select
              aria-label={ui("Tree layout")}
              value={fan ? "Fan" : "Tree"}
              onChange={(e) => switchView(e.target.value)}
            >
              <option value="Tree">
                {ui("Classic tree")} · {ui("All relatives and generations")}
              </option>
              <option value="Fan">
                {ui("Fan chart")} · {ui("Parents and their ancestors")}
              </option>
            </select>
          </label>
        </div>
        <div className="toolbar">
          <button
            type="button"
            aria-label={ui("Zoom out")}
            onClick={() => zoom(1 / fanZoomStep)}
          >
            <Minus />
          </button>
          <span className="scaleReading" dir="ltr">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            aria-label={ui("Zoom in")}
            onClick={() => zoom(fanZoomStep)}
          >
            <Plus />
          </button>
          <button
            type="button"
            aria-label={ui("Fit tree")}
            title={ui("Fit tree")}
            onClick={resetCamera}
          >
            <Scan />
          </button>
        </div>
      </div>
      {branches.length > 0 && chart && pedigree && (
        <div className="branchList">
          <button type="button" onClick={() => chooseDepth(showAll ? 0 : null)}>
            {showAll ? <Expand /> : <Shrink />}
            {showAll
              ? ui("All {count} generations").replace(
                  "{count}",
                  String(pedigree.depth + 1),
                )
              : ui("Close family")}
          </button>
          <label className="layoutChoice">
            <GitFork />
            <span>
              <bdi>
                {branches.find((s) => s.path === branch)?.person.name ??
                  ui("Branches")}
              </bdi>
            </span>
            <ChevronDown />
            <select
              aria-label={ui("Zoom to a branch")}
              value={branch}
              onChange={(e) => expandBranch(e.target.value)}
            >
              <option value="">{ui("All branches")}</option>
              {branches.map((s) => (
                <option key={s.path} value={s.path}>
                  {s.person.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {chart && (!chart.depth || chart.truncated) && (
        <div className="fanNote">
          {ui(
            chart.depth
              ? "Center on an ancestor to see earlier generations."
              : "No parents shown for this person.",
          )}
        </div>
      )}
      <div className="worldTree" ref={layer}>
        {chart ? (
          <Fan
            chart={chart}
            pick={pick}
            scale={scale}
            portraits={portraits}
            compact={compact}
            preview={preview}
            bands={bands}
            expand={expandBranch}
          />
        ) : (
          <>
            <svg className="lines" width="1" height="1" aria-hidden="true">
              {rings.map(
                (c) =>
                  c.stem && (
                    <g
                      key={c.id}
                      transform={direction < 0 ? "scale(-1 1)" : undefined}
                      data-tone={nodes.find((n) => n.id === c.people[0])?.tone}
                      style={{ strokeWidth: Math.max(2, 1.15 / scale) }}
                    >
                      <path d={c.stem} />
                    </g>
                  ),
              )}
              {lines.map(({ parts, tone, members, underpass }, i) => (
                <g
                  key={i}
                  transform={direction < 0 ? "scale(-1 1)" : undefined}
                  data-tone={tone}
                  data-trace={roles ? members.includes(tracing) : undefined}
                  style={{ strokeWidth: Math.max(2, 1.15 / scale) }}
                >
                  {underpass !== undefined && (
                    <path
                      className="gap"
                      d={parts
                        .slice(underpass)
                        .map((p) => p.path)
                        .join(" ")}
                      style={{ strokeWidth: Math.max(11, 5 / scale) }}
                    />
                  )}
                  {parts.map((part, j) => (
                    <path
                      key={j}
                      d={part.path}
                      strokeDasharray={part.weak ? "5 6" : undefined}
                    />
                  ))}
                </g>
              ))}
              {rings.map(
                (c) =>
                  c.divorce && (
                    <path
                      key={c.id}
                      className="divorced"
                      transform={`translate(${direction * c.bar.x} ${c.bar.y})`}
                      d="M-9 11 L1 -11 M-1 11 L9 -11"
                      style={{ strokeWidth: Math.max(2.5, 1.4 / scale) }}
                    />
                  ),
              )}
            </svg>
            {rings.map((c) => {
              const quiet = roles && !c.people.includes(tracing);
              const names = c.people
                .map((id) => people.get(id)?.name)
                .join(" · ");
              return (
                <div
                  key={c.id}
                  className="marriage"
                  data-trace={quiet ? false : undefined}
                  style={{ left: direction * c.x, top: c.y }}
                >
                  <button
                    type="button"
                    className={"ring" + (c.pictures ? " hasPictures" : "")}
                    aria-label={[ui("Marriage"), names, c.divorce && divorceLabel(c.divorce)]
                      .filter(Boolean)
                      .join(" · ")}
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse" && !drag.current.size)
                        openPeek(c, e.currentTarget);
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === "mouse") leavePeek();
                    }}
                    onClick={(e) => {
                      const type = (e.nativeEvent as PointerEvent).pointerType;
                      if (c.event && type === "mouse")
                        pick("event", c.event.id);
                      else openPeek(c, e.currentTarget);
                    }}
                  >
                    <Rings />
                  </button>
                  {(c.year != null || c.divorce) && (
                    <span dir={c.divorce ? "auto" : "ltr"}>
                      {[c.year, c.divorce && divorceLabel(c.divorce)]
                        .filter((x) => x != null)
                        .join(" · ")}
                    </span>
                  )}
                </div>
              );
            })}
            {nodes.map(({ id, x, y, tone, via }) => {
              const p = people.get(id)!;
              const role = roles?.get(id);
              return (
                <div
                  key={id}
                  className={"limb" + (phone ? " compactAncestor" : "")}
                  data-name={scale < 0.46 ? p.name : undefined}
                  data-tone={tone}
                  data-trace={roles ? id === tracing || !!role : undefined}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse" && !drag.current.size)
                      trace(id);
                  }}
                  onPointerLeave={() => trace("")}
                  onFocus={(e) => {
                    if (e.target.matches(":focus-visible")) trace(id);
                  }}
                  onBlur={() => trace("")}
                  style={{ left: direction * x, top: y }}
                >
                  <button
                    type="button"
                    className={
                      "person" +
                      (id === focus ? " chosen" : "") +
                      (tentative(p) ? " possible" : "")
                    }
                    data-id={id}
                    onClick={() => pick("person", id)}
                  >
                    <Face portraits={portraits} id={id} />
                    <strong
                      dir="auto"
                      title={scale >= 0.46 ? p.name : undefined}
                    >
                      {p.name}
                    </strong>
                    {role ? (
                      <small className="kinship">
                        {ui(role.title)}
                        {role.weak ? " ?" : ""}
                      </small>
                    ) : (
                      <small dir="ltr" title={years(p)}>
                        {phone && !p.born && !p.died
                          ? "?–?"
                          : years(p).replace(/ – /g, "–")}
                      </small>
                    )}
                  </button>
                  {via && (
                    <button
                      type="button"
                      className="relationCaption"
                      onClick={() => onFocus(via.id)}
                      title={people.get(via.id)?.name}
                    >
                      <span>
                        {via.weak ? "? " : ""}
                        {ui(via.label)} · <bdi>{people.get(via.id)?.name}</bdi>
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
      {peek && (
        <MarriagePeek
          key={peek.couple.id}
          peek={peek}
          ctx={{ g, attached, pick, mode, limited }}
          enter={keepPeek}
          leave={leavePeek}
          close={closePeek}
        />
      )}
      {g.root && focus !== g.root && (
        <button
          type="button"
          className="reset soft"
          onClick={() => onFocus(g.root!)}
        >
          <Undo2 />
          {ui("Back to")} <bdi>{people.get(g.root!)?.name}</bdi>
        </button>
      )}
      {(chart?.sectors.some((s) => s.uncertain) ||
        preview?.arcs.some((s) => s.uncertain) ||
        lines.some((l) => l.parts.some((p) => p.weak)) ||
        nodes.some((n) => n.via?.weak || tentative(people.get(n.id)!))) && (
        <div className="treeLegend">
          <i />
          {ui("Uncertain")}
        </div>
      )}
    </section>
  );
}
