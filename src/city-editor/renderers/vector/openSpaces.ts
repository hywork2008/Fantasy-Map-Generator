import { TREE_SPECIES, type TreeSpecies, treeLodProfile } from "@/buildings/landscape/trees";
import { parkCrownRadius } from "@/city-editor/generators/forestStand";
import { treeSpeciesForClimate } from "@/city-editor/generators/landscapeTreeSpecies";
import { vectorLandscapeClimate } from "@/city-editor/generators/vector/generation/forest";
import { collectOpenSpacePlan, type OpenSpacePlan } from "@/city-editor/renderers/openSpaceSites";
import type { CemeteryPlan } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";

/**
 * Park trees (P2d-1, drawn with the open spaces since P2d-8): the mesh editor's park planting (`garden_parkland`) adapted to the town's
 * climate, at the canopy's saved centre and radius, the species' height and a turn from its position.
 */
function vectorParkTrees(doc: VectorCityDocument): VectorLandscapeTree[] {
  const parks = doc.urban?.parks ?? [];
  if (!parks.length) return [];
  const climate = { ...vectorLandscapeClimate(doc), seed: doc.recipe.seed };
  return parks.flatMap(park =>
    park.trees.flatMap((t, i): VectorLandscapeTree[] => {
      const species = treeSpeciesForClimate("garden_parkland", climate, t.center);
      if (!species) return [];
      return [
        {
          id: `urban:park:${park.id}:tree:${i}`,
          ownerId: `urban:park:${park.id}`,
          point: t.center,
          radiusMeters: parkCrownRadius(species, t.radius),
          heightMeters: treeLodProfile(species)?.heightMeters ?? 10,
          angleRadians:
            (((t.center[0] * 12.9898 + t.center[1] * 78.233) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
          species
        }
      ];
    })
  );
}

/**
 * The cemeteries as the mesh editor's open-space plan (P2d-5): graves and ledgers on its plots, chapels, cottages,
 * ossuaries and boundary walls, and churchyard trees adapted to the town's climate. Only the models: the ground
 * and paths stay the 2D surfaces.
 */
export function vectorOpenSpaces(doc: VectorCityDocument): OpenSpacePlan | undefined {
  const cemeteries = doc.environment?.landscape?.cemeteries ?? [],
    // Park trees join the open spaces (P2d-8), as in the mesh editor, for its camera tree LOD and seasons.
    parkTrees = vectorParkTrees(doc).map(t => ({
      model: t.species,
      point: t.point,
      radius: t.radiusMeters,
      angle: t.angleRadians
    }));
  if (!cemeteries.length && !parkTrees.length) return undefined;
  const plan = collectOpenSpacePlan(
      [],
      cemeteries.map(c => ({ ...c, faceId: c.id }) as unknown as CemeteryPlan)
    ),
    climate = { ...vectorLandscapeClimate(doc), seed: doc.recipe.seed },
    trees = new Set<string>(TREE_SPECIES);
  const sites = plan.sites.flatMap(site => {
    if (!trees.has(site.model)) return [site];
    const model = treeSpeciesForClimate(site.model as TreeSpecies, climate, site.point);
    return model ? [{ ...site, model }] : [];
  });
  sites.push(...parkTrees);
  return sites.length ? { sites, surfaces: [] } : undefined;
}
