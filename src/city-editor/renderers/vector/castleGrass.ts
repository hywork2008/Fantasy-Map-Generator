import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { CASTLE_POSTERN_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { castleWithin, roundedOffsetRing } from "@/city-editor/generators/vector/generation/castleRings";
import { unpinched } from "@/city-editor/generators/vector/generation/forest";
import { townSiteLand } from "@/city-editor/generators/vector/generation/villageMoatLand";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** The open ground kept round a castle reaches this far out; the street blocks take what is theirs. */
export const CASTLE_GREEN_METERS = 40;
/** What nothing else covers this near the way from the postern is its verge. */
const VERGE_METERS = 8;
const MIN_PIECE_M2 = 2;

/** The castles' own ground and the open ground round it. */
export const castleGreens = (castles: readonly VectorPolygon[]): VectorPolygon[] =>
  castles.map(c => ({ outer: roundedOffsetRing(c.outer, CASTLE_GREEN_METERS), holes: [] }));

const widened = (path: VectorPath): VectorPolygon =>
  pathSurface({
    ...path,
    width: {
      ...path.width,
      leftMeters: path.width.leftMeters + VERGE_METERS,
      rightMeters: path.width.rightMeters + VERGE_METERS
    }
  });

function boxOf({ outer }: VectorPolygon) {
  const xs = outer.map(p => p[0]),
    ys = outer.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Those of `regions` that may meet one of `others`, by their boxes. */
function near(regions: readonly VectorPolygon[], others: readonly VectorPolygon[]): VectorPolygon[] {
  const boxes = others.map(boxOf);
  return regions.filter(r => {
    const [x0, y0, x1, y1] = boxOf(r);
    return boxes.some(b => x0 <= b[2] && x1 >= b[0] && y0 <= b[3] && y1 >= b[1]);
  });
}

const made = new WeakMap<object, VectorPolygon[]>();

/**
 * The grass that carries the ground before the town wall on to the castle: the open ground round it within the town, and
 * the verges of the way from its postern. Worked out as it is drawn, so that saved cities have it too.
 */
export function castleGrass(doc: Readonly<VectorCityDocument>): VectorPolygon[] {
  const known = made.get(doc);
  if (known) return known;
  const castles = Object.values(doc.environment?.features ?? {}).filter(f => f.kind === "castle"),
    postern = doc.paths[CASTLE_POSTERN_ID];
  let grass: VectorPolygon[] = [];
  if (castles.length && doc.site)
    try {
      const greens = castleGreens(castles.map(f => f.boundary)),
        verges = postern ? [widened(postern)] : [],
        precincts = new Set(castles.map(f => f.boundary)),
        town = near([...townSiteLand(doc), ...(doc.urban?.domain ?? [])], greens),
        ground = [...regionBoolean(greens, town, "intersection", false), ...verges],
        used = near(
          [
            ...(doc.generation?.blocks ?? []),
            ...allVectorWater(doc),
            // Of a castle its walls count, not the wider ground reserved for it.
            ...featureReservations(doc).filter(r => !precincts.has(r)),
            ...castles.map(castleWithin),
            ...Object.values(doc.placements).map(p => p.site),
            ...Object.values(doc.paths)
              .filter(p => p.role !== "river")
              .map(p => pathSurface(p)),
            ...(doc.environment?.landUse?.zones ?? []).flatMap(z => z.regions)
          ],
          ground
        );
      grass = regionBoolean(ground, used, "difference", false)
        .flatMap(unpinched)
        .filter(
          r =>
            regionArea(r) >= MIN_PIECE_M2 && simpleContour(r.outer, true) && r.holes.every(h => simpleContour(h, true))
        );
    } catch {
      // The plain turf of the base ground shows instead.
    }
  made.set(doc, grass);
  return grass;
}
