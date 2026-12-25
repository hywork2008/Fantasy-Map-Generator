import { max } from "d3";
import type { WorldContext } from "@/context/worldContext";
import type { Culture } from "@/types/models";

/** A culture a map may take; `odd` and `sort` are dropped when it is placed. */
export type CultureTemplate = Omit<Culture, "i">;

/** What the `sort` functions of the culture tables weigh a cell by. */
export type SiteScore = ReturnType<typeof createSiteScore>;

export function createSiteScore({ pack, grid }: WorldContext) {
  const cells = pack.cells,
    s = cells.s,
    sMax = max(s) as number,
    t = cells.t,
    h = cells.h,
    temp = grid.cells.temp;
  const n = (cell: number) => Math.ceil((s[cell] / sMax) * 3); // normalized cell score
  const td = (cell: number, goal: number) => {
    const d = Math.abs(temp[cells.g[cell]] - goal);
    return d ? d + 1 : 1;
  }; // temperature difference fee
  const bd = (cell: number, biomes: number[], fee = 4) => (biomes.includes(cells.biomeCode[cell]) ? 1 : fee); // biome difference fee
  const sf = (cell: number, fee = 4) =>
    cells.haven[cell] && pack.features[cells.f[cells.haven[cell]]].type !== "lake" ? 1 : fee; // not on sea coast fee

  return { n, td, bd, sf, s, t, h };
}
