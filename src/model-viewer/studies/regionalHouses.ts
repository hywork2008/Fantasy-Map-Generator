import { BUILDING_APPEARANCE_PROFILES } from "@/buildings/appearance/types";
import { createEarthenHouses, EARTHEN_HOUSES } from "@/buildings/houses/earthenHouses";
import { createKitHouseSamples, KIT_HOUSES } from "@/buildings/houses/kitHouses";
import { createPolygonHouses, POLYGON_HOUSES } from "@/buildings/houses/polygonHouses";
import {
  createRegionalHouses,
  REGIONAL_HOUSES,
  type RegionalHouseProfile,
  regionalHouseNote
} from "@/buildings/houses/regionalHouses";
import { meshProjection } from "@/buildings/meshProjection";
import { buildingAppearancePreview } from "@/city-editor/generators/buildingAppearancePreview";
import { createTownBuildingDetails } from "@/city3d/three/buildingDetails";
import { createCityMassing } from "@/city3d/three/cityMeshes";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact, label } from "../page/facts";
import type { Point } from "../stage/viewerStage";
import type { Viewer } from "./studyView";

const TITLES = ["Front elevation", "Roof plan"] as const;
/** Width, depth and height of the row of sample houses. */
const ROW_SIZE: Point = [24, 10, 10];

export function addRegionalHouses(viewer: Viewer): void {
  const houses = viewer.catalogue.category("CE regional houses");
  addEarthenHouses(viewer, houses);
  addPolygonHouses(viewer, houses);
  for (const profile of BUILDING_APPEARANCE_PROFILES)
    if (profile !== "legacy") addRegionalProfile(viewer, houses, profile);
}

function showRow({ stage, view }: Viewer, model: CityStructureMeshes, camera?: Point, target?: Point): void {
  view.show(model, true);
  stage.frame(ROW_SIZE);
  if (camera && target) stage.aim(camera, target);
  view.plans(meshProjection(model, "side"), meshProjection(model, "top"));
}

function addEarthenHouses(viewer: Viewer, houses: HTMLElement): void {
  const { authors, view } = viewer;
  const id = "regional-earthen-flat";
  // Kept from the original page: opening these houses leaves the list's marks as they are.
  const show = () => {
    view.begin({ titles: TITLES });
    authors.showQuality(true);
    const quality = authors.quality;
    view.compare({ path: "earthen", quality });
    showRow(viewer, createEarthenHouses(quality), [15, 12, 22], [0, 4, 0]);
    view.appendFacts(
      fact("Quality", quality === "high" ? "High" : "Low — facade courses, joinery, beam ends and drains omitted"),
      fact(
        "Envelope",
        "One to three storeys, including a trapezoidal lot; walls retain the CE footprint and floor heights"
      ),
      fact("Construction", EARTHEN_HOUSES.note),
      fact("CE placement", "Automatic for supported mudbrick, flat-roof residential, retail, craft and storage lots"),
      fact("Omitted", "Interiors and roof access")
    );
  };
  viewer.catalogue.button(houses, id, "Earthen flat-roof houses").addEventListener("click", show);
  authors.register(id, { author: EARTHEN_HOUSES.author, primary: true, quality: true, show });
}

function addPolygonHouses(viewer: Viewer, houses: HTMLElement): void {
  const { authors, view } = viewer;
  const id = "regional-polygon";
  // As with the earthen houses, the list's marks stay as they are.
  const show = () => {
    view.begin({ titles: TITLES });
    authors.showQuality(true);
    const quality = authors.quality;
    // On the first click the author list still belongs to the previous model; the kit house is the primary author.
    const kit = authors.selectedId !== id || authors.author !== POLYGON_HOUSES.author;
    view.compare({ path: kit ? "polygon-kit" : "polygon", quality });
    showRow(viewer, kit ? createKitHouseSamples(quality) : createPolygonHouses(quality), [15, 12, 22], [0, 4, 0]);
    view.appendFacts(
      fact("Quality", quality === "high" ? "High" : "Low — joinery and roof courses omitted"),
      fact("Construction", kit ? KIT_HOUSES.note : POLYGON_HOUSES.note),
      fact("CE adoption", kit ? "Adopted" : "Not adopted"),
      fact("Envelope", "2.4 m narrow gable, trapezoidal hip and concave flat-roof houses"),
      fact("CE placement", "Automatic when a supported domestic lot cannot fit the rectangular regional model"),
      fact("Omitted", "Interiors")
    );
  };
  viewer.catalogue.button(houses, id, "Polygonal and narrow houses").addEventListener("click", show);
  authors.register(id, {
    author: KIT_HOUSES.author,
    authors: [KIT_HOUSES.author, POLYGON_HOUSES.author],
    primary: true,
    quality: true,
    show
  });
}

/** One culture's houses: CE's shared massing on click, and the detailed edition in the author menu. */
function addRegionalProfile(viewer: Viewer, houses: HTMLElement, profile: RegionalHouseProfile): void {
  const { view } = viewer;
  const id = `regional-${profile}`;
  const button = viewer.catalogue.button(houses, id, label(profile));
  button.dataset.appearanceProfile = profile;
  button.addEventListener("click", () => {
    view.begin({ button, titles: TITLES });
    const lots = buildingAppearancePreview(profile);
    const model = createCityMassing(lots);
    view.displayed.showDetails(createTownBuildingDetails(lots));
    showRow(viewer, model);
    view.appendFacts(
      fact("Profile", label(profile)),
      fact("Roof coverings", [...new Set(lots.map(lot => lot.massing!.roof.material))].join(", ")),
      fact(
        "Construction",
        "CE shared massing and regional colors; no separate detailed model.",
        "Vernacular architecture"
      )
    );
  });
  viewer.authors.register(id, { author: REGIONAL_HOUSES.author, show: () => showDetailedProfile(viewer, profile) });
}

function showDetailedProfile(viewer: Viewer, profile: RegionalHouseProfile): void {
  const { authors, view } = viewer;
  view.begin({ titles: TITLES });
  authors.showQuality(true);
  const quality = authors.quality;
  view.compare({ path: `regional:${profile}`, quality });
  showRow(viewer, createRegionalHouses(profile, quality), [12, 8, 17], [0, 3.5, 0]);
  const { width, depth, ground, upper, pitchDeg } = REGIONAL_HOUSES;
  view.appendFacts(
    fact("Profile", label(profile)),
    fact(
      "Quality",
      quality === "high" ? "High" : "Low — frame studs, cladding, mouldings, roof courses and props omitted"
    ),
    fact(
      "Envelope",
      `${width} × ${depth} m lots, ${ground} + ${upper} m storeys, ${pitchDeg}° gable — same as the CE massing`
    ),
    fact("Construction", regionalHouseNote(profile), "Vernacular architecture"),
    fact("Omitted", "Interiors, outbuildings, signage and weathering")
  );
}
