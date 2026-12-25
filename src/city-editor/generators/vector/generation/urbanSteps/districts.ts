import { polygonCentroid } from "@/city-editor/generators/geom";
import { wantsShanty } from "@/city-editor/generators/vector/generation/shanty";
import { waterDistance } from "@/city-editor/generators/vector/generation/urbanPacking";
import { assignVectorWards, type VectorWard } from "@/city-editor/generators/vector/generation/wards";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { VectorUrban, VectorUse } from "@/city-editor/types/vector/urban";
import type { TownStreetPlan } from "./streetPlan";
import type { UrbanTown } from "./town";

/** The town's districts, and the economic wards of its street blocks. */
export interface TownDistricts {
  districts: VectorUrban["districts"];
  wards: Map<string, VectorWard>;
  /** The district of the street plan each street block lies in. */
  districtOfCell: Map<string, string>;
}

function blockUse({ doc, settings, source, domain, ground }: UrbanTown, b: VectorBlock): VectorUse {
  const center = polygonCentroid(b.outer),
    { site } = source;
  return settings.mode === "medieval"
    ? "residential"
    : waterDistance(doc, [b]) <= 50
      ? "river"
      : !ground.core(center)
        ? "hazard"
        : Math.hypot(center[0] - site.center[0], center[1] - site.center[1]) <
            Math.sqrt(domain.reduce((n, p) => n + regionArea(p), 0)) * 0.2
          ? "commerce"
          : "craft";
}

export function townDistricts(
  town: UrbanTown,
  blocks: readonly VectorBlock[],
  plan: TownStreetPlan | undefined
): TownDistricts {
  const { doc, ground, villageFabric } = town,
    outskirts = plan?.outskirts;
  const planned = blocks.map(b => {
    const center = polygonCentroid(b.outer);
    return {
      id: b.id,
      core: ground.core(center),
      use: blockUse(town, b),
      inside: ground.inside(center),
      polygon: { outer: b.outer, holes: b.holes }
    };
  });
  const districtOfCell = new Map(plan?.perimeter.districts.flatMap(d => d.cells.map(c => [c.id, d.id] as const)));
  // The economic wards of the town's districts, by the mesh editor's ward mix (P6g).
  // An open town's ward mix takes its whole land, as the mesh editor's takes every urban cell, so its slums lie at its
  // edge and its park may stand there (P9e-4); the shanty then lies beyond its land, as beyond the mesh editor's
  // town radius. A roadside village keeps its core.
  const openWards = !ground.walls.length && !villageFabric,
    wards = assignVectorWards(doc, openWards ? planned.map(p => ({ ...p, core: p.inside })) : planned, {
      // A fort, which has no shanty, is the compound engine's (burg-group plan G2).
      shanty: wantsShanty(doc),
      cityRadiusMeters: openWards ? ground.radius : ground.radius * 0.65,
      ...(outskirts ? { atEdge: (id: string) => outskirts.open(districtOfCell.get(id) ?? "") } : {})
    });
  const districts = planned.map(({ core: _core, ...d }) => {
    const ward = wards.get(d.id);
    return ward ? { ...d, ...ward } : d;
  });
  return { districts, wards, districtOfCell };
}
