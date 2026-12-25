import { nestedNumberListSignature } from "./hashing";
import { routesSignature } from "./mapRecordSignatures";
import type { SignatureContext } from "./signatureContext";
import { pathDashStyleSignature, pathPaintStyleSignature } from "./styleSignatures";

/** Cell outlines, borders and routes. */
export function addLineLayerKeys(context: SignatureContext): void {
  const { worldContext, styles, scope, geometry, landGeometry, states, provinces, setIfActive } = context;
  const { pack, mapId } = worldContext;
  setIfActive("cells", "toggleCells", ["map.topology"], () => geometry());
  setIfActive(
    "grid",
    "toggleGrid",
    ["map.topology"],
    () => `${geometry()}|${nestedNumberListSignature(pack.cells?.c)}`
  );
  setIfActive(
    "borders",
    "toggleBorders",
    ["map.topology", "map.politics", "presentation.styles"],
    () =>
      `${landGeometry()}|${states()}|${provinces()}|${nestedNumberListSignature(pack.cells?.c)}|${pathDashStyleSignature(styles.pathDashStyles, ["stateBorders", "provinceBorders"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["stateBorders", "provinceBorders"])}`
  );
  setIfActive(
    "routes",
    "toggleRoutes",
    ["map.networks", "presentation.styles"],
    () =>
      `${mapId}|${scope}|${routesSignature(pack.routes)}|${pathDashStyleSignature(styles.pathDashStyles, ["roads", "trails", "searoutes", "railways"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["roads", "trails", "searoutes", "railways"])}`
  );
}
