import { curveCatmullRom, easeLinear, line, select } from "d3";
import {
  getCaravans,
  getTradeAnimLayer,
  getViewApi,
  getViewContext,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Caravan } from "@/extensions/economy/generators/marketTypes";
import { TradeAnimation } from "@/extensions/economy/generators/trade-animation";
import type { Point } from "@/extensions/hostCore";
import { minmax } from "@/extensions/hostUtils";

const lineGen = line<Point>().curve(curveCatmullRom.alpha(0.1));

const MARKER_SYMBOLS = {
  water: { id: "trade-marker-water", src: "./images/markers/ship.svg" },
  land: { id: "trade-marker-land", src: "./images/markers/wagon.svg" }
} as const;

let symbolsReady: Promise<void> | null = null;
let highlightedPoints: Point[] | null = null;

export function getHighlightedPoints(): Point[] | null {
  return highlightedPoints;
}

function getOrCreateDefs(): Element {
  const layer = getTradeAnimLayer();
  if (!layer) return document.createElementNS("http://www.w3.org/2000/svg", "g"); // fallback
  const existing = layer.select<Element>("#trade-markers").node();
  if (existing) return existing;
  return layer.append<SVGGElement>("g").attr("id", "trade-markers").node()!;
}

function ensureSymbols(): Promise<void> {
  if (symbolsReady) return symbolsReady;
  symbolsReady = (async () => {
    const defs = getOrCreateDefs();
    await Promise.all(
      Object.values(MARKER_SYMBOLS).map(async ({ id, src }) => {
        if (defs.querySelector(`#${id}`)) return;
        const text = await fetch(src).then(r => r.text());
        const svgNode = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
        const symbol = document.createElementNS("http://www.w3.org/2000/svg", "symbol");
        symbol.id = id;
        const vb = svgNode.getAttribute("viewBox");
        if (vb) symbol.setAttribute("viewBox", vb);
        while (svgNode.firstChild) symbol.appendChild(svgNode.firstChild);
        defs.appendChild(symbol);
      })
    );
  })();
  return symbolsReady;
}

export function getCaravanPosition(caravan: Caravan): {
  x: number;
  y: number;
  angle: number;
  type: "land" | "water" | "sea" | "river";
} {
  const segments = caravan.routeSegments;
  if (!segments || segments.length === 0) return { x: 0, y: 0, angle: 0, type: "land" };

  const targetDistance = caravan.currentDistance / getWorldContext().distanceScale;
  let currentDist = 0;

  for (const seg of segments) {
    const points = seg.points;
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[i + 1];
      const dist = Math.hypot(x2 - x1, y2 - y1);

      if (currentDist + dist >= targetDistance) {
        const frac = dist > 0 ? (targetDistance - currentDist) / dist : 0;
        const clampedFrac = Math.max(0, Math.min(1, frac));
        const x = x1 + (x2 - x1) * clampedFrac;
        const y = y1 + (y2 - y1) * clampedFrac;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        return { x, y, angle, type: seg.type };
      }
      currentDist += dist;
    }
  }

  const lastSeg = segments[segments.length - 1];
  const lastPoint = lastSeg.points[lastSeg.points.length - 1];
  return { x: lastPoint[0], y: lastPoint[1], angle: 0, type: lastSeg.type };
}

export async function draw(): Promise<void> {
  if (getViewContext().renderMode === "webglHybrid") {
    getViewApi().requestWebglRender();
    return;
  }

  const layer = getTradeAnimLayer();
  if (!layer) return;

  const caravans = getCaravans().filter(c => c.state === "transit");

  if (caravans.length === 0) {
    layer.selectAll("g.caravan").remove();
    return;
  }

  await ensureSymbols();

  const animOptions = TradeAnimation.getOptions();
  const size = animOptions.markerSize;

  const groups = layer.selectAll<SVGGElement, Caravan>("g.caravan").data(caravans, getCaravanInstanceKey);

  groups.exit().transition().duration(500).style("opacity", 0).remove();

  const enter = groups.enter().append("g").attr("class", "caravan");

  enter.append("use").attr("pointer-events", "none");

  enter
    .append("circle")
    .attr("r", minmax(size, 2, 6))
    .attr("fill", "none")
    .attr("stroke", "none")
    .attr("pointer-events", "all")
    .style("cursor", "pointer")
    .on("pointerdown", (e: PointerEvent) => e.stopPropagation())
    .on("pointerup", (e: PointerEvent) => e.stopPropagation())
    .on("click", (e: MouseEvent, d) => {
      e.stopPropagation();
      document.dispatchEvent(new CustomEvent("trade:showDetails", { detail: { caravan: d } }));
    });

  const update = enter.merge(groups);

  update.each(function (d) {
    const group = select(this);
    const { x, y, angle, type } = getCaravanPosition(d);

    const imgSize = type === "land" ? size / 1.6 : size;
    group
      .select("use")
      .attr("href", `#trade-marker-${type}`)
      .attr("width", imgSize)
      .attr("height", imgSize)
      .attr("x", -imgSize / 2)
      .attr("y", -imgSize / 2);

    group.select("circle").attr("r", minmax(size, 2, 6));

    const transform = `translate(${x}, ${y}) rotate(${(angle * 180) / Math.PI})`;

    if (this.getAttribute("data-initialized")) {
      // Smooth interpolation to new position
      group.transition().duration(800).ease(easeLinear).attr("transform", transform);
    } else {
      group.attr("transform", transform);
      this.setAttribute("data-initialized", "true");
    }
  });
}

export function clear(): void {
  if (getViewContext().renderMode === "webglHybrid") {
    getViewApi().requestWebglRender();
    return;
  }
  getTradeAnimLayer()?.selectAll("g.caravan").interrupt().remove();
}

/** Stable join key so a reused numeric id is not treated as the same shipment. */
export function getCaravanInstanceKey(caravan: Caravan): string {
  const firstDeal = caravan.payload[0]?.dealId ?? "none";
  return [
    caravan.i,
    caravan.sellerType,
    caravan.seller,
    caravan.buyerType,
    caravan.buyer,
    Math.round(caravan.totalDistance),
    firstDeal,
    caravan.state
  ].join(":");
}

function flattenRoutePoints(caravan: Caravan): Point[] {
  return (caravan.routeSegments ?? [])
    .flatMap((segment, index) => (index === 0 ? segment.points : segment.points.slice(1)))
    .map(point => [point[0], point[1]] as Point);
}

function isShortHighlightHop(points: Point[]): boolean {
  if (points.length !== 2) return false;
  return Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]) <= 80;
}

/**
 * Map highlight for a shipment. A two-point start→end chord is only kept for a
 * short local hop; a long chord is replaced by the real land/sea path, or
 * omitted, so a reused trade id cannot paint a red line across the ocean.
 */
export function getCaravanHighlightPoints(caravan: Caravan): Point[] {
  const fromSegments = flattenRoutePoints(caravan);
  if (fromSegments.length >= 3 || isShortHighlightHop(fromSegments)) return fromSegments;

  const start = fromSegments[0];
  const end = fromSegments[fromSegments.length - 1];
  if (!start || !end) return [];

  const world = getWorldContext();
  const firstPoint = caravan.routeSegments?.[0]?.points[0];
  const lastSegment = caravan.routeSegments?.[caravan.routeSegments.length - 1];
  const lastPoint = lastSegment?.points[lastSegment.points.length - 1];
  const startCell = typeof firstPoint?.[2] === "number" ? firstPoint[2] : undefined;
  const endCell = typeof lastPoint?.[2] === "number" ? lastPoint[2] : undefined;
  if (startCell === undefined || endCell === undefined || startCell === endCell) return [];

  const resolved = world.pack.cells?.routes ? TradeAnimation.findRoutePath(startCell, endCell) : null;
  if (!resolved?.points?.length) return [];
  if (resolved.points.length >= 3 || isShortHighlightHop(resolved.points)) return resolved.points;
  return [];
}

export function highlight(points: Point[]): void {
  highlightedPoints = points;
  if (getViewContext().renderMode === "webglHybrid") {
    getViewApi().requestWebglRender();
    return;
  }
  const anim = getTradeAnimLayer();
  if (!anim) return;
  anim.selectAll("path.highlight").remove();
  anim.style("display", null);
  anim
    .append("path")
    .attr("class", "highlight")
    .attr("d", lineGen(points) || "")
    .attr("fill", "none")
    .attr("stroke", "red")
    .attr("stroke-width", 2)
    .attr("stroke-opacity", 0.7)
    .attr("stroke-dasharray", "none")
    .attr("stroke-linecap", "round");
}

export function clearHighlight(): void {
  highlightedPoints = null;
  if (getViewContext().renderMode === "webglHybrid") {
    getViewApi().requestWebglRender();
    return;
  }
  getTradeAnimLayer()?.selectAll("path.highlight").remove();
}

export function getCaravansAtPoint(mapPoint: Point, padding: number): Caravan[] {
  const caravans = getCaravans();
  if (!caravans.length) return [];
  const animOptions = TradeAnimation.getOptions();
  const displayLimit = Math.min(caravans.length, animOptions.concurrent);
  const activeCaravans = caravans.slice(0, displayLimit);

  const [x, y] = mapPoint;
  const threshold = padding + animOptions.markerSize;

  return activeCaravans.filter(c => {
    const pos = getCaravanPosition(c);
    return Math.hypot(pos.x - x, pos.y - y) <= threshold;
  });
}
