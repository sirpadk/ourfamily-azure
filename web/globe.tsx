import { globeRadius, rotateGlobe, zoomGlobe, wheelAction } from "./navigation";
import { participantLabels } from "./event-display";
import { ui, isHebrew } from "./language";
import { useEffect, useRef, useState } from "react";
import {
  geoDistance,
  geoGraticule10,
  geoOrthographic,
  geoPath,
  geoCentroid,
} from "d3-geo";
import { feature, mesh } from "topojson-client";
import earth from "world-atlas/countries-110m.json";
import { Plus, Minus, Scan, Search, ArrowUpRight } from "lucide-react";
import { Confidence, Props, ordered, when, tentative } from "./common";
const land = feature(earth as any, earth.objects.land as any),
  borders = mesh(
    earth as any,
    earth.objects.countries as any,
    (a, b) => a !== b,
  ),
  grid = geoGraticule10();
type Pt = [number, number];
type Dot = { id: string; point: Pt; name: string; count: number };
export function Globe({ g, pick }: Props) {
  const surface = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    pins = useRef<HTMLDivElement>(null);
  const [query, setQ] = useState(""),
    [view, setView] = useState<"places" | "journeys">("places");
  const people = new Map(g.people.map((p) => [p.id, p]));
  const places = g.places
    .map((p) => ({
      ...p,
      entries: g.events
        .filter((e) => e.locations?.some((l) => l.place === p.id))
        .sort(ordered),
    }))
    .sort((a, b) => b.entries.length - a.entries.length);
  const dots: Dot[] = places
    .filter((p) => p.lng != null && p.lat != null)
    .map((p) => ({
      id: p.id,
      point: [p.lng!, p.lat!],
      name: p.name,
      count: p.entries.length,
    }));
  const journeys = g.events
    .flatMap((e) => {
      const a = e.locations?.filter((l) => l.role === "origin"),
        b = e.locations?.filter((l) => l.role === "destination");
      if (a?.length !== 1 || b?.length !== 1 || a[0].place === b[0].place)
        return [];
      const from = dots.find((d) => d.id === a[0].place),
        to = dots.find((d) => d.id === b[0].place);
      return from && to ? [{ from, to, e }] : [];
    })
    .sort((a, b) => ordered(a.e, b.e));
  const position = useRef({ lng: 0, lat: 0, k: 1 }),
    active = useRef(""),
    frame = useRef(0),
    pending = useRef(0);
  const draw = () => {
    const c = canvas.current!,
      ctx = c.getContext("2d")!,
      dpr = Math.min(window.devicePixelRatio || 1, 2),
      w = c.clientWidth,
      h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { lng, lat, k } = position.current,
      r = globeRadius(w, h, k),
      x = w / 2,
      y = h / 2;
    const projection = geoOrthographic()
      .rotate([-lng, -lat])
      .translate([x, y])
      .scale(r)
      .precision(0.36);
    const path = geoPath(projection, ctx);
    const sphere = { type: "Sphere" } as const;
    const ocean = ctx.createRadialGradient(
      x - r * 0.35,
      y - r * 0.5,
      0,
      x,
      y,
      r,
    );
    ocean.addColorStop(0, "#3d7979");
    ocean.addColorStop(0.82, "#164f57");
    ocean.addColorStop(1, "#11383e");
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = ocean;
    ctx.fill();
    ctx.beginPath();
    path(grid);
    ctx.strokeStyle = "#dbecd938";
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.beginPath();
    path(land);
    ctx.fillStyle = "#d6d3b2";
    ctx.fill();
    ctx.strokeStyle = "#faf2cb";
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.beginPath();
    path(borders);
    ctx.strokeStyle = "#947d6059";
    ctx.lineWidth = 0.6;
    ctx.stroke();
    const shade = ctx.createRadialGradient(
      x - r * 0.16,
      y - r * 0.22,
      r * 0.24,
      x,
      y,
      r,
    );
    shade.addColorStop(0, "#fffbdf15");
    shade.addColorStop(0.76, "#133c3f08");
    shade.addColorStop(1, "#021e2a66");
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = shade;
    ctx.fill();
    if (k < 1.4) {
      ctx.beginPath();
      ctx.arc(x, y, r + 10, 0, Math.PI * 2);
      ctx.strokeStyle = "#8a623e66";
      ctx.stroke();
      for (let i = 0; i < 180; i++) {
        const t = (i * Math.PI) / 90;
        ctx.beginPath();
        ctx.moveTo(x + Math.sin(t) * (r + 10), y + Math.cos(t) * (r + 10));
        ctx.lineTo(
          x + Math.sin(t) * (r + (i % 5 ? 13 : 18)),
          y + Math.cos(t) * (r + (i % 5 ? 13 : 18)),
        );
        ctx.stroke();
      }
    }
    ctx.lineWidth = 1.6;
    for (const { from, to, e } of journeys) {
      ctx.beginPath();
      path({ type: "LineString", coordinates: [from.point, to.point] });
      ctx.strokeStyle = active.current === e.id ? "#ffca67" : "#c55334";
      ctx.setLineDash(
        tentative(e) ? [5, 6] : e.status === "documented" ? [] : [1.5, 4],
      );
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const used: Pt[] = [];
    const visible = new Set<string>();
    for (const dot of [...dots].sort(
      (a, b) =>
        Number(b.id === active.current) - Number(a.id === active.current),
    )) {
      const coords = projection(dot.point);
      if (!coords || geoDistance([lng, lat], dot.point) > Math.PI / 2) continue;
      const [dx, dy] = coords;
      if (dx < 0 || dy < 0 || dx > w || dy > h) continue;
      if (used.some((p) => Math.hypot(dx - p[0], dy - p[1]) < 24)) {
        ctx.fillStyle = "#a74530";
        ctx.beginPath();
        ctx.arc(dx, dy, 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      used.push(coords);
      visible.add(dot.id);
      const pin = pins.current!.children[dots.indexOf(dot)] as HTMLElement;
      pin.style.transform =
        "translate(" +
        Math.round(dx - 20) +
        "px," +
        Math.round(dy - 20) +
        "px)";
      pin.dataset.label = String(
        (used.length < 5 &&
          !used
            .slice(0, -1)
            .some((p) => Math.hypot(p[0] - dx, p[1] - dy) < 84) &&
          dx < w - 86) ||
          dot.id === active.current,
      );
    }
    dots.forEach((d, i) => {
      (pins.current!.children[i] as HTMLElement).hidden = !visible.has(d.id);
    });
  };
  const requestDraw = () => {
    cancelAnimationFrame(frame.current);
    if (!pending.current)
      pending.current = requestAnimationFrame(() => {
        pending.current = 0;
        if (canvas.current) draw();
      });
  };
  const reset = () => {
    cancelAnimationFrame(frame.current);
    const center = dots.length
      ? geoCentroid({
          type: "MultiPoint",
          coordinates: dots.map((d) => d.point),
        })
      : [10, 25];
    position.current = { lng: center[0] || 0, lat: center[1] || 0, k: 1 };
    active.current = "";
    draw();
  };
  function radius() {
    const el = canvas.current!;
    return globeRadius(el.clientWidth, el.clientHeight, position.current.k);
  }
  function rotate(dx: number, dy: number) {
    position.current = rotateGlobe(position.current, radius(), dx, dy);
    requestDraw();
  }
  function zoom(factor: number, clientX?: number, clientY?: number) {
    const rect = canvas.current!.getBoundingClientRect();
    const x = clientX == null ? 0 : clientX - rect.left - rect.width / 2;
    const y = clientY == null ? 0 : clientY - rect.top - rect.height / 2;
    position.current = zoomGlobe(position.current, radius(), factor, x, y);
    requestDraw();
  }
  const pointers = useRef(new Map<number, Pt>());
  function go(point: Pt, id: string) {
    cancelAnimationFrame(frame.current);
    active.current = id;
    const start = { ...position.current },
      now = performance.now(),
      delta = ((point[0] - start.lng + 540) % 360) - 180;
    const tick = (time: number) => {
      if (!canvas.current) return;
      const t = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 1
        : 1 - Math.pow(1 - Math.min(1, (time - now) / 580), 4);
      position.current = {
        lng: start.lng + t * delta,
        lat: start.lat + t * (point[1] - start.lat),
        k: start.k + (Math.min(3, Math.max(1.4, start.k)) - start.k) * t,
      };
      draw();
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }
  useEffect(() => {
    const el = surface.current!,
      ro = new ResizeObserver(draw);
    ro.observe(el);
    reset();
    let previousScale = 0;
    function wheel(e: WheelEvent) {
      if (e.target instanceof Element && e.target.closest(".toolbar")) return;
      e.preventDefault();
      if (previousScale) return;
      const action = wheelAction(e);
      if (action.factor !== undefined)
        zoom(action.factor, e.clientX, e.clientY);
      else rotate(action.dx, action.dy);
    }
    // Safari on macOS reports native GestureEvents instead of ctrl-wheel.
    function gesture(event: Event) {
      const e = event as MouseEvent & { scale: number };
      event.preventDefault();
      if (event.type === "gestureend") {
        previousScale = 0;
        return;
      }
      if (pointers.current.size > 1) return;
      if (event.type === "gesturestart") previousScale = 1;
      if (e.scale > 0) {
        zoom(e.scale / (previousScale || 1), e.clientX, e.clientY);
        previousScale = e.scale;
      }
    }
    const events = ["gesturestart", "gesturechange", "gestureend"];
    for (const name of events)
      el.addEventListener(name, gesture, { passive: false });
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
      for (const name of events) el.removeEventListener(name, gesture);
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(pending.current);
      pending.current = 0;
    };
  }, [g]);
  const end = (e: React.PointerEvent) => pointers.current.delete(e.pointerId);
  return (
    <section className="atlas">
      <div
        ref={surface}
        className="planet"
        tabIndex={0}
        aria-label={ui("Family globe")}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          switch (e.key) {
            case "ArrowLeft":
              rotate(48, 0);
              break;
            case "ArrowRight":
              rotate(-48, 0);
              break;
            case "ArrowUp":
              rotate(0, 48);
              break;
            case "ArrowDown":
              rotate(0, -48);
              break;
            case "+":
            case "=":
              zoom(1.3);
              break;
            case "-":
              zoom(1 / 1.3);
              break;
            case "0":
              reset();
              break;
            default:
              return;
          }
          e.preventDefault();
        }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button")) return;
          cancelAnimationFrame(frame.current);
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
        }}
        onPointerMove={(e) => {
          const points = pointers.current,
            p = points.get(e.pointerId);
          if (!p) return;
          const other = [...points].find(([i]) => i !== e.pointerId)?.[1];
          if (other) {
            // Keep the other finger fixed, allowing pinch and pan together.
            zoom(
              Math.hypot(e.clientX - other[0], e.clientY - other[1]) /
                Math.max(1, Math.hypot(p[0] - other[0], p[1] - other[1])),
              other[0],
              other[1],
            );
          } else rotate(e.clientX - p[0], e.clientY - p[1]);
          points.set(e.pointerId, [e.clientX, e.clientY]);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <canvas
          ref={canvas}
          aria-label={ui(
            "Globe of family places. Select any place in the list for its history.",
          )}
        />
        <div ref={pins} className="pins">
          {dots.map((d) => (
            <button
              type="button"
              key={d.id}
              aria-label={d.name}
              title={d.name}
              onClick={() => {
                go(d.point, d.id);
                pick("place", d.id);
              }}
            >
              <span dir="auto">{d.name}</span>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <button
            type="button"
            aria-label={ui("Zoom out")}
            onClick={() => zoom(0.75)}
          >
            <Minus />
          </button>
          <button
            type="button"
            aria-label={ui("Zoom in")}
            onClick={() => zoom(1.5)}
          >
            <Plus />
          </button>
          <button type="button" aria-label={ui("Reset globe")} onClick={reset}>
            <Scan />
          </button>
        </div>
      </div>
      <div className="index">
        <div className="indexHead">
          <div className="switcher">
            <button
              type="button"
              aria-pressed={view === "places"}
              onClick={() => setView("places")}
            >
              {ui("Places")}
            </button>
            {journeys.length > 0 && (
              <button
                type="button"
                aria-pressed={view === "journeys"}
                onClick={() => setView("journeys")}
              >
                {ui("Journeys")}
              </button>
            )}
          </div>
          {view === "places" && (
            <label className="search">
              <Search />
              <input
                name="place"
                aria-label={ui("Search places")}
                value={query}
                onChange={(e) => setQ(e.target.value)}
                placeholder={ui("Find a place")}
              />
            </label>
          )}
        </div>
        {view === "places"
          ? places
              .filter((p) =>
                [p.name, p.country, ...(p.aliases || [])]
                  .join(" ")
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((p) => (
                <button
                  type="button"
                  className="row"
                  key={p.id}
                  onClick={() => {
                    if (p.lng != null) go([p.lng, p.lat!], p.id);
                    pick("place", p.id);
                  }}
                >
                  <div>
                    <strong dir="auto">{p.name}</strong>
                    <small>
                      {p.country && (
                        <>
                          <bdi>{p.country}</bdi> ·{" "}
                        </>
                      )}
                      {p.lat == null && <>{ui("Not mapped")} · </>}
                      <bdi>{p.entries.length}</bdi>{" "}
                      {ui(p.entries.length === 1 ? "event" : "events")}
                    </small>
                  </div>
                  <ArrowUpRight />
                </button>
              ))
          : journeys.map(({ from, to, e }) => (
              <button
                type="button"
                className="row"
                key={e.id}
                onClick={() => {
                  go(to.point, e.id);
                  pick("event", e.id);
                }}
              >
                <div>
                  <strong>
                    <bdi>{from.name}</bdi> {isHebrew() ? "←" : "→"}{" "}
                    <bdi>{to.name}</bdi>
                  </strong>
                  <small>
                    {[when(e), ...participantLabels(e, people)].join(" · ")}{" "}
                    <Confidence status={e.status} />
                  </small>
                </div>
                <ArrowUpRight />
              </button>
            ))}
        {!places.length && (
          <p>{ui("Add event locations to see where your family lived.")}</p>
        )}
        {view === "places" && (
          <p className="hint">
            {ui(
              "Pins show approximate locations. Lines connect recorded journeys. Modern borders from Natural Earth.",
            )}
          </p>
        )}
      </div>
    </section>
  );
}
