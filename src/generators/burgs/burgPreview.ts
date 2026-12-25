import type { WorldContext } from "@/context/worldContext";
import { isArableBiome, isColdBiome, isDesertBiome, isNomadicBiome, isSnowBiome } from "@/data/biomeCatalog";
import { countBurgRoadLegs } from "@/services/burgSiteDescriptor";
import { pow } from "@/simulation/deterministicMath";
import type { Burg } from "@/types/models";
import { each, minmax, normalize, rn } from "@/utils";
import { getConnectivityRate, isCrossroad } from "../routes/routeQueries";

export function getBurgPreview(world: WorldContext, burg: Burg): { link: string | null; preview: string | null } {
  const { options } = world;
  const previewGeneratorsMap: Record<string, (burg: Burg) => { link: string | null; preview: string | null }> = {
    "watabou-city": (burg: Burg) => createWatabouCityLinks(world, burg),
    "watabou-village": (burg: Burg) => createWatabouVillageLinks(world, burg),
    "watabou-dwelling": (burg: Burg) => createWatabouDwellingLinks(world, burg)
  };
  if (burg.link) return { link: burg.link, preview: burg.link };

  const group = options.burgs.groups.find(g => g.name === burg.group);
  if (!group?.preview || !previewGeneratorsMap[group.preview]) return { link: null, preview: null };

  return previewGeneratorsMap[group.preview](burg);
}

function createWatabouCityLinks(world: WorldContext, burg: Burg) {
  const { pack, seed, populationRate, urbanization, urbanDensity } = world;
  const cells = pack.cells;
  const { i, name, population: burgPopulation, cell } = burg;
  const burgSeed = String(burg.MFCG ?? seed + String(burg.i).padStart(4, "0"));

  const sizeRaw = 2.13 * pow((burgPopulation! * populationRate) / urbanDensity, 0.385);
  const size = minmax(Math.ceil(sizeRaw), 6, 100);
  const population = rn(burgPopulation! * populationRate * urbanization);

  const river = cells.r[cell] ? 1 : 0;
  const coast = Number((burg.port || 0) > 0);
  const sea = (() => {
    if (!coast || !cells.haven[cell]) return null;

    // calculate see direction: 0 = east, 0.5 = north, 1 = west, 1.5 = south
    const [x1, y1] = cells.p[cell];
    const [x2, y2] = cells.p[cells.haven[cell]];
    const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;

    if (deg <= 0) return rn(normalize(Math.abs(deg), 0, 180), 2);
    return rn(2 - normalize(deg, 0, 180), 2);
  })();

  const biomeCode = cells.biomeCode[cell];
  const farms = +(isArableBiome(world.biomesData, biomeCode) || (river && isNomadicBiome(world.biomesData, biomeCode)));

  const citadel = +(burg.citadel as number);
  const urban_castle = +(citadel && each(2)(i as number));

  const hub = +isCrossroad(world, cell);
  const walls = +(burg.walls as number);
  const plaza = +(burg.plaza as number);
  const temple = +(burg.temple as number);
  const shantytown = +(burg.shanty as number);

  // pass the real number of land-route legs as the gate count; -1 lets watabou decide
  const gates = countBurgRoadLegs(burg, world) || -1;

  const style = "natural";

  const url = new URL("https://watabou.github.io/city-generator/");
  url.search = new URLSearchParams({
    name: name || "",
    population: population.toString(),
    size: size.toString(),
    seed: burgSeed,
    river: river.toString(),
    coast: coast.toString(),
    farms: farms.toString(),
    citadel: citadel.toString(),
    urban_castle: urban_castle.toString(),
    hub: hub.toString(),
    plaza: plaza.toString(),
    temple: temple.toString(),
    walls: walls.toString(),
    shantytown: shantytown.toString(),
    gates: gates.toString(),
    style
  }).toString();
  if (sea) url.searchParams.append("sea", sea.toString());

  const link = url.toString();
  return { link, preview: `${link}&preview=1` };
}

function createWatabouVillageLinks(world: WorldContext, burg: Burg) {
  const { pack, seed, populationRate, urbanization, grid } = world;
  const { cells, features } = pack;
  const { i, population, cell } = burg;

  const burgSeed = seed + String(i).padStart(4, "0");
  const pop = rn(population! * populationRate * urbanization);
  const tags = [];

  if (cells.r[cell] && cells.haven[cell]) tags.push("estuary");
  else if (cells.haven[cell] && features[cells.f[cell]].cells === 1) tags.push("island,district");
  else if (burg.port) tags.push("coast");
  else if (cells.conf[cell]) tags.push("confluence");
  else if (cells.r[cell]) tags.push("river");
  else if (pop < 200 && each(4)(cell)) tags.push("pond");

  const connectivityRate = getConnectivityRate(world, cell);
  tags.push(connectivityRate > 1 ? "highway" : connectivityRate === 1 ? "dead end" : "isolated");

  const biome = cells.biomeCode[cell];
  const { biomesData } = world;
  const arableHere = isArableBiome(biomesData, biome) || (cells.r[cell] && isNomadicBiome(biomesData, biome));
  if (!arableHere) tags.push("uncultivated");
  else if (each(6)(cell)) tags.push("farmland");

  const temp = grid.cells.temp[cells.g[cell]];
  if (temp <= 0 || temp > 28 || (temp > 25 && each(3)(cell))) tags.push("no orchards");

  if (!burg.plaza) tags.push("no square");
  if (burg.walls) tags.push("palisade");

  if (pop < 100) tags.push("sparse");
  else if (pop > 300) tags.push("dense");

  const width = (() => {
    if (pop > 1500) return 1600;
    if (pop > 1000) return 1400;
    if (pop > 500) return 1000;
    if (pop > 200) return 800;
    if (pop > 100) return 600;
    return 400;
  })();
  const height = rn(width / 2.05);

  const style = (() => {
    if (isDesertBiome(biomesData, biome)) return "sand";
    if (temp <= 5 || isColdBiome(biomesData, biome) || isSnowBiome(biomesData, biome)) return "snow";
    return "default";
  })();

  const url = new URL("https://watabou.github.io/village-generator/");
  url.search = new URLSearchParams({
    pop: pop.toString(),
    name: burg.name || "",
    seed: burgSeed,
    width: width.toString(),
    height: height.toString(),
    style,
    tags: tags.join(",")
  }).toString();

  const link = url.toString();
  return { link, preview: `${link}&preview=1` };
}

function createWatabouDwellingLinks(world: WorldContext, burg: Burg) {
  const { seed, populationRate, urbanization } = world;
  const burgSeed = seed + String(burg.i).padStart(4, "0");
  const pop = rn(burg.population! * populationRate * urbanization);

  const tags = (() => {
    if (pop > 200) return ["large", "tall"];
    if (pop > 100) return ["large"];
    if (pop > 50) return ["tall"];
    if (pop > 20) return ["low"];
    return ["small"];
  })();

  const url = new URL("https://watabou.github.io/dwellings/");
  url.search = new URLSearchParams({
    pop: pop.toString(),
    name: "",
    seed: burgSeed,
    tags: tags.join(",")
  }).toString();

  const link = url.toString();
  return { link, preview: `${link}&preview=1` };
}
