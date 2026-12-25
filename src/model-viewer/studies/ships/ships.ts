import type { Viewer } from "../studyView";
import { addFordCarrier } from "./fordCarrier";
import { addGalleon } from "./galleon";
import { addGalley } from "./galley";
import { addMerchantSailingShip } from "./merchantSailingShips";
import { addRiverBoatsAndFerries } from "./riverBoatsAndFerries";
import { addShipOfTheLine } from "./shipOfTheLine";
import { addTrireme } from "./trireme";

export function addShips(viewer: Viewer): void {
  const ships = viewer.catalogue.category("Ships");
  addMerchantSailingShip(viewer, ships, "carrack");
  addMerchantSailingShip(viewer, ships, "caravel");
  addGalleon(viewer, ships);
  addShipOfTheLine(viewer, ships);
  addGalley(viewer, ships);
  addTrireme(viewer, ships);
  addFordCarrier(viewer, ships);
  addMerchantSailingShip(viewer, ships, "sloop");
  addRiverBoatsAndFerries(viewer, ships);
}
