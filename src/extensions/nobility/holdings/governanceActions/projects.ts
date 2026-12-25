/** Timed projects that are finished. */

import {
  getCultivableArea,
  getFieldDrainage,
  getFloodProtection,
  getIrrigationConveyanceEfficiency,
  getIrrigationDevelopment,
  getSoilFertility,
  isEconomyContextReady,
  setCultivableArea,
  setSoilFertility
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import { harvestForestStock } from "@/generators/forestStock";
import type { HoldingProject, NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import {
  changeBurgSecurity,
  findMarketForCell,
  findPrimaryMarketForHolding,
  getHolderCharacter
} from "./holdingSurroundings";
import { recordBurgSanitationFloor, recordCellFloor } from "./infrastructureFloors";
import { clamp } from "./numbers";
import { applySentimentDelta, getSentimentDeltas } from "./sentiment";

function raiseLevee(gov: NobleHoldingGovernanceState, cellId: number): NobleHoldingGovernanceState {
  const currentFloor = gov.cellInfrastructureFloors?.[String(cellId)]?.floodProtection ?? 0;
  const liveVal = isEconomyContextReady() ? (getFloodProtection()[cellId] ?? 0) : 0;
  const target = clamp(Math.max(currentFloor, liveVal) + 0.2, 0, 0.85);
  return recordCellFloor(gov, cellId, { floodProtection: target });
}

function extendIrrigation(gov: NobleHoldingGovernanceState, cellId: number): NobleHoldingGovernanceState {
  const prev = gov.cellInfrastructureFloors?.[String(cellId)];
  const liveDev = isEconomyContextReady() ? (getIrrigationDevelopment()[cellId] ?? 0) : 0;
  const liveEff = isEconomyContextReady() ? (getIrrigationConveyanceEfficiency()[cellId] ?? 0) : 0;
  return recordCellFloor(gov, cellId, {
    irrigationDevelopment: clamp(Math.max(prev?.irrigationDevelopment ?? 0, liveDev) + 0.15, 0, 1),
    irrigationConveyanceEfficiency: clamp(Math.max(prev?.irrigationConveyanceEfficiency ?? 0, liveEff) + 0.08, 0, 1)
  });
}

function extendDrainage(gov: NobleHoldingGovernanceState, cellId: number): NobleHoldingGovernanceState {
  const prev = gov.cellInfrastructureFloors?.[String(cellId)];
  const liveDrain = isEconomyContextReady() ? (getFieldDrainage()[cellId] ?? 0) : 0;
  return recordCellFloor(gov, cellId, {
    fieldDrainage: clamp(Math.max(prev?.fieldDrainage ?? 0, liveDrain) + 0.18, 0, 1)
  });
}

/** Cleared land adds to the cell's cultivable area. */
function extendFields(cellId: number): void {
  if (isEconomyContextReady()) {
    const cultivable = getCultivableArea();
    if (cultivable.length > cellId) {
      const copy = cultivable.slice();
      copy[cellId] = rn((copy[cellId] || 0) * 1.08, 2);
      setCultivableArea(copy);
    }
  }
}

function completeProject(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState,
  project: HoldingProject
): NobleHoldingGovernanceState {
  let next = gov;
  const { pack } = getWorldContext();
  const cellId = project.targetCellId;
  const burg = project.targetBurgId ? (pack.burgs?.[project.targetBurgId] as Burg | undefined) : undefined;
  const market = (cellId !== undefined ? findMarketForCell(cellId) : undefined) ?? findPrimaryMarketForHolding(holding);
  const holder = getHolderCharacter(holding);
  const sentiment = getSentimentDeltas(project.actionId, holding, project.laborMode, {}, cellId);

  switch (project.actionId) {
    case "build_levee": {
      if (cellId !== undefined) next = raiseLevee(next, cellId);
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "build_irrigation": {
      if (cellId !== undefined) next = extendIrrigation(next, cellId);
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "dig_drainage": {
      if (cellId !== undefined) next = extendDrainage(next, cellId);
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "urban_sanitation_roads": {
      if (burg?.i && !burg.removed) {
        const currentSan = typeof burg.sanitation === "number" ? burg.sanitation : 35;
        const targetFloor = clamp(currentSan + 10, 0, 100);
        next = recordBurgSanitationFloor(next, burg.i, targetFloor);
        burg.sanitation = Math.max(currentSan, targetFloor);
      }
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "chartered_assart": {
      if (cellId !== undefined) {
        harvestForestStock(pack.cells, cellId, 0.08);
        extendFields(cellId);
        if (pack.cells.pop && cellId < pack.cells.pop.length) {
          pack.cells.pop[cellId] = rn((pack.cells.pop[cellId] ?? 0) * 1.05, 3);
        }
      }
      if (market) {
        market.agTechStock = rn(clamp((market.agTechStock ?? 0) + 0.05, 0, 1), 4);
      }
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    case "forced_reclamation": {
      if (cellId !== undefined) {
        harvestForestStock(pack.cells, cellId, 0.1);
        extendFields(cellId);
      }
      break;
    }
    case "agtech_patronage": {
      if (market) {
        market.agTechStock = rn(clamp((market.agTechStock ?? 0) + 0.1, 0, 1), 4);
      }
      if (cellId !== undefined && isEconomyContextReady()) {
        const fertility = getSoilFertility();
        if (fertility.length > cellId) {
          const copy = fertility.slice();
          copy[cellId] = rn(clamp((copy[cellId] || 1) + 0.04, 0, 1.5), 4);
          setSoilFertility(copy);
        }
      }
      if (holder) holder.prestige = (holder.prestige ?? 0) + 2;
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    case "grant_market_charter": {
      if (burg?.i && !burg.removed) {
        burg.population = rn((burg.population || 0) * 1.04, 3);
      }
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    case "patrol_and_fortify": {
      changeBurgSecurity(holding, 10, 100);
      if (holder) holder.prestige = (holder.prestige ?? 0) + 2;
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    default:
      break;
  }

  return next;
}

/** Completes any active projects whose remainingMonths reached 0 and applies their world effects. */
export function settleCompletedHoldingProjects(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState
): NobleHoldingGovernanceState {
  if (!gov.activeProjects.length) return gov;
  const remaining: HoldingProject[] = [];
  let next = gov;

  for (const project of gov.activeProjects) {
    if (project.remainingMonths > 0) {
      remaining.push(project);
      continue;
    }
    next = completeProject(holding, next, project);
  }

  return {
    ...next,
    activeProjects: remaining
  };
}
