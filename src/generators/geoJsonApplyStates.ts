/** States, relations and provinces of an applied GeoJSON import (docs/plan/geojson-importer.md §6.2). */
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import type { GeoJsonApplyIssue, GeoJsonApplyRequest } from "@/types/geoJsonApply";
import type { ParsedState, StateForm } from "@/types/geoJsonImport";
import type { CultureType, Province, State } from "@/types/models";
import type { WorldState } from "@/types/WorldState";
import { getMixedColor } from "@/utils";
import { Burgs } from "./burgs-generator";
import { COA } from "./emblem/generator";
import { Provinces } from "./provinces-generator";
import { States } from "./states-generator";

/** Title of a state whose name already says what it is, such as the Golden Horde. */
const DEFAULT_TITLES: Readonly<Record<StateForm, string>> = {
  Monarchy: "Kingdom",
  Republic: "Republic",
  Theocracy: "Theocracy",
  Union: "Union",
  Anarchy: "Free Territory"
};

const sameName = (a: string | undefined, b: string) => a?.trim().toLowerCase() === b.trim().toLowerCase();

/** The most common culture of the state's land, leaving out the wild lands' none. */
function mainCulture(world: WorldContext, stateId: number): number {
  const { cells, cultures } = world.pack;
  const counts = new Map<number, number>();
  for (const cell of cells.i)
    if (cells.state[cell] === stateId && cells.culture[cell])
      counts.set(cells.culture[cell], (counts.get(cells.culture[cell]) ?? 0) + 1);
  const [best] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  return best ?? cultures.find(culture => culture.i && !culture.removed)?.i ?? 0;
}

/** Spreads the culture and the religion the file names over the state's land, if the map has them. */
function applyFaithAndCulture(
  world: WorldContext,
  parsed: ParsedState,
  stateId: number,
  issues: GeoJsonApplyIssue[]
): number | undefined {
  const { cells, cultures, religions } = world.pack;
  const find = (
    list: readonly { i: number; name: string; removed?: boolean }[],
    name: string | undefined,
    code: "unknown-culture" | "unknown-religion"
  ) => {
    if (!name) return undefined;
    const found = list.find(entry => entry.i && !entry.removed && sameName(entry.name, name));
    if (!found && !issues.some(issue => issue.code === code && issue.name === name)) issues.push({ code, name });
    return found?.i;
  };
  const culture = find(cultures, parsed.cultureKey, "unknown-culture");
  const religion = find(religions, parsed.religionKey, "unknown-religion");
  if (culture !== undefined || religion !== undefined)
    for (const cell of cells.i) {
      if (cells.state[cell] !== stateId) continue;
      if (culture !== undefined) cells.culture[cell] = culture;
      if (religion !== undefined) cells.religion[cell] = religion;
    }
  return culture;
}

/** Builds `pack.states`, from the capitals chosen. Armies and figures follow later. */
export function applyStates(
  world: WorldContext,
  { document }: GeoJsonApplyRequest,
  stateIds: readonly number[],
  capitals: readonly number[],
  issues: GeoJsonApplyIssue[]
): void {
  const { pack } = world;
  // The neutral lands keep their place but not the chronicle, which names the old states. Those keep their
  // numbers, as removed ones: what an extension still holds by one must not fall to a new state.
  const states = pack.states.map(({ i, name }) =>
    i ? { i, removed: true } : { i: 0, name, diplomacy: [] }
  ) as unknown as State[];
  document.states.forEach((parsed, index) => {
    const i = stateIds[index];
    if (!i) return;
    const capital = pack.burgs[capitals[index]];
    const culture = applyFaithAndCulture(world, parsed, i, issues) ?? (capital.culture || mainCulture(world, i));
    if (!capital.culture) capital.culture = culture;
    const type = (parsed.type as CultureType | undefined) ?? pack.cultures[culture]?.type ?? "Generic";
    const coa = COA.generate(capital.coa ?? null, 0.3, null, type);
    coa.shield = COA.getShield(culture);
    states[i] = {
      i,
      name: parsed.name,
      form: parsed.form,
      formName: parsed.formName ?? DEFAULT_TITLES[parsed.form],
      // A name without a title, such as "Teutonic Order", is complete as it stands.
      fullName: parsed.fullName ?? parsed.name,
      color: parsed.color,
      expansionism: parsed.expansionism ?? 1,
      capital: capital.i as number,
      center: capital.cell,
      culture,
      type,
      coa,
      provinces: [],
      // None, rather than absent: a battlefield marker would invent wars for a state without the list.
      campaigns: [],
      security: 50,
      sanitation: 50,
      medicalCare: 50,
      ...(parsed.lock ? { lock: true } : {})
    } as State;
    if (parsed.formName && !parsed.fullName) states[i].fullName = States.getFullName(states[i]);
  });
  pack.states = states;
}

/** Colours the states the file gives none, apart from their neighbours'. */
export function colorStates(world: WorldContext): void {
  const { states } = world.pack;
  const given = states.filter(state => state.i && !state.removed && state.color);
  const locked = new Set(given.filter(state => state.lock));
  for (const state of given) state.lock = true;
  States.assignColors(world, viewContext, appServices);
  for (const state of given) if (!locked.has(state)) delete state.lock;
}

/** Everyone is neutral to everyone, but for the relations the file gives. */
export function applyRelations(
  world: WorldContext,
  { document }: GeoJsonApplyRequest,
  stateIds: readonly number[]
): void {
  const { states } = world.pack;
  for (const state of states) {
    if (!state.i || state.removed) continue;
    state.diplomacy = states.map(other => (other.i && !other.removed && other.i !== state.i ? "Neutral" : "x"));
  }
  const inverse: Record<string, string> = { Vassal: "Suzerain", Suzerain: "Vassal" };
  for (const { a, b, relation } of document.relations) {
    const [from, to] = [states[stateIds[a]], states[stateIds[b]]];
    if (!from?.i || !to?.i) continue;
    (from.diplomacy as string[])[to.i] = relation;
    (to.diplomacy as string[])[from.i] = inverse[relation] ?? relation;
  }
}

/** The file's provinces, then generated ones for the towns outside them. Returns the ids by document index. */
export function applyProvinces(
  world: WorldContext,
  worldState: WorldState,
  { document, plan, options }: GeoJsonApplyRequest,
  stateIds: readonly number[],
  townIds: readonly number[]
): number[] {
  const { pack } = world;
  const { cells, states, burgs } = pack;
  const provinces: Province[] = [0 as unknown as Province];
  const land = document.provinces.map(() => [] as number[]);
  for (const cell of cells.i) {
    const owner = plan.provinces.owner[cell];
    // A town brought its cell to another state after the plan: the province stays behind.
    if (owner && cells.state[cell] === stateIds[plan.provinces.states[owner - 1]]) land[owner - 1].push(cell);
  }
  cells.province = new Uint16Array(cells.i.length);
  const ids = document.provinces.map((parsed, index) => {
    if (!land[index].length) return 0;
    const i = provinces.length;
    const state = states[stateIds[plan.provinces.states[index]]];
    for (const cell of land[index]) cells.province[cell] = i;
    const towns = land[index].filter(cell => cells.burg[cell]).map(cell => burgs[cells.burg[cell]]);
    const named = parsed.capital === undefined ? undefined : burgs[townIds[parsed.capital]];
    const seat =
      named?.i && cells.province[named.cell] === i
        ? named
        : towns.sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0];
    const center = seat?.cell ?? land[index][Math.floor(land[index].length / 2)];
    const coa = COA.generate(seat?.coa ?? state.coa, 0.4, null, Burgs.getType(center, seat?.port));
    coa.shield = COA.getShield(cells.culture[center] || state.culture, state.i);
    const formName = parsed.formName ?? "Province";
    provinces.push({
      i,
      state: state.i,
      center,
      burg: seat?.i ?? 0,
      name: parsed.name,
      formName,
      fullName: parsed.fullName ?? `${parsed.name} ${formName}`,
      color: parsed.color ?? getMixedColor(state.color as string),
      coa,
      security: 50,
      sanitation: 50,
      medicalCare: 50
    });
    state.provinces?.push(i);
    return i;
  });
  pack.provinces = provinces;
  if (options.generateProvinces) {
    // The generator keeps locked provinces, in this order, and works around them.
    const own = provinces.slice(1);
    for (const province of own) province.lock = true;
    Provinces.generate(world, viewContext, appServices, worldState, true, true);
    for (const province of own) delete province.lock;
  }
  Provinces.getPoles(worldState);
  Provinces.collectStatistics(worldState);
  return ids;
}
