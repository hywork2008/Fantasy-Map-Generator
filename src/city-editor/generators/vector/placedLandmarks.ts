import { historicLandmarkPrototypes } from "@/city-editor/assets/catalog";
import { validateLandmarks } from "@/city-editor/generators/landmarks";
import { showCastleAssets } from "@/city-editor/generators/vector/showCastles";
import type { CityDocument, LandmarkAsset } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** The asset limits of the landmark tool: the mesh editor's normalised art is read up to 100 kB. */
const ASSET_LIMIT = 64;
const INSTANCE_LIMIT = 256;
const SVG_LIMIT = 100_000;

export const landmarkAssetKey = (asset: Pick<LandmarkAsset, "id" | "revision">) => `${asset.id}@${asset.revision}`;

/** The mesh editor's asset checks (`validateLandmarks`): geometry, a required entrance, safe static art. */
export function landmarkAssetErrors(asset: LandmarkAsset): string[] {
  try {
    const errors = validateLandmarks({
      version: 3,
      landmarkAssets: [asset],
      landmarks: [],
      featureGroups: []
    } as unknown as CityDocument);
    if (typeof asset.renderSvg === "string" && asset.renderSvg.length > SVG_LIMIT) errors.push("landmark-svg-size");
    return errors;
  } catch {
    return ["landmark-asset"];
  }
}

/** Assets offered by the landmark tool: those loaded into the document, then the bundled schematic studies and the
 * show castles. */
export function vectorLandmarkAssets(doc: Readonly<VectorCityDocument>): LandmarkAsset[] {
  const loaded = doc.environment?.placedLandmarks?.assets ?? [],
    keys = new Set(loaded.map(landmarkAssetKey));
  return [
    ...loaded,
    ...[...historicLandmarkPrototypes, ...showCastleAssets()].filter(a => !keys.has(landmarkAssetKey(a)))
  ];
}

export function vectorLandmarkAsset(doc: Readonly<VectorCityDocument>, key: string): LandmarkAsset | undefined {
  return vectorLandmarkAssets(doc).find(a => landmarkAssetKey(a) === key);
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function validateVectorPlacedLandmarks(doc: VectorCityDocument): string[] {
  const placed = doc.environment?.placedLandmarks;
  if (placed === undefined) return [];
  if (
    !record(placed) ||
    Object.keys(placed).some(k => !["assets", "instances"].includes(k)) ||
    !Array.isArray(placed.assets) ||
    placed.assets.length > ASSET_LIMIT ||
    !record(placed.instances) ||
    Object.keys(placed.instances).length > INSTANCE_LIMIT
  )
    return ["placed-landmarks"];
  const errors: string[] = [],
    assets = new Map<string, LandmarkAsset>();
  for (const asset of placed.assets) {
    if (!record(asset) || landmarkAssetErrors(asset).length) {
      errors.push("placed-landmarks:asset");
      continue;
    }
    const key = landmarkAssetKey(asset);
    if (assets.has(key)) errors.push(`placed-landmarks:asset:${key}`);
    assets.set(key, asset);
  }
  for (const [id, instance] of Object.entries(placed.instances)) {
    const p = doc.placements[id],
      asset = record(instance) ? assets.get(`${instance.assetId}@${instance.assetRevision}`) : undefined;
    if (
      !record(instance) ||
      Object.keys(instance).some(
        k => !["placementId", "assetId", "assetRevision", "rotation", "scale", "accessPathIds"].includes(k)
      ) ||
      instance.placementId !== id ||
      !p ||
      p.display?.kind !== "landmark" ||
      !asset ||
      !Number.isFinite(instance.rotation) ||
      !Number.isFinite(instance.scale) ||
      instance.scale <= 0 ||
      instance.scale > 10 ||
      (asset.bvModel && instance.scale !== 1) ||
      !Array.isArray(instance.accessPathIds) ||
      instance.accessPathIds.length > 16 ||
      instance.accessPathIds.some(path => typeof path !== "string" || doc.paths[path]?.role !== "road")
    )
      errors.push(`placed-landmark:${id}`);
  }
  return errors;
}
