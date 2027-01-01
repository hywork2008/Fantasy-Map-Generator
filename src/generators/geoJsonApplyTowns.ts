/** Towns and capitals of an applied GeoJSON import (docs/plan/geojson-importer.md §6.2). */
import { simulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import type { GeoJsonApplyIssue, GeoJsonApplyRequest } from "@/types/geoJsonApply";
import type { Burg, CultureType } from "@/types/models";
import type { ImportedBurgFacts } from "./burgs/specifyImportedBurgs";
import { Burgs } from "./burgs-generator";

export interface AppliedTowns {
  /** Burg id of each town of the document, or 0. */
  readonly ids: number[];
  /** The burgs to specify, with what the file says of them. */
  readonly imported: Map<number, ImportedBurgFacts>;
  /** Capital of each state of the document, or 0 for a state that was not placed. */
  readonly capitals: number[];
  readonly foundedCapitals: number[];
}

/** Makes a town on a free cell. Its people and features follow once the roads are known. */
function foundBurg(world: WorldContext, cell: number, point: readonly [number, number], name: string): Burg {
  const { pack } = world;
  const burg: Burg = {
    i: pack.burgs.length,
    cell,
    x: point[0],
    y: point[1],
    name,
    feature: pack.cells.f[cell],
    culture: pack.cells.culture[cell],
    state: 0,
    capital: 0,
    port: 0,
    security: 50,
    sanitation: 50,
    waterSecurity: 50,
    medicalCare: 50,
    foundedSource: "observed",
    foundedYear: simulationContext.currentYear
  };
  pack.burgs.push(burg);
  pack.cells.burg[cell] = burg.i as number;
  return burg;
}

/** The existing town on the cell becomes the file's: its site and history stay, its name and arms do not. */
function takeOverBurg(world: WorldContext, burg: Burg, point: readonly [number, number], name: string): Burg {
  burg.name = name;
  [burg.x, burg.y] = point;
  burg.port = 0;
  delete burg.seaPort;
  delete burg.riverPort;
  delete burg.riverPlacement;
  delete burg.riverSiteStatus;
  delete burg.waterfrontCheck;
  delete burg.coa;
  delete burg.lock;
  delete burg.link;
  world.notes = world.notes.filter(note => note.id !== `burg${burg.i}`);
  return burg;
}

/** Puts the document's towns on the map. `cells.state` already holds the new states. */
export function applyTowns(
  world: WorldContext,
  { document, plan, options }: GeoJsonApplyRequest,
  stateIds: readonly number[],
  stateNames: readonly string[],
  issues: GeoJsonApplyIssue[]
): AppliedTowns {
  const { pack } = world;
  const { cells } = pack;
  if (options.existingTowns === "remove") {
    // Their numbers stay taken: what an extension still holds by one must not fall to a new town.
    for (const burg of pack.burgs) {
      if (!burg.i || burg.removed) continue;
      burg.removed = true;
      burg.capital = 0;
      delete burg.coa;
    }
    cells.burg = new Uint16Array(cells.i.length);
    world.notes = world.notes.filter(note => !/^burg\d/.test(note.id));
  }

  const ids = document.towns.map(() => 0);
  const imported = new Map<number, ImportedBurgFacts>();
  const ports: { burg: Burg; name: string }[] = [];
  const peoplePerPoint = world.populationRate * world.urbanization;
  for (const { town, cell, x, y } of plan.states.towns) {
    const parsed = document.towns[town];
    const occupant = cells.burg[cell] ? pack.burgs[cells.burg[cell]] : undefined;
    const burg = occupant
      ? takeOverBurg(world, occupant, [x, y], parsed.name)
      : foundBurg(world, cell, [x, y], parsed.name);
    ids[town] = burg.i as number;
    const fromPeople =
      parsed.population !== undefined && peoplePerPoint > 0 ? parsed.population / peoplePerPoint : undefined;
    imported.set(burg.i as number, {
      population: parsed.fmgPopulation ?? fromPeople,
      type: parsed.type as CultureType | undefined,
      group: parsed.group,
      facilities: parsed.facilities
    });
    if (parsed.port) ports.push({ burg, name: parsed.name });
  }

  // Every state needs a seat: the file's capital, else its largest town, else one founded at its centre.
  // A town from the file has no people yet: the file's count, else what its land would feed, stands for them.
  const sizeOf = ({ i, cell, population }: Burg) => {
    const facts = imported.get(i as number);
    return (facts ? facts.population : population) ?? cells.s[cell] / 5;
  };
  const largest = new Map<number, Burg>();
  for (const burg of pack.burgs) {
    if (!burg.i || burg.removed) continue;
    burg.capital = 0;
    delete burg.province;
    const state = cells.state[burg.cell];
    const rival = largest.get(state);
    if (!rival || sizeOf(burg) > sizeOf(rival)) largest.set(state, burg);
  }
  const foundedCapitals: number[] = [];
  const capitals = stateIds.map((state, index) => {
    if (!state) return 0;
    const town = plan.states.capitals[index];
    let capital = town >= 0 ? pack.burgs[ids[town]] : largest.get(state);
    if (!capital) {
      const center = plan.states.centers[index];
      capital = foundBurg(world, center, cells.p[center], stateNames[index]);
      imported.set(capital.i as number, { facilities: {} });
      foundedCapitals.push(capital.i as number);
    }
    capital.capital = 1;
    return capital.i as number;
  });

  for (const burg of pack.burgs) {
    if (!burg.i || burg.removed) continue;
    burg.state = cells.state[burg.cell];
    burg.stateHistory = [burg.state];
    if (burg.state) delete burg.independentGovernance;
  }

  // Ports move to their quay, river towns to their bank, as the map's own towns did.
  Burgs.worldContext = world;
  const inPort = new Set<number>();
  for (const { burg, name } of ports) {
    if (Burgs.developPort(burg)) inPort.add(burg.i as number);
    else issues.push({ code: "no-port", name });
  }
  Burgs.resiteRiverBurgs([...imported.keys()].filter(id => !inPort.has(id)));
  return { ids, imported, capitals, foundedCapitals };
}
