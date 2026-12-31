import { isMiningWorks } from "@/city-editor/generators/vector/generation/miningWorks";
import { assemblePerimeterDistricts } from "@/city-editor/generators/vector/generation/perimeter";
import { perimeterCellJobs } from "@/city-editor/generators/vector/generation/perimeterPlan/cells";
import { carriedDetachedLines } from "@/city-editor/generators/vector/generation/perimeterPlan/detachedLines";
import { perimeterJobs } from "@/city-editor/generators/vector/generation/perimeterPlan/districtJobs";
import { joinPerimeterPlan } from "@/city-editor/generators/vector/generation/perimeterPlan/joinPlan";
import type {
  PerimeterCellResult,
  PerimeterStreetPlan,
  VectorPerimeterPlan
} from "@/city-editor/generators/vector/generation/perimeterPlan/types";
import { isWetTannery } from "@/city-editor/generators/vector/generation/tanneryRowSteps/wetTannery";
import {
  type TownOutskirts,
  townOutskirts,
  withBackStreets
} from "@/city-editor/generators/vector/generation/townOutskirts";
import {
  planVillagePerimeter,
  VILLAGE_CORE_SHARE,
  VILLAGE_FACILITY_ROOM,
  type VillagePerimeter
} from "@/city-editor/generators/vector/generation/villagePlan";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { ReservedWorks } from "./reservedWorks";
import type { UrbanSteps } from "./run";
import { townLaneBlocks, type UrbanTown } from "./town";

/** The CE street blocks of a town, or of a roadside village. */
export interface TownStreetPlan {
  perimeter: VectorPerimeterPlan;
  village?: VillagePerimeter;
  /** The edge of an open town in uneven blocks. */
  outskirts?: TownOutskirts;
}

function planVillage(
  town: UrbanTown,
  { tanneryRow, ropewalks, edgeWorks }: ReservedWorks
): { perimeter: VectorPerimeterPlan; village: VillagePerimeter } {
  const { doc, settings, protectedRegions } = town,
    { required, requests } = town.programme,
    fabric = isVillageFabric(settings.plotFabric) ? settings.plotFabric : "burgage-village";
  const village = planVillagePerimeter(doc, required, {
    lotOccupancy: settings.lotOccupancy ?? 1,
    protectedRegions,
    fabric,
    hamlet: doc.context.settlementGroup === "hamlet",
    // Workshops take tofts of their own: one each, two for a large hall or inn (plan §5.5). No row gives them more
    // than half its tofts, so half as many again are laid for the rows to hold them.
    facilityPlots:
      requests
        .filter(
          r =>
            !isWetTannery(r) &&
            !tanneryRow.unplaced.some(u => u.id === r.id) &&
            !ropewalks.placed.includes(`urban:${r.id}`) &&
            !edgeWorks.placed.includes(`urban:${r.id}`) &&
            !isMiningWorks(r)
        )
        .reduce((n, r) => n + (/:(guild|inn|hall)/.test(r.id) ? 2 : 1), 0) * VILLAGE_FACILITY_ROOM
  });
  town.ownedPaths.push(...village.lanePaths);
  town.ground.villageCoreMeters = VILLAGE_CORE_SHARE * village.reach;
  // The town's land is the village's own: its workshops stand on its tofts, beyond the centre's small site.
  // Kept as separate pieces: their union may touch itself where two blocks meet at a corner.
  town.domain.push(...structuredClone(village.land));
  return {
    perimeter: { ...joinPerimeterPlan(doc, village.districts, settings), plotFabric: fabric, village: true },
    village
  };
}

function* planTown(town: UrbanTown, baseBlocks: VectorBlock[]): UrbanSteps<VectorPerimeterPlan> {
  const { doc, settings, ownLines } = town;
  for (let blocks = baseBlocks; ; blocks = townLaneBlocks(town)) {
    const { context, jobs } = perimeterJobs(doc, blocks, settings, ownLines);
    const streets = (yield { kind: "streets", context, jobs }) as PerimeterStreetPlan[];
    const cells = (yield {
      kind: "cells",
      context,
      jobs: perimeterCellJobs(context, streets)
    }) as PerimeterCellResult[];
    const laid = assemblePerimeterDistricts(streets, cells),
      carried = carriedDetachedLines(
        doc,
        laid.map(d => d.district),
        town.detachedLines
      );
    town.detachedLines = carried.lines;
    if (!carried.lost.length) return joinPerimeterPlan(doc, laid, settings, ownLines);
    // The blocks were laid out otherwise and no longer draw a street the user made a road of: it stays as a road of
    // the town, and the blocks are laid out again round it. Each round leaves fewer of the plan's own lines.
    for (const id of carried.lost) ownLines.delete(id);
  }
}

/** Lays out the town's street blocks, handing out the district plans; undefined for a town of straight lanes. */
export function* planTownStreets(
  town: UrbanTown,
  works: ReservedWorks,
  baseBlocks: VectorBlock[]
): UrbanSteps<TownStreetPlan | undefined> {
  if (!town.organicMode) return undefined;
  const { doc, ground, ownLines } = town,
    { perimeter, village } = town.villageFabric
      ? planVillage(town, works)
      : { perimeter: yield* planTown(town, baseBlocks), village: undefined };
  if (!doc.context.townPlan || ground.walls.length) return { perimeter, village };
  // The edge of a town in uneven blocks turns its back on the fields: no door opens onto a street along them, which is
  // kept only where it joins others.
  const outskirts = townOutskirts(doc, perimeter.districts, ownLines);
  return {
    perimeter: { ...perimeter, districts: withBackStreets(perimeter.districts, outskirts) },
    village,
    outskirts
  };
}
