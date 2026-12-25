import { quadtree } from "d3-quadtree";
import { isLichCultureId, MAX_LICHES_PER_MAP } from "@/extensions/characters/lichPolicy";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg } from "@/types/models";
import { WARN } from "@/utils/debug";
import { normalizeFrontierStartMode } from "@/utils/frontierStartMode";
import { normalizeInitialPolityRealmSize } from "@/utils/initialPolityScope";
import { capScopedCount, scopedStatesNumber } from "@/utils/mapScope";
import { selectFrontierStartCapitals } from "../frontierStartPlacement";
import {
  ensureMandatoryCapitals,
  getInitialPolityCapitalCount,
  selectInitialPolityCapitalNodes
} from "../initialPolities";
import { Names } from "../names-generator";
import type { InitialBurgs } from "./initialBurgs";
import { getSettlementScore } from "./settlementScore";

/** Places the capitals: at the nodes of the settlement plan, else at the best cells spaced apart. */
export function generateCapitals(found: InitialBurgs): void {
  if (found.plannedNodes.length) placePlannedCapitals(found);
  else placeScoredCapitals(found);
  nameCapitals(found);
}

function placePlannedCapitals(found: InitialBurgs): void {
  const { pack } = found;
  const { cells } = pack;
  const { grid } = found.world;
  const capitalsNumber = getInitialPolityCapitalCount(
    pack.settlementFoundation!,
    scopedStatesNumber(grid, generationRequestStore.getState().statesNumber)
  );
  // ensureMandatoryCapitals (docs/plan/underground-realm-and-supernatural-areas.md §3.4/
  // §7.3) guarantees the Dwarf hold's "mountain" region node is a capital even when it
  // loses farthest-point/frontier-start scoring — without it, a non-standard pattern could
  // reproduce the one-cell-enclave failure the design doc warns Giant's approach risks.
  const plannedCapitals = ensureMandatoryCapitals(
    pack.settlementFoundation!,
    found.world.options.initialSettlementPattern === "frontier"
      ? selectFrontierStartCapitals({
          plan: pack.settlementFoundation!,
          pack,
          count: capitalsNumber,
          startMode: normalizeFrontierStartMode(found.world.options.frontierStartMode),
          realmSize: normalizeInitialPolityRealmSize(found.world.options.initialPolityRealmSize),
          spacing: found.world.options.frontierPolitySpacing
        })
      : selectInitialPolityCapitalNodes(pack.settlementFoundation!, cells.p, capitalsNumber)
  );
  for (const node of plannedCapitals) {
    const cell = node.cell;
    const [x, y] = cells.p[cell];
    found.burgs.push({ cell, x, y });
  }
}

function placeScoredCapitals(found: InitialBurgs): void {
  const { pack, populatedCells } = found;
  const { cells } = pack;

  const randomize = (score: number) => score * (0.5 + Math.random() * 0.5);
  const score = Float32Array.from(cells.s, (value, id) => randomize(getSettlementScore(found.world, id, value)));
  const sorted = populatedCells.filter(id => score[id] > 0).sort((a, b) => score[b] - score[a]);

  const capitalsNumber = getCapitalsNumber(found);
  let spacing = (found.world.graphWidth + found.world.graphHeight) / 2 / capitalsNumber; // min distance between capitals

  const cultureIsLich = (cultureId: number): boolean => isLichCultureId(pack.races, pack.cultures, cultureId);

  let attempts = 0;
  for (let i = 0; found.burgs.length <= capitalsNumber; i++) {
    if (i >= sorted.length - 1) {
      attempts++;
      if (attempts > 15 || spacing < 1) {
        WARN && console.warn("Cannot place more capitals even with reduced spacing. Stopping placement.");
        break;
      }
      WARN && console.warn("Cannot place capitals with current spacing. Trying again with reduced spacing");
      found.quadtree = quadtree();
      i = -1;
      found.burgs = [0 as unknown as Burg];
      spacing /= 1.2;
      continue;
    }

    const cell = sorted[i];
    const cultureId = cells.culture[cell];
    const isLich = cultureIsLich(cultureId);
    const currentLichCount = isLich
      ? found.burgs.filter(b => b?.cell !== undefined && cultureIsLich(cells.culture[b.cell])).length
      : 0;
    const hasCultureCapital = isLich
      ? found.burgs.some(b => b?.cell !== undefined && cells.culture[b.cell] === cultureId)
      : false;

    if (!isLich || (!hasCultureCapital && currentLichCount < MAX_LICHES_PER_MAP)) {
      const [x, y] = cells.p[cell];

      if (found.quadtree.find(x, y, spacing) === undefined) {
        found.burgs.push({ cell, x, y });
        found.quadtree.add([x, y]);
      }
    }
  }
}

function nameCapitals(found: InitialBurgs): void {
  const { cells } = found.pack;
  found.burgs.forEach((burg, burgId) => {
    if (!burgId) return;
    burg.i = burgId;
    burg.state = burgId;
    burg.culture = cells.culture[burg.cell];
    burg.name = Names.getCultureShort(found.world, found.viewContext, found.appServices, burg.culture);
    burg.feature = cells.f[burg.cell];
    burg.capital = 1;
    cells.burg[burg.cell] = burgId;
    markUndergroundSettlementSite(found, burg);
  });
}

// A capital cell that is a Dwarf hold's entrance (docs/plan/
// underground-realm-and-supernatural-areas.md §2.1, §7.5) is placed on the map at its surface
// entrance, not "underground" spatially, but the settlement itself lives below. Covers both
// the planned-Foundation path (mountain region capital) and the `standard` legacy path (won
// via the `cells.s` strategic-score boost in seedDwarfHoldOikoumene instead).
function markUndergroundSettlementSite({ dwarfHoldEntranceCells }: InitialBurgs, burg: Burg): void {
  if (!dwarfHoldEntranceCells.has(burg.cell)) return;
  burg.settlementSite = "underground";
  burg.entranceCell = burg.cell;
}

function getCapitalsNumber(found: InitialBurgs) {
  const { populatedCells } = found;
  const { grid } = found.world;
  let number = generationRequestStore.getState().statesNumber;
  if (grid.scope) return capScopedCount(grid.scope, "states", number, populatedCells.length);

  if (populatedCells.length < number * 10) {
    number = Math.floor(populatedCells.length / 10);
    WARN && console.warn(`Not enough populated cells. Generating only ${number} capitals/states`);
  }

  return number;
}
