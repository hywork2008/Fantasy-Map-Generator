import { placeableObject } from "@/buildings/placeableObjects";
import { polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { shownWaterPoints } from "@/city-editor/generators/vector/waterPoints";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import { placedFullHeight } from "@/city-editor/renderers/vector/placedHeight";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

export interface VectorObjectHint {
  kind?: string;
  featureKind?: string;
  pieceRole?: string;
}

export interface VectorSelectedObjectInfo {
  id: string;
  category: string;
  label?: string;
  kind?: string;
  role?: string;
  parentId?: string;
  modelId?: string;
  position?: Point;
  areaMeters2?: number;
  storeys?: number;
  heightMeters?: number;
  editPolicy?: "fixed" | "editable";
}

function ringArea(ring: readonly Point[]): number {
  return ring.length >= 3 ? Math.abs(polygonArea(ring as Point[])) : 0;
}

function polygonsArea(polygons: readonly VectorPolygon[]): number {
  let total = 0;
  for (const poly of polygons) {
    total += ringArea(poly.outer);
    for (const hole of poly.holes) total -= ringArea(hole);
  }
  return Math.max(0, total);
}

function ringCentroid(ring: readonly Point[]): Point | undefined {
  return ring.length >= 3 ? polygonCentroid(ring as Point[]) : undefined;
}

/** Resolves read-only inspector details for a clicked 2D/3D vector map object without mutating the document. */
export function vectorObjectInfo(
  doc: Readonly<VectorCityDocument>,
  id: string,
  hint?: VectorObjectHint
): VectorSelectedObjectInfo | null {
  if (!id) return null;

  if (Object.hasOwn(doc.placements, id)) {
    const p = doc.placements[id];
    const footprints = p.building?.footprint ?? p.display?.footprint ?? [p.site];
    const areaMeters2 = polygonsArea(footprints);
    const label = p.building?.label ?? placeableObject(p.modelId)?.name;
    const kind = p.building?.kind ?? p.display?.kind ?? "manual";
    return {
      id: p.id,
      category: "placement",
      ...(label ? { label } : {}),
      kind,
      modelId: p.modelId,
      position: p.position,
      ...(areaMeters2 > 0 ? { areaMeters2 } : {}),
      ...(p.building?.storeys ? { storeys: p.building.storeys } : {}),
      heightMeters: placedFullHeight(p),
      editPolicy: p.editPolicy
    };
  }

  const env = doc.environment;

  if (env?.features) {
    if (Object.hasOwn(env.features, id)) {
      const f = env.features[id];
      const areaMeters2 = polygonsArea([f.boundary]);
      const position = ringCentroid(f.boundary.outer);
      return {
        id: f.id,
        category: "feature",
        kind: f.kind,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(position ? { position } : {}),
        ...(areaMeters2 > 0 ? { areaMeters2 } : {}),
        ...(f.settings.heightMeters > 0 ? { heightMeters: f.settings.heightMeters } : {}),
        editPolicy: f.editPolicy
      };
    }
    for (const f of Object.values(env.features)) {
      const piece = f.pieces.find(p => p.id === id);
      if (!piece) continue;
      const areaMeters2 = polygonsArea([piece.polygon]);
      const position = ringCentroid(piece.polygon.outer);
      return {
        id: piece.id,
        category: "feature",
        kind: f.kind,
        role: piece.role,
        parentId: f.id,
        ...(position ? { position } : {}),
        ...(areaMeters2 > 0 ? { areaMeters2 } : {}),
        ...(piece.heightMeters > 0 ? { heightMeters: piece.heightMeters } : {}),
        editPolicy: f.editPolicy
      };
    }
  }

  if (env?.monasteries) {
    for (const m of Object.values(env.monasteries)) {
      if (id !== m.id && !id.startsWith(`${m.id}:`)) continue;
      const areaMeters2 = ringArea(m.precinct);
      const position = ringCentroid(m.precinct);
      return {
        id,
        category: "monastery",
        label: m.name,
        kind: m.kind,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== m.id ? { parentId: m.id } : {}),
        ...(position ? { position } : {}),
        ...(areaMeters2 > 0 ? { areaMeters2 } : {})
      };
    }
  }

  for (const park of doc.urban?.parks ?? []) {
    const baseId = `urban:park:${park.id}`;
    if (id !== baseId && !id.startsWith(`${baseId}:`)) continue;
    const areaMeters2 = park.lawns.reduce((sum, ring) => sum + ringArea(ring), 0);
    const position = park.lawns.length ? ringCentroid(park.lawns[0]) : undefined;
    return {
      id,
      category: "park",
      kind: "park",
      ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
      ...(id !== baseId ? { parentId: baseId } : {}),
      ...(position ? { position } : {}),
      ...(areaMeters2 > 0 ? { areaMeters2 } : {})
    };
  }

  for (const w of shownWaterPoints(doc)) {
    const baseId = `urban:water:${w.id}`;
    if (id !== baseId && !id.startsWith(`${baseId}:`)) continue;
    return {
      id,
      category: "well",
      kind: w.kind,
      ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
      ...(id !== baseId ? { parentId: baseId } : {}),
      position: w.center
    };
  }

  const ship = env?.harbor?.ships.find(s => s.id === id);
  if (ship) {
    return {
      id: ship.id,
      category: "ship",
      label: SHIP_SPECS[ship.type].label,
      kind: ship.type,
      position: ship.point
    };
  }

  if (env?.guilds) {
    for (const hall of env.guilds.halls) {
      if (id !== hall.id && !id.startsWith(`${hall.id}:`)) continue;
      const areaMeters2 = ringArea(hall.footprint);
      const position = ringCentroid(hall.footprint);
      return {
        id,
        category: "guild",
        label: hall.name,
        kind: hall.domain,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== hall.id ? { parentId: hall.id } : {}),
        ...(position ? { position } : {}),
        ...(areaMeters2 > 0 ? { areaMeters2 } : {})
      };
    }
    for (const yard of env.guilds.yards) {
      if (id !== yard.id && !id.startsWith(`${yard.id}:`)) continue;
      const areaMeters2 = ringArea(yard.polygon);
      const position = ringCentroid(yard.polygon);
      return {
        id,
        category: "guild",
        label: yard.name,
        kind: yard.kind,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== yard.id ? { parentId: yard.id } : {}),
        ...(position ? { position } : {}),
        ...(areaMeters2 > 0 ? { areaMeters2 } : {})
      };
    }
  }

  for (const inn of env?.inns ?? []) {
    if (id !== inn.id && !id.startsWith(`${inn.id}:`)) continue;
    const areaMeters2 = ringArea(inn.footprint);
    const position = ringCentroid(inn.footprint);
    return {
      id,
      category: "inn",
      label: inn.name,
      kind: inn.kind,
      ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
      ...(id !== inn.id ? { parentId: inn.id } : {}),
      ...(position ? { position } : {}),
      ...(areaMeters2 > 0 ? { areaMeters2 } : {})
    };
  }

  if (env?.commerce) {
    for (const warehouse of env.commerce.warehouses ?? []) {
      if (id !== warehouse.id && !id.startsWith(`${warehouse.id}:`)) continue;
      const position = ringCentroid(warehouse.footprint);
      return {
        id,
        category: "commerce",
        label: warehouse.name,
        kind: warehouse.layout,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== warehouse.id ? { parentId: warehouse.id } : {}),
        ...(position ? { position } : {}),
        ...(warehouse.areaM2 > 0 ? { areaMeters2: warehouse.areaM2 } : {}),
        ...(warehouse.storeys > 0 ? { storeys: warehouse.storeys } : {})
      };
    }
    for (const yard of env.commerce.yards) {
      if (id !== yard.id && !id.startsWith(`${yard.id}:`)) continue;
      const position = ringCentroid(yard.polygon);
      return {
        id,
        category: "commerce",
        label: yard.name,
        kind: yard.form,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== yard.id ? { parentId: yard.id } : {}),
        ...(position ? { position } : {}),
        ...(yard.areaM2 > 0 ? { areaMeters2: yard.areaM2 } : {})
      };
    }
  }

  for (const mill of env?.watermills ?? []) {
    if (id !== mill.id && !id.startsWith(`${mill.id}:`)) continue;
    const areaMeters2 = ringArea(mill.millhousePolygon);
    const position = ringCentroid(mill.millhousePolygon);
    return {
      id,
      category: "watermill",
      label: mill.name,
      kind: mill.kind,
      ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
      ...(id !== mill.id ? { parentId: mill.id } : {}),
      ...(position ? { position } : {}),
      ...(areaMeters2 > 0 ? { areaMeters2 } : {})
    };
  }

  if (env?.landmarks) {
    for (const windmill of env.landmarks.windmills) {
      if (id !== windmill.id && !id.startsWith(`${windmill.id}:`)) continue;
      return {
        id,
        category: "landmark",
        label: windmill.name,
        kind: `windmill-${windmill.kind}`,
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== windmill.id ? { parentId: windmill.id } : {}),
        position: windmill.center
      };
    }
    for (const gallows of env.landmarks.gallows) {
      if (id !== gallows.id && !id.startsWith(`${gallows.id}:`)) continue;
      return {
        id,
        category: "landmark",
        label: gallows.name,
        kind: "gallows",
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== gallows.id ? { parentId: gallows.id } : {}),
        position: gallows.center
      };
    }
    for (const hospital of env.landmarks.leperHospitals ?? []) {
      if (id !== hospital.id && !id.startsWith(`${hospital.id}:`)) continue;
      return {
        id,
        category: "landmark",
        label: hospital.name,
        kind: "leper-hospital",
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== hospital.id ? { parentId: hospital.id } : {}),
        position: hospital.center
      };
    }
  }

  if (env?.ferries) {
    for (const ferry of Object.values(env.ferries)) {
      if (id !== ferry.id && !id.startsWith(`${ferry.id}:`)) continue;
      return {
        id,
        category: "ferry",
        kind: "ferry",
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== ferry.id ? { parentId: ferry.id } : {})
      };
    }
  }

  if (env?.defenses) {
    for (const defense of Object.values(env.defenses)) {
      if (id !== defense.id && !id.startsWith(`${defense.id}:`)) continue;
      return {
        id,
        category: "defense",
        kind: "bastion",
        ...(hint?.pieceRole ? { role: hint.pieceRole } : {}),
        ...(id !== defense.id ? { parentId: defense.id } : {})
      };
    }
  }

  if (Object.hasOwn(doc.connections.bridges, id)) {
    const bridge = doc.connections.bridges[id];
    return {
      id: bridge.id,
      category: "bridge",
      kind: bridge.structure,
      parentId: bridge.roadPathId,
      editPolicy: bridge.editPolicy
    };
  }

  if (Object.hasOwn(doc.regions, id)) {
    const region = doc.regions[id];
    const areaMeters2 = polygonsArea([region]);
    const position = ringCentroid(region.outer);
    return {
      id: region.id,
      category: "region",
      kind: region.kind,
      ...(position ? { position } : {}),
      ...(areaMeters2 > 0 ? { areaMeters2 } : {})
    };
  }

  if (hint?.kind || hint?.featureKind || hint?.pieceRole) {
    return {
      id,
      category: hint.kind ?? "feature",
      ...(hint.featureKind ? { kind: hint.featureKind } : {}),
      ...(hint.pieceRole ? { role: hint.pieceRole } : {})
    };
  }

  return null;
}
