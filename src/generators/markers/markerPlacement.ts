/** Draws cells for every marker kind and puts the markers on the map. */

import type { MarkerConfig } from "@/types/MarkerConfig";
import type { Marker } from "@/types/models";
import { last } from "@/utils";
import { TIME } from "@/utils/debug";
import type { MarkerHost } from "./markerHost";

export function placeMarkerTypes(host: MarkerHost, config: MarkerConfig[]) {
  const { pack } = host.worldContext;
  TIME && console.time("addMarkers");

  config.forEach(({ type, icon, dx, dy, px, min, each, multiplier, list, add }) => {
    if (multiplier === 0) return;

    const candidates = Array.from(list(pack));
    let quantity = getQuantity(candidates, min, each, multiplier);
    // uncomment for debugging:
    // console.info(`${icon} ${type}: each ${each} of ${candidates.length}, min ${min} candidates. Got ${quantity}`);

    while (quantity && candidates.length) {
      const [cell] = extractAnyElement(candidates);
      const marker = addMarker(host, { icon, type, dx, dy, px }, { cell });
      if (!marker) continue;
      add(`marker${marker.i}`, cell);
      quantity--;
    }
  });

  host.occupied = [];
  TIME && console.timeEnd("addMarkers");
}

function getQuantity(array: number[], min: number, each: number, multiplier: number) {
  if (!array.length || array.length < min / multiplier) return 0;
  const requestQty = Math.ceil((array.length / each) * multiplier);
  return Math.min(array.length, requestQty);
}

function extractAnyElement(array: number[]) {
  const index = Math.floor(Math.random() * array.length);
  return array.splice(index, 1);
}

export function addMarker(host: MarkerHost, base: Partial<Marker>, partialMarker: Partial<Marker>): Marker | undefined {
  const { pack } = host.worldContext;
  if (partialMarker.cell === undefined) return;
  const i = last(pack.markers)?.i + 1 || 0;
  const [x, y] = getMarkerCoordinates(host, partialMarker.cell);
  const marker = { ...base, x, y, ...partialMarker, i } as Marker;
  pack.markers.push(marker);
  host.occupied[marker.cell] = true;
  return marker;
}

function getMarkerCoordinates(host: MarkerHost, cell: number) {
  const { pack } = host.worldContext;
  const { cells, burgs } = pack;
  const burgId = cells.burg[cell];

  if (burgId) {
    const { x, y } = burgs[burgId];
    return [x, y];
  }

  return cells.p[cell];
}
