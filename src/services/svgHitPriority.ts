/**
 * SVG hit priority for map clicks and hover tooltips.
 *
 * SVG resolves pointer events purely by paint order, but #coastline carries a deliberately wide
 * transparent hit stroke (see draw-features.ts) and sits above #rivers in the layer stack. Near a
 * shore that stroke swallows clicks meant for a river mouth, so the coastline editor opens instead.
 *
 * Smaller features must win over larger ones: burg icons > routes > rivers > coastline. Burg icons
 * and routes already paint above #coastline; rivers do not, and moving the #rivers layer up would
 * change how rivers draw over relief, regions and borders. Instead, when the event target belongs
 * to #coastline, look beneath it for a river (or a route in a legacy layer order) and prefer that.
 */

export type CoastlineUnderlyingHit = { kind: "river"; el: SVGElement } | { kind: "route"; el: SVGElement };

function isInCoastline(el: Element | null | undefined): boolean {
  return Boolean(el?.closest?.("#coastline"));
}

function classifyHit(el: Element): CoastlineUnderlyingHit | null {
  const parent = el.parentElement;
  // Rivers: <path id="riverN"> directly inside #rivers.
  if (parent?.id === "rivers" && el.id) return { kind: "river", el: el as SVGElement };
  // Routes: <path id="routeN"> inside #routes > #roads|#trails|#searoutes|...
  if (parent?.parentElement?.id === "routes" && el.id) return { kind: "route", el: el as SVGElement };
  return null;
}

/**
 * When `target` is part of the coastline, returns the highest-priority smaller feature (route,
 * then river) under the pointer; otherwise null so the caller keeps its normal dispatch.
 */
export function findFeatureUnderCoastline(
  target: Element | null | undefined,
  clientX: number,
  clientY: number,
  doc: Document = document
): CoastlineUnderlyingHit | null {
  if (!isInCoastline(target)) return null;
  if (typeof doc.elementsFromPoint !== "function") return null;

  let river: CoastlineUnderlyingHit | null = null;
  for (const el of doc.elementsFromPoint(clientX, clientY)) {
    const hit = classifyHit(el);
    if (!hit) continue;
    if (hit.kind === "route") return hit;
    river ??= hit;
  }
  return river;
}
