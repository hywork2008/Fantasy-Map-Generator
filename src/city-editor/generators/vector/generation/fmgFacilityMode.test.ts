import { describe, expect, it } from "vitest";
import altahar from "@/city-editor/data/fixtures/altahar-tannery-lane-beyond-houses-20261205.json";
import brorough from "@/city-editor/data/fixtures/brorough-workshop-at-street-end-20261205.json";
import certe from "@/city-editor/data/fixtures/certe-smithy-lane-unrecorded-20261205.json";
import felheimsey from "@/city-editor/data/fixtures/felheimsey-pinched-block-20261205.json";
import { fabricLine } from "@/city-editor/generators/vector/fabric/lines";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import { generateVectorSkeleton } from "./pipeline";
import { generateVectorUrban } from "./urban";

/** The town CE builds for an FMG city handed over with population facilities (`facilityLayout: "population"`). */
function facilityTown(share: unknown) {
  const { source, task } = meshlessHandoffRequest(JSON.stringify(share), { facilityLayout: "population" });
  const skeleton = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true });
  return generateVectorUrban(skeleton.document, task.urban, undefined, { landUse: false });
}

/** Facility doors whose street or lane the fabric record no longer holds. */
function doorsOffRecord(doc: ReturnType<typeof facilityTown>): string[] {
  return Object.values(doc.placements).flatMap(p =>
    (p.building?.entrances ?? []).flatMap(e =>
      e.fabricLine !== undefined && !fabricLine(doc.fabric, e.fabricLine) ? [`${p.id}:${e.fabricLine}`] : []
    )
  );
}

describe("FMG cities in facility mode (ce:perf, docs/analytics/ce-meshless-fmg-20261205.md)", () => {
  it("keeps a village workshop clear of a street that ends square on its parcel's front", () => {
    // Brorough: the street's flat end, rounded to the centimetre in the record, stood 5 mm into the workshop's
    // parcel (dependency-protected-placement).
    const doc = facilityTown(brorough);
    expect(doc.urban?.report.placedFacilities).toBeGreaterThan(0);
    expect(doorsOffRecord(doc)).toEqual([]);
  });

  it("records the lane a tanners' yard opens onto beyond the houses", () => {
    // Altahar: the lane's district held no house and was left out of the record (dependency-protected-access).
    const doc = facilityTown(altahar);
    expect(doorsOffRecord(doc)).toEqual([]);
  });

  it("opens no workshop onto a lane of a street block the record cannot keep", () => {
    // Certe: the street block's outline broke when rounded to the centimetre, so its lanes were not recorded
    // (dependency-protected-access).
    const doc = facilityTown(certe);
    expect(doorsOffRecord(doc)).toEqual([]);
  });

  it("lays out a street block pinched to a neck by the reserved works as the pieces either side", () => {
    // Felheimsey: the town's one large block nearly touched itself (2 mm) beside the reserved works; no
    // simplification could round it to the centimetre, so the town had no street block and housed no one.
    const doc = facilityTown(felheimsey);
    expect(Object.keys(doc.fabric?.districts ?? {}).length).toBeGreaterThan(1);
    expect(doc.urban?.report.unplacedPopulation).toBe(0);
  });
});
