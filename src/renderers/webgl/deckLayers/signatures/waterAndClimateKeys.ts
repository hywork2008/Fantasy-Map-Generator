import { simulationContext } from "@/context/simulationContext";
import { precipitationDisplaySignature } from "@/generators/precipitationDisplay";
import { riverDrawZoom } from "@/utils/riverShape";
import { numberListSignature, pointListSignature } from "./hashing";
import { featuresSignature, iceSignature, riversSignature, routesSignature } from "./mapRecordSignatures";
import type { SignatureContext } from "./signatureContext";
import { colorSignature, paintSignature } from "./styleSignatures";

/** Water, ice, rain and wind. */
export function addWaterAndClimateKeys(context: SignatureContext): void {
  const { worldContext, viewContext, activeLayers, styles, scope, geometry, gridGeometry, gridHeights, setIfActive } =
    context;
  const { pack, grid, mapId } = worldContext;
  if (activeLayers.togglePrecipitation) {
    const rainSignature = precipitationDisplaySignature(worldContext);
    setIfActive(
      "precipitation",
      "togglePrecipitation",
      ["map.topology", "map.physical", "simulation.cells", "presentation.styles"],
      () =>
        `${gridGeometry()}|centers:${pointListSignature(grid.points)}|${gridHeights()}|${numberListSignature(grid.cells?.prec)}|${colorSignature(styles.precipitationPaint.color)}|density:${styles.precipitationDensityCells}|rain:${rainSignature}`,
      `density:${styles.precipitationDensityCells}|rain:${rainSignature}`
    );
  }
  setIfActive(
    "lakes",
    "toggleLakes",
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${geometry()}|${featuresSignature(pack.features, "lake")}|${paintSignature(styles.lakePaint)}`
  );
  setIfActive(
    "lakes-outlines",
    "toggleLakes",
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${geometry()}|${featuresSignature(pack.features, "lake")}|${paintSignature(styles.lakePaint)}`
  );
  setIfActive(
    "lava-flows",
    "toggleLakes",
    ["map.topology", "map.physical", "presentation.styles"],
    () =>
      `${geometry()}|${riversSignature(pack.lavaFlows)}|${colorSignature(styles.lakePaint.lava?.fill ?? styles.lakePaint.freshwater.fill)}`
  );
  setIfActive(
    "ice",
    "toggleIce",
    ["map.physical", "presentation.styles"],
    () => `${scope}|${iceSignature(pack.ice)}|${paintSignature({ ice: styles.icePaint })}`
  );
  setIfActive(
    "rivers",
    "toggleRivers",
    ["map.networks", "presentation.styles"],
    () =>
      `${mapId}|${scope}|${riversSignature(pack.rivers)}|${colorSignature(styles.riverPaint.color)}|zoom:${riverDrawZoom(viewContext.scale)}`,
    `zoom:${riverDrawZoom(viewContext.scale)}`
  );
  // Geometry/phase only, matching buildSeaCurrentCellPolygons — color is time-driven and
  // recomputed every animation frame in buildSeaCurrentLayers, never part of this signature.
  setIfActive(
    "seaCurrents",
    "toggleSeaCurrents",
    ["map.topology", "map.networks"],
    () => `${mapId}|${scope}|${geometry()}|${routesSignature(pack.routes)}`
  );
  setIfActive(
    "oceanCurrents",
    "toggleOceanCurrents",
    ["map.topology", "map.physical"],
    () =>
      `${mapId}|${scope}|${gridGeometry()}|${numberListSignature(grid.cells?.currentAngle)}|${numberListSignature(grid.cells?.currentSpeed)}|${numberListSignature(grid.cells?.waterTemp)}`
  );
  // Runtime-derived from options.winds + terrain; the simulation month selects the field.
  setIfActive(
    "winds",
    "toggleWinds",
    ["map.topology", "map.physical", "simulation.cells"],
    () => `${mapId}|${scope}|${gridGeometry()}|${numberListSignature(grid.cells?.h)}`,
    `${JSON.stringify(worldContext.options?.winds)}|${worldContext.options?.axialTilt}|m${simulationContext.currentMonth}`
  );
}
