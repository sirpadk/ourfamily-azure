// Local addition: a ring for every couple in the classic tree, with a peek at what is known.
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { Entry, Graph } from "../src/graph";
import { eventTiming } from "./event-display";
import { Confidence, eventYear, file, tentative, type Props } from "./common";
import { forEvent, isImage } from "./catalog";
import { AddPhoto } from "./photos";
import { ui } from "./language";

export type Couple = {
  id: string;
  people: [string, string];
  x: number;
  y: number;
  stem: string;
  link: Graph["relationships"][number];
  event?: Entry;
  // Set when the couple is divorced. `bar` is where two slashes cross the line between them.
  divorce?: Entry;
  bar: { x: number; y: number };
  children: string[];
};
type Spot = { id: string; x: number; y: number };

// The ring hangs halfway between the line joining the couple and their children.
export function couples(g: Graph, nodes: Spot[], pitch: number): Couple[] {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const parents = new Map<string, Set<string>>();
  for (const r of g.relationships)
    if (r.kind === "parent")
      parents.set(r.to, (parents.get(r.to) ?? new Set()).add(r.from));
  return g.relationships.flatMap((link) => {
    const a = at.get(link.from),
      b = at.get(link.to);
    if (link.kind !== "partner" || !a || !b) return [];
    const children = g.people
      .filter((p) => {
        const set = parents.get(p.id);
        return set?.has(a.id) && set.has(b.id);
      })
      .map((p) => p.id);
    const near = a.y === b.y && Math.abs(a.x - b.x) <= pitch + 1;
    // Partners who stand apart are joined by a line above their cards.
    const y = near || children.length ? a.y + 60 : a.y - 84;
    const x = (a.x + b.x) / 2;
    return [
      {
        id: link.id,
        people: [a.id, b.id] as [string, string],
        x,
        y,
        stem: near && !children.length ? `M${x} ${a.y} V${y}` : "",
        link,
        event: g.events.find(
          (e) =>
            e.kind === "marriage" &&
            e.people.includes(a.id) &&
            e.people.includes(b.id),
        ),
        divorce: divorceOf(g, a.id, b.id),
        bar: { x, y: near ? a.y : a.y - 84 },
        children,
      },
    ];
  });
}

// The last divorce of these two, unless it is uncertain or they married each other again later.
export function divorceOf(g: Graph, a: string, b: string) {
  const both = g.events.filter(
    (e) => e.people.includes(a) && e.people.includes(b) && !tentative(e),
  );
  const divorce = both
    .filter((e) => e.kind === "divorce")
    .sort((x, y) => (eventYear(x) ?? -Infinity) - (eventYear(y) ?? -Infinity))
    .at(-1);
  const year = divorce && eventYear(divorce);
  const again =
    year != null &&
    both.some((e) => e.kind === "marriage" && (eventYear(e) ?? -Infinity) > year);
  return again ? undefined : divorce;
}
// "Divorced c. 2018", as short as the space beside the ring.
export function divorceLabel(e: Entry) {
  const year = weddingYear(e);
  const about = e.when?.normalized?.kind === "about";
  return [ui("Divorced"), about && year != null && ui("c."), year]
    .filter((x) => x || x === 0)
    .join(" ");
}

export function coupleImages(g: Graph, c: Couple, attached: Set<string>) {
  return g.media.filter(
    (m) =>
      attached.has(m.id) &&
      isImage(m) &&
      !m.derivedFrom &&
      ((c.event && forEvent(m, c.event)) ||
        (m.kind === "photo" &&
          m.people.length === 2 &&
          c.people.every((id) => m.people.includes(id)))),
  );
}

// Only a known year goes in the tree. A wide range stays in the peek.
export const weddingYear = (e?: Entry) =>
  e && (!e.when || ["on", "about"].includes(e.when.normalized?.kind ?? ""))
    ? eventYear(e)
    : undefined;

export function Rings() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="8.8" cy="12" r="5.6" />
      <circle cx="15.2" cy="12" r="5.6" />
    </svg>
  );
}

export type Peek = {
  couple: Couple;
  left: number;
  height: number;
  top?: number;
  bottom?: number;
};
export function MarriagePeek({
  peek,
  ctx,
  enter,
  leave,
  close,
}: {
  peek: Peek;
  ctx: Pick<Props, "g" | "attached" | "pick" | "mode" | "limited">;
  enter: () => void;
  leave: () => void;
  close: () => void;
}) {
  const { g, attached, pick } = ctx;
  const { couple: c } = peek;
  const box = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  const name = (id: string) => g.people.find((p) => p.id === id)?.name;
  const places = c.event?.locations
    ?.filter((l) => l.role === "site")
    .map((l) => g.places.find((p) => p.id === l.place)?.name)
    .filter(Boolean);
  const images = coupleImages(g, c, new Set(attached));
  const text = c.event?.text ?? c.link.note;
  // Nothing is said about the wedding, also not that its date is unknown.
  const closed = c.people.every((id) => ctx.limited?.has(id));
  return (
    <div
      ref={box}
      className="marriagePeek"
      role="dialog"
      aria-label={ui("Marriage")}
      style={{
        left: peek.left,
        top: peek.top,
        bottom: peek.bottom,
        maxHeight: peek.height,
      }}
      onPointerEnter={enter}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse" && !adding) leave();
      }}
    >
      <strong>
        <bdi>{name(c.people[0])}</bdi> · <bdi>{name(c.people[1])}</bdi>
      </strong>
      {!closed && <span className="peekDate">
        <bdi>
          {c.event ? eventTiming(c.event).date : ui("Wedding date unknown")}
        </bdi>
        {!!places?.length && (
          <>
            {" · "}
            <bdi>{places.join(", ")}</bdi>
          </>
        )}
      </span>}
      {!closed && c.divorce && (
        <span className="peekDate">
          {ui("Divorced")} · <bdi>{eventTiming(c.divorce).date}</bdi>
        </span>
      )}
      {text && (
        <p dir="auto" className="peekText">
          {text}
        </p>
      )}
      {!!c.children.length && (
        <p>
          {ui("Children")}: <bdi>{c.children.map(name).join(", ")}</bdi>
        </p>
      )}
      {!!images.length && (
        <div className="peekImages">
          {images.slice(0, 4).map((m) => (
            <button
              type="button"
              key={m.id}
              title={m.caption}
              aria-label={m.caption}
              onClick={() => pick("media", m.id)}
            >
              <img src={file("", m.id, true)} alt="" />
            </button>
          ))}
        </div>
      )}
      <div className="peekFoot">
        {!closed && <Confidence status={(c.event ?? c.divorce)?.status ?? c.link.status} />}
        {(c.event ?? c.divorce) && (
          <button
            type="button"
            onClick={() => pick("event", (c.event ?? c.divorce)!.id)}
          >
            {ui("Full details")}
            <ArrowRight />
          </button>
        )}
      </div>
      {ctx.mode === "serve" && !c.event && (
        <AddPhoto
          people={c.people}
          onOpen={setAdding}
        />
      )}
    </div>
  );
}
