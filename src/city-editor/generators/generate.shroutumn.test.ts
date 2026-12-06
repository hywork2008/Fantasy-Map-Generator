import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import shroutumn from "@/city-editor/data/fixtures/shroutumn-20261003.json";
import { renderStandaloneCitySvg } from "@/city-editor/renderers/standaloneSvg";
import { cityEditorDocument, cityEditorSettings } from "@/city-editor/services/analysis/housingReport";
import { parseDocument } from "@/city-editor/services/io/documentCodec";
import { parseIncomingPayload } from "@/city-editor/services/io/incomingCity";
import { buildBlockFabric } from "./blockInfill";
import { HOUSING_FIT_TOLERANCE } from "./fitImportedHousing";
import { generateCityOnDocument } from "./generation/generateCity";
import { polygonArea } from "./geom";
import { FabricCache } from "./localInfill";
import { facePoints, validate } from "./mesh";

// Pre-waterfront fixture: exported before FMG settled ports on their water
// (src/services/waterfrontSettlement.ts); City Editor no longer pulls the
// water to the town. Re-export from FMG to re-enable.
describe.skip("Shroutumn FMG dwelling density", () => {
  it("fits 723 dwellings within the housing allowance and preserves their visible coverage", () => {
    const share = parseIncomingPayload(JSON.stringify(shroutumn))!;
    expect(share.descriptor?.burg.dwellings).toBe(723);
    const input = cityEditorDocument(share);
    const city = generateCityOnDocument(input, cityEditorSettings(share), share.seed)!;
    expect(city).not.toBeNull();
    expect(validate(city)).toEqual([]);
    expect(city.frame).toEqual(input.frame);
    const fabric = buildBlockFabric(city, new FabricCache());
    const houses = fabric.buildings.filter(
      lot => !lot.landmark && (!lot.role || lot.role === "main") && (!lot.uses || lot.uses.includes("residential"))
    );
    expect(houses.length).toBeGreaterThanOrEqual(Math.ceil(723 * (1 - HOUSING_FIT_TOLERANCE)));
    expect(houses.length).toBeLessThanOrEqual(Math.floor(723 * (1 + HOUSING_FIT_TOLERANCE)));
    const inhabited = new Set(houses.map(lot => lot.faceId));
    const districts = city.fabric!.districts.filter(district => district.faceIds.some(id => inhabited.has(id)));
    expect(districts.every(district => district.parameters.occupancy > 0 && district.parameters.occupancy <= 1)).toBe(
      true
    );
    const residentialArea = Object.values(city.mesh.faces)
      .filter(face => inhabited.has(face.id))
      .reduce((sum, face) => sum + Math.abs(polygonArea(facePoints(city.mesh, face))), 0);
    const coveredArea = houses.reduce((sum, lot) => sum + Math.abs(polygonArea(lot.polygon)), 0);
    // Occupancy fitting preserves metre-scale houses rather than shrinking
    // buildings to force a fixed fraction of the entire district area.
    expect(coveredArea / houses.length).toBeGreaterThan(20);
    expect(coveredArea).toBeLessThan(residentialArea);
    const svg = renderStandaloneCitySvg(city);
    expect(svg.querySelectorAll(".ce-buildings > .ce-building:not(.ce-building--landmark)")).toHaveLength(
      fabric.buildings.filter(lot => !lot.landmark).length
    );
    expect(Number(svg.getAttribute("data-core-buildings"))).toBe(
      fabric.buildings.filter(lot => city.mesh.faces[lot.faceId].properties.settlement === "core").length
    );
    expect(svg.querySelectorAll(".ce-pier").length).toBeGreaterThan(0);
    expect(svg.querySelectorAll(".ce-ship").length).toBeGreaterThan(0);
    const reopened = parseDocument(JSON.stringify(city))!;
    expect(reopened).not.toBeNull();
    expect(buildBlockFabric(reopened, new FabricCache()).buildings).toEqual(fabric.buildings);
    if (process.env.CE_SHROUTUMN_EXPORT) writeFileSync(process.env.CE_SHROUTUMN_EXPORT, svg.outerHTML);
    if (process.env.CE_SHROUTUMN_REPORT) {
      writeFileSync(
        process.env.CE_SHROUTUMN_REPORT,
        JSON.stringify({
          dwellings: 723,
          houses: houses.length,
          housingCoverage: coveredArea / residentialArea,
          piers: svg.querySelectorAll(".ce-pier").length,
          ships: svg.querySelectorAll(".ce-ship").length
        })
      );
    }
  });
});
