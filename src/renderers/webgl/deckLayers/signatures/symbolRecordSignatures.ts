import { hashNumber, hashString } from "./hashing";

/** Cache key parts of the records drawn as icons or text. */

export function emblemsSignature(
  states: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    center?: number;
    pole?: [number, number];
    color?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }>,
  provinces: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    center?: number;
    pole?: [number, number];
    color?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }>,
  burgs: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    cell?: number;
    state?: number;
    x?: number;
    y?: number;
    group?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }>
): string {
  let count = 0;
  let hash = 2166136261;
  for (const item of states) {
    if (!item.i || item.removed || !item.coa || item.coa.size === 0) continue;
    count++;
    hash = hashEmblemItem(hash, "state", item);
  }
  for (const item of provinces) {
    if (!item.i || item.removed || !item.coa || item.coa.size === 0) continue;
    count++;
    hash = hashEmblemItem(hash, "province", item);
  }
  for (const item of burgs) {
    if (!item.i || item.removed || !item.coa || item.coa.size === 0) continue;
    count++;
    hash = hashEmblemItem(hash, "burg", item);
  }
  return `${count}:${hash >>> 0}`;
}

function hashEmblemItem(
  hash: number,
  type: string,
  item: {
    i?: number;
    center?: number;
    cell?: number;
    state?: number;
    x?: number;
    y?: number;
    pole?: [number, number];
    color?: string;
    group?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }
): number {
  let next = hashString(hash, type);
  next = hashNumber(next, item.i ?? 0);
  next = hashNumber(next, item.center ?? item.cell ?? 0);
  next = hashNumber(next, item.state ?? 0);
  next = hashNumber(next, item.x ?? 0);
  next = hashNumber(next, item.y ?? 0);
  next = hashNumber(next, item.pole?.[0] ?? 0);
  next = hashNumber(next, item.pole?.[1] ?? 0);
  next = hashString(next, item.color ?? "");
  next = hashString(next, item.group ?? "");
  next = hashNumber(next, item.coa?.size ?? 1);
  next = hashNumber(next, item.coa?.x ?? 0);
  next = hashNumber(next, item.coa?.y ?? 0);
  return next;
}

export function burgIconsSignature(
  burgs: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    cell?: number;
    x?: number;
    y?: number;
    group?: string;
    port?: number;
  }>
): string {
  let count = 0;
  let hash = 2166136261;
  for (const burg of burgs) {
    if (!burg.i || burg.removed) continue;
    count++;
    hash = hashNumber(hash, burg.i);
    hash = hashNumber(hash, burg.cell ?? 0);
    hash = hashNumber(hash, burg.x ?? 0);
    hash = hashNumber(hash, burg.y ?? 0);
    hash = hashString(hash, burg.group ?? "");
    hash = hashNumber(hash, burg.port ?? 0);
  }
  return `${count}:${hash >>> 0}`;
}

export function markersSignature(
  markers:
    | ReadonlyArray<{
        i?: number;
        type?: string;
        icon?: string;
        dx?: number;
        dy?: number;
        px?: number;
        cell?: number;
        x?: number;
        y?: number;
        size?: number;
        pin?: string;
        fill?: string;
        stroke?: string;
        pinned?: boolean;
        hidden?: boolean;
      }>
    | undefined
): string {
  if (!markers) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const marker of markers) {
    if (!marker.i || marker.hidden) continue;
    count++;
    hash = hashNumber(hash, marker.i);
    hash = hashString(hash, marker.type ?? "");
    hash = hashString(hash, marker.icon ?? "");
    hash = hashNumber(hash, marker.dx ?? 50);
    hash = hashNumber(hash, marker.dy ?? 50);
    hash = hashNumber(hash, marker.px ?? 12);
    hash = hashNumber(hash, marker.cell ?? 0);
    hash = hashNumber(hash, marker.x ?? 0);
    hash = hashNumber(hash, marker.y ?? 0);
    hash = hashNumber(hash, marker.size ?? 30);
    hash = hashString(hash, marker.pin ?? "bubble");
    hash = hashString(hash, marker.fill ?? "#ffffff");
    hash = hashString(hash, marker.stroke ?? "#000000");
    hash = hashNumber(hash, marker.pinned ? 1 : 0);
  }
  return `${count}:${hash >>> 0}`;
}

export function militarySignature(
  states:
    | ReadonlyArray<{
        i?: number;
        removed?: boolean;
        color?: string;
        military?: ReadonlyArray<{
          i?: number;
          name?: string;
          a?: number;
          cell?: number;
          x?: number;
          y?: number;
          n?: number;
          icon?: string;
          angle?: number;
          actionStatus?: string;
          isCapitalGuard?: boolean;
          u?: Record<string, number>;
        }>;
      }>
    | undefined
): string {
  if (!states) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const state of states) {
    if (!state.i || state.removed) continue;
    hash = hashNumber(hash, state.i);
    hash = hashString(hash, state.color ?? "");
    for (const regiment of state.military ?? []) {
      if (!regiment.i && regiment.i !== 0) continue;
      count++;
      hash = hashNumber(hash, regiment.i);
      hash = hashString(hash, regiment.name ?? "");
      hash = hashNumber(hash, regiment.a ?? 0);
      hash = hashNumber(hash, regiment.cell ?? 0);
      hash = hashNumber(hash, regiment.x ?? 0);
      hash = hashNumber(hash, regiment.y ?? 0);
      hash = hashNumber(hash, regiment.n ?? 0);
      hash = hashString(hash, regiment.icon ?? "");
      hash = hashNumber(hash, regiment.angle ?? 0);
      hash = hashString(hash, regiment.actionStatus ?? "");
      hash = hashNumber(hash, regiment.isCapitalGuard ? 1 : 0);
      for (const [unit, amount] of Object.entries(regiment.u ?? {}).sort()) {
        hash = hashString(hash, unit);
        hash = hashNumber(hash, amount);
      }
    }
  }
  return `${count}:${hash >>> 0}`;
}

export function frontierFortsSignature(
  forts:
    | ReadonlyArray<{
        i?: number;
        state?: number;
        cell?: number;
        x?: number;
        y?: number;
        siteType?: string;
        neighborState?: number;
        threatWeight?: number;
        icon?: string;
        pin?: string;
        hidden?: boolean;
      }>
    | undefined,
  states: ReadonlyArray<{ i?: number; color?: string }> | undefined
): string {
  if (!forts) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const fort of forts) {
    if ((!fort.i && fort.i !== 0) || fort.hidden) continue;
    count++;
    hash = hashNumber(hash, fort.i);
    hash = hashNumber(hash, fort.state ?? 0);
    hash = hashString(hash, states?.find(s => s.i === fort.state)?.color ?? "");
    hash = hashNumber(hash, fort.cell ?? 0);
    hash = hashNumber(hash, fort.x ?? 0);
    hash = hashNumber(hash, fort.y ?? 0);
    hash = hashString(hash, fort.siteType ?? "");
    hash = hashNumber(hash, fort.neighborState ?? 0);
    hash = hashNumber(hash, fort.threatWeight ?? 0);
    hash = hashString(hash, fort.icon ?? "");
    hash = hashString(hash, fort.pin ?? "");
  }
  return `${count}:${hash >>> 0}`;
}

export function labelsSignature(
  states:
    | ReadonlyArray<{
        i?: number;
        removed?: boolean;
        lock?: boolean;
        center?: number;
        name?: string;
        fullName?: string;
        pole?: [number, number];
      }>
    | undefined,
  burgs:
    | ReadonlyArray<{
        i?: number;
        removed?: boolean;
        cell?: number;
        x?: number;
        y?: number;
        name?: string;
        group?: string;
      }>
    | undefined
): string {
  let count = 0;
  let hash = 2166136261;
  for (const state of states ?? []) {
    if (!state.i || state.removed || state.lock) continue;
    count++;
    hash = hashString(hash, "state");
    hash = hashNumber(hash, state.i);
    hash = hashNumber(hash, state.center ?? 0);
    hash = hashString(hash, state.name ?? "");
    hash = hashString(hash, state.fullName ?? "");
    hash = hashNumber(hash, state.pole?.[0] ?? 0);
    hash = hashNumber(hash, state.pole?.[1] ?? 0);
  }
  for (const burg of burgs ?? []) {
    if (!burg.i || burg.removed) continue;
    count++;
    hash = hashString(hash, "burg");
    hash = hashNumber(hash, burg.i);
    hash = hashNumber(hash, burg.cell ?? 0);
    hash = hashNumber(hash, burg.x ?? 0);
    hash = hashNumber(hash, burg.y ?? 0);
    hash = hashString(hash, burg.name ?? "");
    hash = hashString(hash, burg.group ?? "");
  }
  return `${count}:${hash >>> 0}`;
}
