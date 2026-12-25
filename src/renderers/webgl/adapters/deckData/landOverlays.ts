import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { getCoastalHabitatDefinition, getNearshoreHabitatDefinition } from "@/data/coastalHabitatCatalog";
import type { LandGeometryProjection } from "@/renderers/webgl/flatLandTopology";
import { type RelationKey, relations } from "@/utils/diplomacyRelations";
import { buildCellPolygons, buildLandPolygons, type DeckCellPolygon } from "./cellPolygons";
import { colorToRgba } from "./color";

export function buildBiomesPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  opacity = 0.5
): DeckCellPolygon[] {
  const { pack, biomesData } = worldContext;
  return buildLandPolygons(
    worldContext,
    focusScope,
    "biome",
    cellId => colorToRgba(biomesData.color[pack.cells.biomeCode[cellId]], "#999999", opacity),
    landCells
  );
}

/**
 * Coastal (land) and nearshore (water) habitat fills. Independent of climate biomes.
 */
export function buildCoastalHabitatPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  opacity = 0.65
): DeckCellPolygon[] {
  const { pack } = worldContext;
  const { cells } = pack;
  if (!cells?.i) return [];
  const coastal = cells.coastalHabitat;
  const nearshore = cells.nearshoreHabitat;
  if (!coastal && !nearshore) return [];

  return buildCellPolygons(
    worldContext,
    focusScope,
    "coastalHabitat",
    cellId => {
      const isLand = cells.h[cellId] >= 20;
      const code = isLand ? (coastal?.[cellId] ?? 0) : (nearshore?.[cellId] ?? 0);
      if (!code) return [0, 0, 0, 0];
      const def = isLand ? getCoastalHabitatDefinition(code) : getNearshoreHabitatDefinition(code);
      if (def.key === "none") return [0, 0, 0, 0];
      return colorToRgba(def.color, "#999999", opacity);
    },
    cellId => {
      const isLand = cells.h[cellId] >= 20;
      const code = isLand ? (coastal?.[cellId] ?? 0) : (nearshore?.[cellId] ?? 0);
      return code > 0;
    }
  ).filter(polygon => (polygon.fillColor[3] ?? 0) > 0);
}

export function buildCulturePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  opacity = 0.6
): DeckCellPolygon[] {
  const { pack } = worldContext;
  return buildLandPolygons(
    worldContext,
    focusScope,
    "culture",
    cellId => colorToRgba(pack.cultures[pack.cells.culture[cellId]]?.color, "#999999", opacity),
    landCells
  );
}

export function buildReligionPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  opacity = 0.7
): DeckCellPolygon[] {
  const { pack } = worldContext;
  return buildLandPolygons(
    worldContext,
    focusScope,
    "religion",
    cellId => colorToRgba(pack.religions[pack.cells.religion[cellId]]?.color, "#999999", opacity),
    landCells
  );
}

export function buildStatePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  opacity = 0.3,
  diplomacySelectedStateId: number | null = null
): DeckCellPolygon[] {
  const { pack } = worldContext;
  return buildLandPolygons(
    worldContext,
    focusScope,
    "state",
    cellId => {
      const state = pack.states[pack.cells.state[cellId]];
      const relationValue =
        diplomacySelectedStateId === null ? undefined : state?.diplomacy?.[diplomacySelectedStateId];
      const relation = typeof relationValue === "string" ? (relationValue as RelationKey) : undefined;
      // Keep the SVG editor's fallback colour for the selected state and malformed relation data.
      const relationColor = relation ? relations[relation]?.color : undefined;
      const fill = diplomacySelectedStateId === null ? state?.color : relationColor || "#4682b4";
      return colorToRgba(fill, "#999999", opacity);
    },
    landCells
  );
}

export function buildProvincePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  opacity = 0.7
): DeckCellPolygon[] {
  const { pack } = worldContext;
  return buildLandPolygons(
    worldContext,
    focusScope,
    "province",
    cellId => colorToRgba(pack.provinces[pack.cells.province[cellId]]?.color, "#999999", opacity),
    landCells
  );
}

export function buildZonePolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  landCells?: LandGeometryProjection,
  opacity = 0.7
): DeckCellPolygon[] {
  const { pack } = worldContext;
  const zoneByCell = new Map<number, string>();
  for (const zone of pack.zones ?? []) {
    if (!zone || zone.hidden) continue;
    for (const cellId of zone.cells ?? []) zoneByCell.set(cellId, zone.color);
  }

  return buildLandPolygons(
    worldContext,
    focusScope,
    "zone",
    cellId => {
      const color = zoneByCell.get(cellId);
      return color ? colorToRgba(color, "#999999", opacity) : [0, 0, 0, 0];
    },
    landCells
  ).filter(polygon => (polygon.fillColor[3] ?? 255) > 0);
}
