import { seedVectorCivicCentre } from "@/city-editor/generators/vector/generation/civic";
import { fortifyVectorInput } from "@/city-editor/generators/vector/generation/fortress";
import { vectorInputFromDescriptor } from "@/city-editor/generators/vector/generation/input";
import { rerouteApproachesOnRelief } from "@/city-editor/generators/vector/generation/reliefRoutes";
import { windRoads } from "@/city-editor/generators/vector/generation/siteInput/windingRoads";
import { bridgeSyntheticCrossings } from "@/city-editor/generators/vector/generation/syntheticCrossings";
import { layVillageStreet, villageReachMeters } from "@/city-editor/generators/vector/generation/villagePlan";
import { settingsRelief } from "@/city-editor/generators/vector/relief";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { onFortBank } from "./descriptorSite";
import { type EditorSite, plainSite } from "./siteMaps";
import type { EditorTown } from "./town";

// A standalone town's relief comes from its settings; an FMG city keeps the map's heights (P8a). Approaches too
// steep for carts are then re-laid to wind up the slope (P8d).
function applyRelief(town: EditorTown, doc: VectorCityDocument, rerouteRoads: boolean) {
  const { settings, seed, frame } = town;
  if (settings.descriptor) return;
  const relief = settingsRelief(doc, settings, seed, frame.cityRadiusMeters);
  if (!relief) return;
  doc.environment = { ...(doc.environment ?? { features: {}, hidden: [] }), relief };
  if (rerouteRoads) rerouteApproachesOnRelief(doc, frame.cityRadiusMeters * 1.4);
}
/** A bastioned town on an FMG city or a synthesized coast or river (P9h-4), as on the plain site below. */
function fortifiedIfAsked(town: EditorTown, doc: VectorCityDocument) {
  const { settings, seed, village } = town;
  if (!settings.townFortification || village) return doc;
  const fortified = fortifyVectorInput(doc, settings, seed);
  if ("failure" in fortified) throw new Error(fortified.failure);
  return fortified.document;
}
/** An FMG village reached only by sea takes a street along its shore to lay its tofts on (`layVillageStreet`). */
function withVillageStreet(town: EditorTown, doc: VectorCityDocument) {
  const { settings, compound, villagePlan } = town;
  // A compound reached only by sea takes the same street as its axis (plan §4.2 (C) 3).
  if ((villagePlan || compound) && settings.population)
    layVillageStreet(doc, villageReachMeters(getUrbanDwellings(settings.population.targetPopulation)));
  return doc;
}
/** The input document on a site of this radius. `civicLand` false leaves the civic centre out, to measure the rest. */
export function buildSite(town: EditorTown, site: EditorSite, radius: number, civicLand = true): VectorCityDocument {
  const {
    settings,
    seed,
    frameScale,
    compound,
    village,
    input,
    period,
    burial,
    civicOptions,
    frame,
    native,
    patches,
    ownFrame,
    curvedRivers
  } = town;
  // A monastery's church is its worship and its graveyard lies in its outer court; a caravanserai's prayer is in its
  // han's court, a trading post's is its factor's: no civic centre at all, a fort's graveyard alone kept.
  const civicCentre = !compound || compound === "fort",
    { descriptor } = site;
  const civic = civicLand && !patches;
  let doc = descriptor
    ? // A synthesized site's roads run over its rivers; an FMG city's bring their certified crossings (P5a).
      settings.descriptor
      ? fortifiedIfAsked(town, withVillageStreet(town, onFortBank(town, vectorInputFromDescriptor(descriptor))))
      : // A bastioned town's routes cross the rivers where the fortress planner squared them (P9h-4).
        settings.townFortification && !village
        ? fortifiedIfAsked(town, vectorInputFromDescriptor(descriptor, { curvedRivers }))
        : bridgeSyntheticCrossings(vectorInputFromDescriptor(descriptor, { curvedRivers }))
    : plainSite(town, site, radius, civicLand);
  // A ring of water lies square to the road beside it, which stays straight.
  if (
    village &&
    !descriptor &&
    (settings.plotFabric === "jp-clustered-village" || settings.plotFabric === "jp-road-town")
  )
    windRoads(doc, seed);
  // A town generated wider than its map keeps the map its size gives and the map it is cut to (plan §10.2). One
  // whose range is its map is generated as it was, whatever its multiplier: the map cannot grow past the range.
  const { span } = site;
  if (span && span.range > span.town) {
    doc.frame.extentMeters = Math.max(doc.frame.extentMeters, span.range);
    doc.frame.townExtentMeters = span.town;
    doc.frame.mapExtentMeters = Math.min(doc.frame.extentMeters, span.town * frameScale);
  }
  doc.recipe.seed = seed;
  doc.context.historicalPeriod = period;
  doc.context.targetPopulation = settings.population?.targetPopulation ?? descriptor?.burg.population ?? 5000;
  // Every requested setting is kept with the city, including those meshless cannot generate yet.
  const { descriptor: _descriptor, ...requested } = settings;
  // Saved as plain JSON: a setting cleared to undefined (uniform heights, no limit) is simply absent.
  doc.context.requestedSettings = JSON.parse(JSON.stringify(requested));
  if (native) {
    // Whole-cell admission leaves a partial-cell rim in mesh first. The continuous
    // site reserves one third of the same street-cell width as its boundary margin.
    // A walled town's frame is its own: two and a half wall diameters, so the roadside beyond the gates has room to
    // grow out along the approaches without the mesh map's preset (too tight at tiny, needlessly wide at small).
    doc.frame.extentMeters = ownFrame
      ? doc.frame.extentMeters
      : Math.max(input.frame.extentMeters, frame.extentMeters, doc.frame.extentMeters);
    doc.site!.id = "standalone-ce-site";
    // Before the fortress routes and the civic centre are laid on the approaches.
    applyRelief(town, doc, civicLand);
    // A bastioned town replaces the approach roads with the fortress routes, so it comes before the civic
    // centre that takes its access from them (P4c).
    if (settings.townFortification && !village) {
      const fortified = fortifyVectorInput(doc, settings, seed);
      if ("failure" in fortified) throw new Error(fortified.failure);
      doc = fortified.document;
    }
    if (civic && civicCentre) seedVectorCivicCentre(doc, civicOptions, burial.profile);
  }
  if (!native) {
    applyRelief(town, doc, civicLand);
    // An FMG city or a synthesized site takes its civic centre where its roads and water leave room (P9d).
    if (civic && civicCentre) seedVectorCivicCentre(doc, civicOptions, burial.profile);
  }
  if (patches && civicLand) {
    const centre = doc.site!.center;
    doc.context.townPlan = {
      kind: "patches",
      radiusMeters: Math.max(
        ...doc.site!.domain.flatMap(d => d.outer.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])))
      ),
      civic: {
        plaza: !!civicOptions.plaza,
        temple: !!civicOptions.temple,
        burial: civicOptions.burial,
        ...("capital" in civicOptions && civicOptions.capital ? { capital: true } : {}),
        ...("palace" in civicOptions && civicOptions.palace ? { palace: true } : {})
      }
    };
  }
  return doc;
}
