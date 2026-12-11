import type { AllocateGaelicInput, FeudalRegime, GaelicCellInput, NobleHolding } from "./types";

export interface ReconcileResult {
  holdings: NobleHolding[];
  retiredIds: number[];
}

const BARON_CONTINENTAL_REGIMES = new Set<FeudalRegime>([
  "frenchTerritorial",
  "germanImmediate",
  "italianFeudal",
  "iberianConcejo"
]);

const LANDLESS_OFFICE_TENURE = "feeQuotaOnly";

function feeDensityFor(regime: FeudalRegime): number {
  return regime === "nordicOfficer" ? 0.25 : regime === "germanImmediate" ? 0.7 : regime === "iberianConcejo" ? 0.5 : 1;
}

function targetPeopleFor(regime: FeudalRegime, period: AllocateGaelicInput["period"]): number {
  const communal = regime === "italianCommunal" || regime === "urbanCommunal";
  const officer = regime === "nordicOfficer" || regime === "hungarianCounty";
  if (regime === "germanImmediate") {
    return period === "earlyMedieval" ? 500_000 : period === "lateMedieval" ? 35_000 : 100_000;
  }
  if (communal) return 75_000;
  if (officer) return 150_000;
  return 100_000;
}

function maxAreaFor(regime: FeudalRegime, period: AllocateGaelicInput["period"]): number {
  if (regime === "germanImmediate") {
    return period === "earlyMedieval" ? 45_000 : period === "lateMedieval" ? 8_000 : 15_000;
  }
  if (regime === "italianFeudal") return 8_000;
  if (regime === "italianCommunal" || regime === "urbanCommunal" || regime === "iberianConcejo") return 6_000;
  if (regime === "nordicOfficer" || regime === "hungarianCounty") return 3_000;
  return 15_000;
}

/** Distributes `totalBp` integer basis points across weighted items using largest remainder. */
function distributeBasisPoints(totalBp: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (!weights.length) return [];
  if (sum <= 0) {
    const base = Math.floor(totalBp / weights.length);
    const rem = totalBp % weights.length;
    return weights.map((_, idx) => base + (idx < rem ? 1 : 0));
  }
  const exact = weights.map(w => (totalBp * Math.max(0, w)) / sum);
  const floors = exact.map(v => Math.floor(v));
  let remainder = totalBp - floors.reduce((acc, v) => acc + v, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx], weight: weights[idx] }))
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight || a.idx - b.idx);
  for (let i = 0; i < order.length && remainder > 0; i++) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }
  return floors;
}

function honourWeight(holding: Pick<NobleHolding, "dignity">): number {
  return holding.dignity === "count" || holding.dignity === "earl" ? 4 : 1;
}

function refreshShareDerivedFields(
  holding: NobleHolding,
  byId: ReadonlyMap<number, GaelicCellInput>,
  threatenedProvinceIds?: readonly number[]
): void {
  const shares = (holding.shares ?? []).filter(s => s.basisPoints > 0 && byId.has(s.cellId));
  holding.shares = shares;
  const provinces = new Set<number>();
  const burgs = new Set<number>();
  let feePeople = 0;
  let frontier = false;
  let bestSeatBurgId = 0;
  let bestSeatPop = -1;
  for (const s of shares) {
    const c = byId.get(s.cellId);
    if (!c) continue;
    if (c.provinceId) {
      provinces.add(c.provinceId);
      if (threatenedProvinceIds?.includes(c.provinceId)) frontier = true;
    }
    if (c.burgId > 0) {
      burgs.add(c.burgId);
      if (c.urbanPeople > bestSeatPop || (c.urbanPeople === bestSeatPop && c.burgId < bestSeatBurgId)) {
        bestSeatPop = c.urbanPeople;
        bestSeatBurgId = c.burgId;
      }
    }
    feePeople += ((c.ruralPeople + c.urbanPeople) * s.basisPoints) / 10_000;
  }
  holding.provinceIds = [...provinces];
  holding.burgIds = [...burgs];
  holding.knightFees = Math.max(0, Math.round(feePeople / 400));
  holding.frontier = frontier;
  if (holding.holderKind !== "crown" && (!holding.seatBurgId || !burgs.has(holding.seatBurgId))) {
    holding.seatBurgId = bestSeatBurgId;
  }
}

function refreshContiguousDerivedFields(
  holding: NobleHolding,
  byId: ReadonlyMap<number, GaelicCellInput>,
  regime: FeudalRegime,
  provincesInput: AllocateGaelicInput["provinces"],
  threatenedProvinceIds?: readonly number[]
): void {
  const validIds = holding.cellIds.filter(id => byId.has(id));
  holding.cellIds = validIds;
  const cells = validIds.map(id => byId.get(id)!).filter(Boolean);
  const provinces = new Set<number>();
  const burgs = new Set<number>();
  let totalPeople = 0;
  let frontier = false;
  for (const c of cells) {
    if (c.provinceId) {
      provinces.add(c.provinceId);
      if (threatenedProvinceIds?.includes(c.provinceId)) frontier = true;
    }
    if (c.burgId > 0) burgs.add(c.burgId);
    totalPeople += c.ruralPeople + c.urbanPeople;
  }
  holding.provinceIds = [...provinces];
  holding.burgIds = [...burgs];
  holding.knightFees = Math.max(0, Math.round((totalPeople / 400) * feeDensityFor(regime)));
  holding.frontier = frontier;
  if (!holding.seatBurgId || !burgs.has(holding.seatBurgId)) {
    const seat = [...cells].sort((a, b) => b.urbanPeople - a.urbanPeople || a.id - b.id).find(c => c.burgId > 0);
    holding.seatBurgId = seat?.burgId ?? 0;
    if (!holding.seatName) {
      holding.seatName =
        seat?.burgName || provincesInput.find(p => p.id === cells[0]?.provinceId)?.name || `Holding ${holding.id}`;
    }
  }
}

export interface AllocateEuropeanOptions {
  skipCrown?: boolean;
  skipAbbey?: boolean;
  skipLandlessOffices?: boolean;
  initialSecularCount?: number;
}

function crownRatioFor(regime: FeudalRegime, period: AllocateGaelicInput["period"]): number {
  const officer = regime === "nordicOfficer" || regime === "hungarianCounty";
  return regime === "germanImmediate"
    ? 0.05
    : regime === "frenchTerritorial"
      ? period === "lateMedieval"
        ? 0.5
        : 0.15
      : officer
        ? 0.1
        : 0.2;
}

/** Population determines institutions; area and adjacency determine their territorial footprint. */
export function allocateEuropeanHoldings(
  input: AllocateGaelicInput,
  regime: FeudalRegime,
  options?: AllocateEuropeanOptions
): NobleHolding[] {
  const cells = input.cells.filter(c => c.height >= 20).sort((a, b) => a.id - b.id);
  if (!cells.length) return [];
  const people = cells.reduce((sum, c) => sum + c.ruralPeople + c.urbanPeople, 0);
  const byId = new Map(cells.map(c => [c.id, c]));
  const available = new Set(cells.map(c => c.id));
  const holdings: NobleHolding[] = [];
  const communal = regime === "italianCommunal" || regime === "urbanCommunal";
  const officer = regime === "nordicOfficer" || regime === "hungarianCounty";
  const feeDensity = feeDensityFor(regime);

  const create = (list: GaelicCellInput[], patch: Partial<NobleHolding>): NobleHolding => {
    const seat = [...list].sort((a, b) => b.urbanPeople - a.urbanPeople || a.id - b.id).find(c => c.burgId > 0);
    const h: NobleHolding = {
      id: holdings.length + 1,
      stateId: input.stateId,
      dignity: null,
      office: "none",
      tenure: "fief",
      cellIds: list.map(c => c.id),
      provinceIds: [...new Set(list.map(c => c.provinceId).filter(Boolean))],
      burgIds: list.filter(c => c.burgId).map(c => c.burgId),
      knightFees: Math.max(
        0,
        Math.round((list.reduce((sum, c) => sum + c.ruralPeople + c.urbanPeople, 0) / 400) * feeDensity)
      ),
      holderKind: "character",
      hereditary: true,
      frontier: list.some(c => input.threatenedProvinceIds?.includes(c.provinceId)),
      seatName:
        seat?.burgName ||
        input.provinces.find(p => p.id === list[0]?.provinceId)?.name ||
        `Holding ${holdings.length + 1}`,
      seatBurgId: seat?.burgId ?? 0,
      ...patch
    };
    holdings.push(h);
    return h;
  };

  const grow = (seed: number, targetPeople: number, maxArea = Infinity): GaelicCellInput[] => {
    const queue = [seed];
    const seen = new Set<number>();
    const result: GaelicCellInput[] = [];
    let population = 0;
    let area = 0;
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (seen.has(id)) continue;
      seen.add(id);
      const c = byId.get(id);
      if (!c || !available.has(id)) continue;
      if (result.length && (population >= targetPeople || area + c.areaKm2 > maxArea)) continue;
      available.delete(id);
      result.push(c);
      population += c.ruralPeople + c.urbanPeople;
      area += Math.max(0, c.areaKm2);
      queue.push(...c.neighborIds.filter(n => available.has(n)).sort((a, b) => a - b));
    }
    return result;
  };

  const capital =
    input.capitalCellId !== undefined && available.has(input.capitalCellId) ? input.capitalCellId : cells[0].id;
  const crownRatio = crownRatioFor(regime, input.period);

  if (regime === "englishHonour") {
    // Honours share rights across shires. Exact integer accounting leaves no unowned or overbooked cell.
    create([], {
      holderKind: "crown",
      tenure: "demesne",
      shares: [],
      seatName: "Crown",
      seatBurgId: input.capitalBurgId
    });
    create([], {
      holderKind: "abbey",
      office: "abbotTemporal",
      tenure: "ecclesiastical",
      shares: [],
      seatName: "Church"
    });
    const earlCount = Math.floor(people / 300_000);
    const baronCount = Math.floor(people / 17_500);
    const count = Math.max(1, earlCount + baronCount);
    const burgCells = cells.filter(c => c.burgId);
    for (let i = 0; i < count; i++) {
      create([], {
        dignity: i < earlCount ? "count" : "baron",
        shares: [],
        seatName: burgCells[i % Math.max(1, burgCells.length)]?.burgName || `Honour ${i + 1}`
      });
    }
    const earlSlots = Math.min(cells.length, Math.max(4, Math.min(12, Math.ceil(cells.length * 0.25))));
    const baronSlots = Math.min(cells.length, 3);
    const owners = new Map<number, Set<number>>(cells.map(c => [c.id, new Set<number>()]));
    for (let i = 0; i < count; i++) {
      const slots = i < earlCount ? earlSlots : baronSlots;
      const stride = Math.max(1, Math.floor(cells.length / Math.max(1, slots)));
      for (let offset = 0; offset < slots; offset++) {
        owners.get(cells[(i * 37 + offset * stride) % cells.length].id)!.add(i);
      }
    }
    for (const c of cells) {
      holdings[0].shares!.push({ cellId: c.id, basisPoints: 2000 });
      holdings[1].shares!.push({ cellId: c.id, basisPoints: 1500 });
      const assigned = owners.get(c.id)!;
      if (!assigned.size) assigned.add(c.id % count);
      const list = [...assigned].sort((a, b) => a - b);
      const weights = list.map(i => (i < earlCount ? 4 : 1));
      const sharesBp = distributeBasisPoints(6500, weights);
      for (const [index, i] of list.entries()) {
        const bp = sharesBp[index];
        if (bp > 0) holdings[i + 2].shares!.push({ cellId: c.id, basisPoints: bp });
      }
    }
    for (const h of holdings) {
      refreshShareDerivedFields(h, byId, input.threatenedProvinceIds);
    }
  } else {
    if (!options?.skipCrown) {
      create(grow(capital, people * crownRatio), {
        holderKind: "crown",
        tenure: "demesne",
        seatBurgId: input.capitalBurgId
      });
    }
    const churchSeed = cells
      .filter(c => available.has(c.id))
      .sort((a, b) => b.urbanPeople - a.urbanPeople || a.id - b.id)[0];
    if (!options?.skipAbbey && churchSeed && regime !== "episcopal") {
      create(grow(churchSeed.id, people * 0.15), {
        holderKind: "abbey",
        tenure: "ecclesiastical",
        office: "abbotTemporal"
      });
    }
    const target = targetPeopleFor(regime, input.period);
    const maxArea = maxAreaFor(regime, input.period);
    let secularCount = options?.initialSecularCount ?? 0;

    while (available.size) {
      const seed = cells
        .filter(c => available.has(c.id))
        .sort((a, b) => b.urbanPeople - a.urbanPeople || a.id - b.id)[0];
      const spawnBaronSlot = BARON_CONTINENTAL_REGIMES.has(regime) && secularCount >= 1 && secularCount % 3 === 2;
      const list = grow(seed.id, spawnBaronSlot ? target * 0.3 : target, spawnBaronSlot ? maxArea * 0.3 : maxArea);
      const town = communal || (regime === "iberianConcejo" && seed.burgId > 0);
      const frontier = list.some(c => input.threatenedProvinceIds?.includes(c.provinceId));
      const order = regime === "iberianConcejo" && frontier && !town;
      const episcopal = regime === "episcopal";
      const listArea = list.reduce((sum, c) => sum + c.areaKm2, 0);
      const listPeople = list.reduce((sum, c) => sum + c.ruralPeople + c.urbanPeople, 0);

      let dignity: NobleHolding["dignity"] = null;
      if (!town && !order && !officer) {
        if (episcopal) {
          dignity = "banneret";
        } else if (
          regime === "germanImmediate" &&
          input.period === "earlyMedieval" &&
          !frontier &&
          !spawnBaronSlot &&
          (listArea >= 15_000 || (listPeople >= 250_000 && list.length >= 3))
        ) {
          dignity = "duke";
        } else if (
          BARON_CONTINENTAL_REGIMES.has(regime) &&
          !frontier &&
          secularCount >= 1 &&
          (spawnBaronSlot || (listPeople < target * 0.4 && list.length <= 2))
        ) {
          dignity = "baron";
        } else {
          dignity = "count";
        }
        if (!episcopal) secularCount += 1;
      }

      create(list, {
        holderKind: town ? "commune" : order ? "order" : officer ? "odal" : "character",
        tenure: town
          ? "urbanJurisdiction"
          : order
            ? "militaryOrder"
            : officer
              ? "odal"
              : episcopal
                ? "ministerialis"
                : "fief",
        dignity,
        office: town
          ? regime === "italianCommunal"
            ? "podesta"
            : "consuls"
          : order
            ? "orderMaster"
            : episcopal
              ? "castellan"
              : frontier && regime !== "nordicOfficer" && regime !== "hungarianCounty"
                ? "borderCommand"
                : "none",
        hereditary: !town && !order && !episcopal
      });
    }
  }
  if (!options?.skipLandlessOffices && (officer || regime === "englishHonour")) {
    for (const province of input.provinces) {
      create([], {
        office: regime === "nordicOfficer" ? "sysselman" : regime === "hungarianCounty" ? "ispan" : "sheriff",
        tenure: LANDLESS_OFFICE_TENURE,
        hereditary: false,
        provinceIds: [province.id],
        seatName: province.name,
        seatBurgId: province.seatBurgId,
        knightFees: 0
      });
    }
  }
  return holdings;
}

function isLandlessOffice(holding: NobleHolding): boolean {
  return (
    holding.tenure === LANDLESS_OFFICE_TENURE &&
    (holding.office === "sheriff" || holding.office === "sysselman" || holding.office === "ispan")
  );
}

function pickContiguousNeighbourOwner(
  cell: GaelicCellInput,
  owner: ReadonlyMap<number, NobleHolding>,
  canAbsorb?: (holding: NobleHolding, cell: GaelicCellInput) => boolean
): NobleHolding | undefined {
  const votes = new Map<NobleHolding, number>();
  for (const next of cell.neighborIds) {
    const holding = owner.get(next);
    if (holding && (!canAbsorb || canAbsorb(holding, cell))) {
      votes.set(holding, (votes.get(holding) ?? 0) + 1);
    }
  }
  let best: NobleHolding | undefined;
  let bestKey: [number, number, number] | undefined;
  for (const [holding, count] of votes) {
    const key: [number, number, number] = [holding.provinceIds.includes(cell.provinceId) ? 0 : 1, -count, holding.id];
    if (
      !bestKey ||
      key[0] < bestKey[0] ||
      (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))
    ) {
      best = holding;
      bestKey = key;
    }
  }
  return best;
}

function reconcileLandlessOffices(
  input: AllocateGaelicInput,
  regime: FeudalRegime,
  existing: readonly NobleHolding[],
  nextIdRef: { value: number },
  retiredIds: number[]
): NobleHolding[] {
  const officer = regime === "nordicOfficer" || regime === "hungarianCounty";
  if (!officer && regime !== "englishHonour") {
    for (const old of existing) {
      if (isLandlessOffice(old)) retiredIds.push(old.id);
    }
    return [];
  }
  const expectedOffice: NobleHolding["office"] =
    regime === "nordicOfficer" ? "sysselman" : regime === "hungarianCounty" ? "ispan" : "sheriff";
  const provinceById = new Map(input.provinces.map(p => [p.id, p]));
  const kept: NobleHolding[] = [];
  const coveredProvinces = new Set<number>();

  for (const old of existing) {
    if (!isLandlessOffice(old)) continue;
    const validProvinces = old.provinceIds.filter(id => provinceById.has(id));
    if (!validProvinces.length || old.office !== expectedOffice) {
      retiredIds.push(old.id);
      continue;
    }
    const primaryProvince = provinceById.get(validProvinces[0]);
    kept.push({
      ...old,
      provinceIds: validProvinces,
      seatName: old.seatName || primaryProvince?.name,
      seatBurgId: old.seatBurgId || primaryProvince?.seatBurgId || 0
    });
    for (const id of validProvinces) coveredProvinces.add(id);
  }

  for (const province of input.provinces) {
    if (coveredProvinces.has(province.id)) continue;
    kept.push({
      id: nextIdRef.value++,
      stateId: input.stateId,
      dignity: null,
      office: expectedOffice,
      tenure: LANDLESS_OFFICE_TENURE,
      cellIds: [],
      provinceIds: [province.id],
      burgIds: [],
      knightFees: 0,
      holderKind: "character",
      hereditary: false,
      frontier: false,
      seatName: province.name,
      seatBurgId: province.seatBurgId
    });
  }
  return kept;
}

function reconcileEnglishHonourHoldings(
  input: AllocateGaelicInput,
  cells: readonly GaelicCellInput[],
  byId: ReadonlyMap<number, GaelicCellInput>,
  existing: readonly NobleHolding[],
  nextIdRef: { value: number },
  retiredIds: number[]
): NobleHolding[] {
  const holdings: NobleHolding[] = [];
  let crown: NobleHolding | undefined;
  let abbey: NobleHolding | undefined;
  const secular: NobleHolding[] = [];

  for (const old of existing) {
    if (isLandlessOffice(old)) continue;
    const keptShares = (old.shares ?? []).filter(s => s.basisPoints > 0 && byId.has(s.cellId));
    if (old.holderKind === "crown") {
      if (!crown) {
        crown = { ...old, cellIds: [], shares: keptShares };
        holdings.push(crown);
      } else {
        retiredIds.push(old.id);
      }
      continue;
    }
    if (old.holderKind === "abbey") {
      if (!abbey) {
        abbey = { ...old, cellIds: [], shares: keptShares };
        holdings.push(abbey);
      } else {
        retiredIds.push(old.id);
      }
      continue;
    }
    if (!keptShares.length) {
      retiredIds.push(old.id);
      continue;
    }
    const copy: NobleHolding = { ...old, cellIds: [], shares: keptShares };
    holdings.push(copy);
    secular.push(copy);
  }

  if (!crown) {
    crown = {
      id: nextIdRef.value++,
      stateId: input.stateId,
      dignity: null,
      office: "none",
      tenure: "demesne",
      cellIds: [],
      shares: [],
      provinceIds: [],
      burgIds: [],
      knightFees: 0,
      holderKind: "crown",
      hereditary: true,
      frontier: false,
      seatName: "Crown",
      seatBurgId: input.capitalBurgId
    };
    holdings.push(crown);
  }
  if (!abbey) {
    abbey = {
      id: nextIdRef.value++,
      stateId: input.stateId,
      dignity: null,
      office: "abbotTemporal",
      tenure: "ecclesiastical",
      cellIds: [],
      shares: [],
      provinceIds: [],
      burgIds: [],
      knightFees: 0,
      holderKind: "abbey",
      hereditary: true,
      frontier: false,
      seatName: "Church",
      seatBurgId: 0
    };
    holdings.push(abbey);
  }

  // Index existing shares per cell so we can detect unbooked cells or leftover deficits.
  const cellHolders = new Map<number, NobleHolding[]>();
  const addShare = (holding: NobleHolding, cellId: number, bp: number) => {
    if (bp <= 0) return;
    holding.shares ??= [];
    const existingEntry = holding.shares.find(s => s.cellId === cellId);
    if (existingEntry) existingEntry.basisPoints += bp;
    else holding.shares.push({ cellId, basisPoints: bp });
  };
  const cellSum = (cellId: number): number => {
    let sum = 0;
    for (const h of holdings) {
      for (const s of h.shares ?? []) if (s.cellId === cellId) sum += s.basisPoints;
    }
    return sum;
  };
  for (const h of secular) {
    for (const s of h.shares ?? []) {
      const list = cellHolders.get(s.cellId) ?? [];
      list.push(h);
      cellHolders.set(s.cellId, list);
    }
  }

  const newCells = cells.filter(c => cellSum(c.id) === 0);
  const freshOwners = new Map<number, NobleHolding[]>();
  if (newCells.length > 0) {
    const totalPeople = cells.reduce((sum, c) => sum + c.ruralPeople + c.urbanPeople, 0);
    const expectedEarls = Math.floor(totalPeople / 300_000);
    const expectedBarons = Math.floor(totalPeople / 17_500);
    const currentEarls = secular.filter(h => h.dignity === "count" || h.dignity === "duke").length;
    const currentBarons = secular.filter(h => h.dignity === "baron").length;
    const deficitEarls = Math.max(0, expectedEarls - currentEarls);
    let deficitBarons = Math.max(0, expectedBarons - currentBarons);
    if (secular.length === 0 && deficitEarls === 0 && deficitBarons === 0) {
      deficitBarons = 1;
    }
    const totalNewHolders = deficitEarls + deficitBarons;
    if (totalNewHolders > 0) {
      const burgCells = newCells.filter(c => c.burgId > 0);
      const freshHolders: NobleHolding[] = [];
      for (let i = 0; i < totalNewHolders; i++) {
        const isEarl = i < deficitEarls;
        const seatCell = burgCells[i % Math.max(1, burgCells.length)] ?? newCells[i % newCells.length];
        const created: NobleHolding = {
          id: nextIdRef.value++,
          stateId: input.stateId,
          dignity: isEarl ? "count" : "baron",
          office: "none",
          tenure: "fief",
          cellIds: [],
          shares: [],
          provinceIds: [],
          burgIds: [],
          knightFees: 0,
          holderKind: "character",
          hereditary: true,
          frontier: false,
          seatName:
            seatCell?.burgName ||
            input.provinces.find(p => p.id === seatCell?.provinceId)?.name ||
            `Honour ${nextIdRef.value}`,
          seatBurgId: seatCell?.burgId ?? 0
        };
        holdings.push(created);
        secular.push(created);
        freshHolders.push(created);
      }
      const earlSlots = Math.min(newCells.length, Math.max(4, Math.min(12, Math.ceil(newCells.length * 0.25))));
      const baronSlots = Math.min(newCells.length, 3);
      for (let i = 0; i < freshHolders.length; i++) {
        const holder = freshHolders[i];
        const slots = holder.dignity === "count" ? earlSlots : baronSlots;
        const stride = Math.max(1, Math.floor(newCells.length / Math.max(1, slots)));
        for (let offset = 0; offset < slots; offset++) {
          const cellId = newCells[(i * 37 + offset * stride) % newCells.length].id;
          const list = freshOwners.get(cellId) ?? [];
          if (!list.includes(holder)) list.push(holder);
          freshOwners.set(cellId, list);
        }
      }
    }
  }

  for (const cell of newCells) {
    addShare(crown, cell.id, 2000);
    addShare(abbey, cell.id, 1500);
    const candidateOwners = new Set<NobleHolding>(freshOwners.get(cell.id) ?? []);
    for (const neighborId of cell.neighborIds) {
      for (const holder of cellHolders.get(neighborId) ?? []) candidateOwners.add(holder);
    }
    let targets = [...candidateOwners];
    if (!targets.length) {
      targets = [...secular]
        .sort((a, b) => (a.shares?.length ?? 0) - (b.shares?.length ?? 0) || a.id - b.id)
        .slice(0, 3);
    }
    targets.sort((a, b) => honourWeight(b) - honourWeight(a) || a.id - b.id);
    const sharesBp = distributeBasisPoints(
      6500,
      targets.map(h => honourWeight(h))
    );
    for (const [idx, holder] of targets.entries()) {
      const bp = sharesBp[idx];
      if (bp > 0) {
        addShare(holder, cell.id, bp);
        const list = cellHolders.get(cell.id) ?? [];
        list.push(holder);
        cellHolders.set(cell.id, list);
      }
    }
  }

  // Exact integer invariant guard: ensure every land cell sums to 10_000 bp.
  for (const cell of cells) {
    const sum = cellSum(cell.id);
    if (sum < 10_000) {
      addShare(crown, cell.id, 10_000 - sum);
    } else if (sum > 10_000) {
      let excess = sum - 10_000;
      for (const h of holdings) {
        const entry = h.shares?.find(s => s.cellId === cell.id);
        if (!entry || excess <= 0) continue;
        const cut = Math.min(entry.basisPoints, excess);
        entry.basisPoints -= cut;
        excess -= cut;
      }
    }
  }

  for (const h of holdings) {
    refreshShareDerivedFields(h, byId, input.threatenedProvinceIds);
  }
  return holdings;
}

/**
 * Reconciles a European state's holdings in place when territory cells change, keeping
 * surviving holding IDs and holder links intact and retiring only holdings that lost all land/offices.
 */
export function reconcileEuropeanHoldings(
  input: AllocateGaelicInput,
  regime: FeudalRegime,
  existing: readonly NobleHolding[],
  firstNewId: number
): ReconcileResult {
  const cells = input.cells.filter(c => c.height >= 20).sort((a, b) => a.id - b.id);
  const byId = new Map(cells.map(c => [c.id, c]));
  const retiredIds: number[] = [];
  const nextIdRef = { value: firstNewId };
  const landless = reconcileLandlessOffices(input, regime, existing, nextIdRef, retiredIds);

  if (!cells.length) {
    for (const old of existing) {
      if (!isLandlessOffice(old)) retiredIds.push(old.id);
    }
    return { holdings: landless, retiredIds };
  }

  if (regime === "englishHonour") {
    const landed = reconcileEnglishHonourHoldings(input, cells, byId, existing, nextIdRef, retiredIds);
    return { holdings: [...landed, ...landless], retiredIds };
  }

  const holdings: NobleHolding[] = [];
  const owner = new Map<number, NobleHolding>();
  const holdingArea = new Map<NobleHolding, number>();
  const holdingPeople = new Map<NobleHolding, number>();
  for (const old of existing) {
    if (isLandlessOffice(old)) continue;
    const keep = old.cellIds.filter(id => byId.has(id));
    if (!keep.length) {
      retiredIds.push(old.id);
      continue;
    }
    const holding: NobleHolding = { ...old, cellIds: keep, shares: undefined };
    holdings.push(holding);
    let area = 0;
    let people = 0;
    for (const id of keep) {
      owner.set(id, holding);
      const cell = byId.get(id);
      if (cell) {
        area += Math.max(0, cell.areaKm2);
        people += cell.ruralPeople + cell.urbanPeople;
      }
    }
    holdingArea.set(holding, area);
    holdingPeople.set(holding, people);
  }

  const totalStatePeople = cells.reduce((sum, c) => sum + c.ruralPeople + c.urbanPeople, 0);
  const target = targetPeopleFor(regime, input.period);
  const maxArea = maxAreaFor(regime, input.period);
  const crownRatio = crownRatioFor(regime, input.period);
  const canAbsorb = (holding: NobleHolding, cell: GaelicCellInput): boolean => {
    const capArea = holding.dignity === "baron" ? maxArea * 0.3 : maxArea;
    const capPeople =
      holding.dignity === "baron"
        ? target * 0.3 * 1.25
        : holding.holderKind === "crown"
          ? Math.max(target, totalStatePeople * crownRatio)
          : holding.holderKind === "abbey"
            ? Math.max(target, totalStatePeople * 0.15)
            : target * 1.25;
    const nextArea = (holdingArea.get(holding) ?? 0) + Math.max(0, cell.areaKm2);
    const nextPeople = (holdingPeople.get(holding) ?? 0) + cell.ruralPeople + cell.urbanPeople;
    return nextArea <= capArea && nextPeople <= capPeople;
  };

  let pending = cells.filter(c => !owner.has(c.id));
  while (pending.length) {
    const rest: GaelicCellInput[] = [];
    for (const cell of pending) {
      const targetHolding = pickContiguousNeighbourOwner(cell, owner, canAbsorb);
      if (!targetHolding) {
        rest.push(cell);
        continue;
      }
      targetHolding.cellIds.push(cell.id);
      owner.set(cell.id, targetHolding);
      holdingArea.set(targetHolding, (holdingArea.get(targetHolding) ?? 0) + Math.max(0, cell.areaKm2));
      holdingPeople.set(targetHolding, (holdingPeople.get(targetHolding) ?? 0) + cell.ruralPeople + cell.urbanPeople);
    }
    if (rest.length === pending.length) break;
    pending = rest;
  }

  // Allocate any unabsorbed or disconnected newly acquired cells using the regime's standard rules.
  if (pending.length) {
    const hasCrown = holdings.some(h => h.holderKind === "crown");
    const hasAbbey = holdings.some(h => h.holderKind === "abbey");
    const existingSecularCount = holdings.filter(
      h => h.holderKind === "character" && (h.dignity === "duke" || h.dignity === "count" || h.dignity === "baron")
    ).length;
    const subInput: AllocateGaelicInput = {
      ...input,
      cells: pending.map(c => ({ ...c, neighborIds: c.neighborIds.filter(n => !owner.has(n)) })),
      capitalCellId: hasCrown ? undefined : input.capitalCellId
    };
    const allocated = allocateEuropeanHoldings(subInput, regime, {
      skipCrown: hasCrown,
      skipAbbey: hasAbbey,
      skipLandlessOffices: true,
      initialSecularCount: existingSecularCount
    }).filter(h => h.cellIds.length > 0);
    for (const fresh of allocated) {
      fresh.id = nextIdRef.value++;
      holdings.push(fresh);
      for (const id of fresh.cellIds) owner.set(id, fresh);
    }
  }

  for (const h of holdings) {
    refreshContiguousDerivedFields(h, byId, regime, input.provinces, input.threatenedProvinceIds);
  }
  return { holdings: [...holdings, ...landless], retiredIds };
}
