import type { WorldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import {
  chooseLowerGiantWaterworksSite,
  hasGiantGravityWaterRouteToCell,
  highestWaterSourceElevation,
  isGiantWaterworksState
} from "../giantWaterworksSiting";

export function resiteGiantWaterworksSettlements(world: WorldContext): void {
  const { pack } = world;
  const { burgs, cells, cultures, races, states } = pack;
  const highestSourceElevation = highestWaterSourceElevation(cells);
  if (highestSourceElevation === null || !states?.length) return;

  const culturesSet = mapSetting("culturesSet", world);
  for (const burg of burgs) {
    if (!burg.i || burg.removed || !burg.state) continue;
    if (
      !isGiantWaterworksState({
        stateId: burg.state,
        states,
        cultures,
        races,
        culturesSet
      })
    )
      continue;
    const stateId = burg.state;
    const hasGravityRoute = hasGiantGravityWaterRouteToCell({
      cells,
      stateId,
      targetCell: burg.cell
    });
    if (cells.h[burg.cell] < highestSourceElevation && hasGravityRoute) continue;

    const targetCell = chooseLowerGiantWaterworksSite({
      cells,
      stateId,
      fromCell: burg.cell,
      highestSourceElevation,
      isSiteEligible: cell => !cells.burg[cell] && hasGiantGravityWaterRouteToCell({ cells, stateId, targetCell: cell })
    });
    if (targetCell === undefined) continue;

    cells.burg[burg.cell] = 0;
    burg.cell = targetCell;
    [burg.x, burg.y] = cells.p[targetCell];
    // The old river site belongs to the abandoned cell.
    delete burg.riverPlacement;
    delete burg.riverSiteStatus;
    burg.feature = cells.f[targetCell];
    cells.burg[targetCell] = burg.i;

    if (burg.capital) {
      const state = states[burg.state] ?? states.find(candidate => candidate?.i === burg.state);
      if (state) state.center = targetCell;
    }
  }
}
