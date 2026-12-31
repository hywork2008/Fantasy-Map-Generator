import { closeCorridor } from "@/city-editor/generators/generation/skeleton/vector";
import { azimuthToVec, sideOfPolyline } from "@/city-editor/generators/geom";
import { smoothCourse } from "@/city-editor/generators/vector/generation/curvedRivers";
import { simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorSegment } from "@/city-editor/types/vector/document";
import { copy, filletCourse, importedPath, offsetLine, surfaceHolds, trimToWindow, withoutRepeats } from "./courses";
import type { DescriptorInput } from "./fmgInput";

/** Points along a line at `count` even shares of its length. */
function resampled(line: Point[], count: number): Point[] {
  const lengths = [0];
  for (let i = 1; i < line.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = lengths.at(-1)!;
  return Array.from({ length: count }, (_, k) => {
    const at = (total * k) / Math.max(1, count - 1);
    let i = 1;
    while (i < line.length - 1 && lengths[i] < at) i++;
    const span = lengths[i] - lengths[i - 1] || 1,
      t = Math.min(1, Math.max(0, (at - lengths[i - 1]) / span));
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  });
}

/**
 * The course of a surveyed river as its water runs: the middle of its two banks, the outline's stretches between the
 * ends FMG cut it off at (`artificialCaps`), or between one such end and the river's own end (its source or mouth).
 * FMG's course points are its cells' centres, and a river with no crossing in the town ran from them, up to hundreds
 * of metres off its water (docs/analytics/ce-meshless-fmg-20261205.md E, the user's decision 2026-12-05). Undefined
 * when the outline has no such ends (water wholly in the window) or more than two. Runs the way `along` runs.
 */
function surveyedCourse(
  surveyed: {
    rings: readonly (readonly (readonly number[])[])[];
    artificialCaps?: readonly (readonly [number, number])[];
  },
  along: Point[]
): Point[] | undefined {
  const ring = surveyed.rings[0].map(copy),
    n = ring.length,
    caps = (surveyed.artificialCaps ?? [])
      .filter(c => c[0] === 0)
      .map(c => c[1])
      .sort((a, b) => a - b),
    at = (i: number) => ring[((i % n) + n) % n];
  if (n < 6 || !caps.length || caps.length > 2) return undefined;
  let left: Point[], right: Point[];
  if (caps.length === 2) {
    const [a, b] = caps;
    left = Array.from({ length: b - a }, (_, k) => at(a + 1 + k));
    right = Array.from({ length: n - (b - a) }, (_, k) => at(a - k));
  } else {
    // One cut end: the banks meet at the river's own end, halfway round the outline from the cut.
    const cut = caps[0],
      half = Math.floor(n / 2);
    left = Array.from({ length: half }, (_, k) => at(cut + 1 + k));
    right = Array.from({ length: n - half }, (_, k) => at(cut - k));
  }
  if (left.length < 2 || right.length < 2) return undefined;
  const count = Math.max(left.length, right.length),
    l = resampled(left, count),
    r = resampled(right, count),
    course = withoutRepeats(l.map((p, i): Point => [(p[0] + r[i][0]) / 2, (p[1] + r[i][1]) / 2])).points;
  if (course.length < 2) return undefined;
  const d = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  return d(course[0], along[0]) + d(course.at(-1)!, along.at(-1)!) >
    d(course[0], along.at(-1)!) + d(course.at(-1)!, along[0])
    ? course.reverse()
    : course;
}

/** The river pieces FMG's certified crossings stand on. */
export function layCrossedRivers({ doc, d, fixed, witnesses }: DescriptorInput) {
  for (const crossing of fixed?.crossings ?? []) {
    const id = `fmg-river:${crossing.riverId}:${crossing.geometryVersion}`,
      controls = crossing.witness.controls,
      existing = doc.paths[id],
      existingSegments = existing?.source.kind === "curve" ? existing.source.segments : [];
    const piece = (segmentId: string): VectorSegment =>
      crossing.witness.kind === "cubic"
        ? {
            id: segmentId,
            kind: "cubic",
            from: copy(controls[0]),
            control1: copy(controls[1]),
            control2: copy(controls[2]),
            to: copy(controls[3])
          }
        : { id: segmentId, kind: "line", from: copy(controls[0]), to: copy(controls[1]) };
    const river = d.rivers.find(r => r.riverId === crossing.riverId);
    if (!river) throw new Error("fixed-input-invalid");
    const width = river.widthMeters,
      same = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6,
      shape = (segment: VectorSegment) => JSON.stringify({ ...segment, id: "" }),
      shared = existingSegments.find(s => shape(s) === shape(piece("")));
    // Two crossings near a joint of the river each carry one of the two pieces that meet there: the river is both
    // pieces, one after the other. Pieces that neither repeat nor join are a conflict.
    let segmentId = shared?.id ?? `witness:${crossing.geometryVersion}`,
      segments = shared ? existingSegments : [piece(segmentId)];
    if (existing && !shared) {
      segmentId = `witness:${crossing.geometryVersion}:${existingSegments.length}`;
      const added = piece(segmentId);
      if (same(existingSegments.at(-1)!.to, added.from)) segments = [...existingSegments, added];
      else if (same(added.to, existingSegments[0].from)) segments = [added, ...existingSegments];
      else throw new Error("fixed-witness-conflict");
    }
    doc.paths[id] = {
      id,
      role: "river",
      revision: 0,
      origin: "imported",
      editPolicy: "fixed",
      source: { kind: "curve", closed: false, segments },
      width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
    };
    witnesses.set(String(crossing.id), { pathId: id, segmentId, t: crossing.witness.parameter });
  }
}

/** The other rivers, and the water of all. */
export function layRivers({ doc, d, fixed, site }: DescriptorInput, options: { curvedRivers?: boolean }) {
  for (const river of d.rivers) {
    const surveyed = fixed?.rivers.find(r => r.id === river.riverId),
      witnessPaths = Object.keys(doc.paths).filter(id => id.startsWith(`fmg-river:${river.riverId}:`));
    if (witnessPaths.length) {
      for (const id of witnessPaths) {
        if (!surveyed?.rings.length) throw new Error("fixed-water-missing");
        site.water.push({
          id: `water:${id}`,
          riverPathId: id,
          polygons: [{ outer: surveyed.rings[0].map(copy), holes: surveyed.rings.slice(1).map(r => r.map(copy)) }]
        });
      }
    } else
      for (let i = 0; i < river.segments.length; i++) {
        const drawn = withoutRepeats(river.segments[i].points, river.segments[i].widthsMeters),
          // A river in one course takes the course of its surveyed water.
          ownCourse =
            surveyed?.rings.length && river.segments.length === 1 && drawn.points.length >= 2
              ? surveyedCourse(surveyed, drawn.points)
              : undefined,
          course = ownCourse ? { points: ownCourse, widths: ownCourse.map(() => river.widthMeters) } : drawn;
        if (course.points.length < 2) continue;
        const trimmed = trimToWindow(course.points, course.widths, doc.frame.extentMeters / 2),
          smoothed =
            options.curvedRivers && !surveyed?.rings.length
              ? smoothCourse(trimmed.points, trimmed.widthsMeters)
              : { points: trimmed.points, widths: trimmed.widthsMeters },
          segment = { points: smoothed.points, widthsMeters: smoothed.widths },
          id = `fmg-river:${river.riverId}:segment:${i}`;
        doc.paths[id] = importedPath(id, "river", segment.points.map(copy), river.widthMeters);
        segment.widthsMeters.forEach((width, j) => {
          if (j > 0 && j < segment.points.length - 1)
            doc.paths[id].width.stations.push({
              anchor: { pathId: id, segmentId: `segment:${j}`, t: 0 },
              leftMeters: width / 2,
              rightMeters: width / 2
            });
        });
        // A drawn course can bend tighter than its own width, which folds the channel's banks. Such a course is
        // eased until its banks stay apart (an unsurveyed river, or the middle of surveyed banks; surveyed banks are
        // kept as given).
        if (!surveyed?.rings.length || ownCourse)
          for (const tolerance of [0, 2, 5, 10, 20]) {
            try {
              pathSurface(doc.paths[id]);
              break;
            } catch {
              const eased = simplifyFreehand(segment.points.map(copy), tolerance || 1);
              doc.paths[id] = importedPath(
                id,
                "river",
                eased.length >= 2 ? eased : segment.points.map(copy),
                Math.max(river.widthMeters, ...segment.widthsMeters)
              );
            }
          }
        // A bend still too tight for a wide river is rounded on an arc of its half width; where its legs are too
        // short for that, the channel narrows to what the arc holds rather than the town not being drawn. A surveyed
        // river keeps its surveyed water; only its centreline is rounded.
        if (!surfaceHolds(doc.paths[id])) {
          const width = Math.max(river.widthMeters, ...segment.widthsMeters),
            rounded = filletCourse(segment.points, width * 0.55);
          // Surveyed water is drawn from its rings, so its centreline band may narrow further than a drawn one.
          for (const scale of surveyed?.rings.length ? [1, 0.5, 0.25, 0.1, 0.05] : [1, 0.75, 0.5, 0.35, 0.25]) {
            const narrowed = importedPath(id, "river", rounded, width * scale);
            if (!surfaceHolds(narrowed)) continue;
            doc.paths[id] = narrowed;
            break;
          }
        }
        if (surveyed?.rings.length)
          site.water.push({
            id: `water:${id}`,
            riverPathId: id,
            polygons: [{ outer: surveyed.rings[0].map(copy), holes: surveyed.rings.slice(1).map(r => r.map(copy)) }]
          });
        else if (river.leftBankSegments[i]?.length && river.rightBankSegments[i]?.length)
          site.water.push({
            id: `water:${id}`,
            riverPathId: id,
            polygons: [
              {
                outer: [...river.leftBankSegments[i].map(copy), ...river.rightBankSegments[i].map(copy).reverse()],
                holes: []
              }
            ]
          });
      }
  }
}

/** The rivers that show only a bank in the window. */
export function layBankRivers({ doc, d, fixed, site }: DescriptorInput) {
  // A kilometre-wide river can show only its town-side bank in the window, its centreline lying beyond it (FMG clips
  // the course away): its water is its surveyed water, else drawn from that bank as the mesh editor draws it
  // (`buildChannels`). Its path runs half the river's width beyond the bank, so the river port has its river.
  for (const river of d.rivers) {
    if (
      river.snappedToBank ||
      river.segments.some(s => s.points.length >= 2) ||
      Object.keys(doc.paths).some(id => id.startsWith(`fmg-river:${river.riverId}:`))
    )
      continue;
    const surveyed = fixed?.rivers.find(r => r.id === river.riverId && r.rings.length);
    const banks = [...river.leftBankSegments, ...river.rightBankSegments]
      .map(line => withoutRepeats(line.map(copy)).points)
      .filter(line => line.length >= 2);
    for (const [k, bank] of banks.entries()) {
      // The water lies on the bank's far side from the town.
      const side = Math.sign(sideOfPolyline([0, 0], bank)) || (river.cityBank === "left" ? 1 : -1),
        id = `fmg-river:${river.riverId}:bank:${k}`;
      // Its water is drawn from the polygon. Moved a kilometre off a bending bank, the course would loop on itself:
      // where it does, the course runs along the bank's chord instead.
      const course = offsetLine(bank, (-side * river.widthMeters) / 2),
        chord = offsetLine([bank[0], bank.at(-1)!], (-side * river.widthMeters) / 2),
        path = importedPath(id, "river", course, river.widthMeters);
      doc.paths[id] = surfaceHolds(path) ? path : importedPath(id, "river", chord, river.widthMeters);
      site.water.push({
        id: `water:${id}`,
        riverPathId: id,
        // Surveyed water is the river's own; else the band from the bank across the river's width.
        polygons: [
          surveyed
            ? { outer: surveyed.rings[0].map(copy), holes: surveyed.rings.slice(1).map(r => r.map(copy)) }
            : { outer: [...bank, ...offsetLine(bank, -side * river.widthMeters).reverse()], holes: [] }
        ]
      });
    }
  }
}

/** Lakes, the sea and the obstacles. */
export function layStandingWater({ doc, d, fixed, site }: DescriptorInput) {
  for (const obstacle of fixed?.obstacles ?? [])
    site.water.push({
      id: `fmg-water:${obstacle.id}`,
      polygons: [{ outer: obstacle.rings[0].map(copy), holes: obstacle.rings.slice(1).map(r => r.map(copy)) }]
    });
  for (const [i, feature] of (d.regionalSurface?.features ?? []).entries())
    if (feature.kind === "water")
      site.water.push({ id: `fmg-regional-water:${i}`, polygons: [{ outer: feature.ring.map(copy), holes: [] }] });
  if (d.waterbody && !site.water.some(w => !w.riverPathId)) {
    for (const [i, line] of d.waterbody.shoreline.entries()) {
      // As the mesh skeleton does: a shoreline reaching past the window closes on a square around it instead,
      // or the closing walk along the window crosses the shoreline.
      // FMG repeats a shoreline vertex where two of its segments meet; a repeated point is not an edge.
      const shore = line.map(copy).filter((p, j, all) => !j || p[0] !== all[j - 1][0] || p[1] !== all[j - 1][1]),
        polygon = closeCorridor(
          shore,
          azimuthToVec(d.waterbody.shoreAzimuthDeg),
          Math.max(doc.frame.extentMeters / 2, ...shore.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) + 1
        );
      if (!polygon) throw new Error("coastal-coverage-missing");
      site.water.push({ id: `fmg-coast:${i}`, polygons: [{ outer: polygon, holes: [] }] });
    }
    // A port whose shore lies beyond the window (a lake port kilometres from its drawn shore) has no coast here, as
    // in the mesh editor (`extractCoast`): FMG's waterfront check reports it; City Editor does not invent one.
    if (d.waterbody.shoreline.some(line => line.length >= 2) && !site.water.some(w => !w.riverPathId))
      throw new Error("coastal-coverage-missing");
  }
}
