import { hashNumber, hashString } from "./hashing";

/** Cache key parts of land, water and network records. */

/**
 * State colours normally depend only on their own colour. While the Diplomacy Editor is open,
 * they instead depend on each state's relation to the selected state, so those values must also
 * participate in the cache signature.
 */
export function diplomacyStateSignature(
  states: ReadonlyArray<{ diplomacy?: readonly unknown[] }> | undefined,
  selectedStateId: number | null
): string {
  if (selectedStateId === null) return "diplomacy:none";
  const relations = (states ?? []).map(state => {
    const relation = state.diplomacy?.[selectedStateId];
    return typeof relation === "string" ? relation : "";
  });
  return `diplomacy:${selectedStateId}:${relations.join(",")}`;
}

export function zonesSignature(
  values: ReadonlyArray<{ cells?: number[]; color?: string; hidden?: boolean }> | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const zone of values) {
    hash = hashString(hash, zone?.color ?? "");
    hash = hashNumber(hash, zone?.hidden ? 1 : 0);
    hash = hashNumber(hash, zone?.cells?.length ?? 0);
    for (const cellId of zone?.cells ?? []) hash = hashNumber(hash, cellId);
  }
  return `${values.length}:${hash >>> 0}`;
}

export function featuresSignature(
  values:
    | ReadonlyArray<{ i?: number; type?: string; group?: string; firstCell?: number; vertices?: number[] }>
    | undefined,
  type: "lake" | "island"
): string {
  if (!values) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const feature of values) {
    if (!feature || feature.type !== type) continue;
    count++;
    hash = hashNumber(hash, feature.i ?? 0);
    hash = hashString(hash, feature.group ?? "");
    hash = hashNumber(hash, feature.firstCell ?? 0);
    hash = hashNumber(hash, feature.vertices?.length ?? 0);
    for (const vertexId of feature.vertices ?? []) hash = hashNumber(hash, vertexId);
  }
  return `${count}:${hash >>> 0}`;
}

export function iceSignature(
  values:
    | ReadonlyArray<{
        i?: number;
        type?: string;
        cellId?: number;
        points?: [number, number][];
        offset?: [number, number];
      }>
    | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const ice of values) {
    hash = hashNumber(hash, ice?.i ?? 0);
    hash = hashString(hash, ice?.type ?? "");
    hash = hashNumber(hash, ice?.cellId ?? -1);
    hash = hashNumber(hash, ice?.offset?.[0] ?? 0);
    hash = hashNumber(hash, ice?.offset?.[1] ?? 0);
    hash = hashNumber(hash, ice?.points?.length ?? 0);
    for (const point of ice?.points ?? []) {
      hash = hashNumber(hash, point[0]);
      hash = hashNumber(hash, point[1]);
    }
  }
  return `${values.length}:${hash >>> 0}`;
}

export function riversSignature(
  values:
    | ReadonlyArray<{
        i?: number;
        cells?: number[];
        points?: [number, number][];
        sourceWidth?: number;
        widthFactor?: number;
      }>
    | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const river of values) {
    hash = hashNumber(hash, river?.i ?? 0);
    hash = hashNumber(hash, river?.sourceWidth ?? 0);
    hash = hashNumber(hash, river?.widthFactor ?? 0);
    hash = hashNumber(hash, river?.cells?.length ?? 0);
    for (const cellId of river?.cells ?? []) hash = hashNumber(hash, cellId);
    hash = hashNumber(hash, river?.points?.length ?? 0);
    for (const point of river?.points ?? []) {
      hash = hashNumber(hash, point[0]);
      hash = hashNumber(hash, point[1]);
    }
  }
  return `${values.length}:${hash >>> 0}`;
}

export function routesSignature(
  values:
    | ReadonlyArray<{ i?: number; group?: string; cells?: number[]; points?: [number, number, number?][] }>
    | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const route of values) {
    hash = hashNumber(hash, route?.i ?? 0);
    hash = hashString(hash, route?.group ?? "");
    hash = hashNumber(hash, route?.cells?.length ?? 0);
    for (const cellId of route?.cells ?? []) hash = hashNumber(hash, cellId);
    hash = hashNumber(hash, route?.points?.length ?? 0);
    for (const point of route?.points ?? []) {
      hash = hashNumber(hash, point[0]);
      hash = hashNumber(hash, point[1]);
    }
  }
  return `${values.length}:${hash >>> 0}`;
}
