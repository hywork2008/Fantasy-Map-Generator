import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { commerceReservations } from "./commerceWorks";
import { defenseReservations } from "./defense";
import { ferryReservations } from "./ferry";
import { forestReservations } from "./forest";
import { castleOutpostReserve } from "./generation/castleOutposts";
import { guildReservations } from "./guild";
import { harborReservations } from "./harbor";
import { innReservations } from "./inn";
import { openLandmarkReservations } from "./landmark";
import { monasteryReservations } from "./monastery";
import { sogamaeReservations } from "./sogamaeGround";
import { watermillReservations } from "./watermill";
/** Reserved feature land a farm track may still cross: everything but the fields and woods. */
export const builtFeatureReservations = (doc: VectorCityDocument) => [
  ...Object.values(doc.environment?.features ?? {}).map(f => f.boundary),
  // The scattered castle's outposts on its way up (scattered castle §5.3).
  ...castleOutpostReserve(doc),
  ...Object.values(doc.environment?.defenses ?? {}).flatMap(defenseReservations),
  ...(doc.environment?.harbor ? harborReservations(doc.environment.harbor) : []),
  ...Object.values(doc.environment?.ferries ?? {}).flatMap(ferryReservations),
  ...Object.values(doc.environment?.monasteries ?? {}).flatMap(monasteryReservations),
  ...guildReservations(doc),
  ...innReservations(doc),
  ...commerceReservations(doc),
  ...watermillReservations(doc),
  ...openLandmarkReservations(doc),
  ...sogamaeReservations(doc),
  ...(doc.environment?.landscape
    ? [
        ...doc.environment.landscape.parks.flatMap(p => p.lawns),
        ...doc.environment.landscape.cemeteries.map(c => ({ outer: c.boundary, holes: [] }))
      ]
    : [])
];
export const featureReservations = (doc: VectorCityDocument) => [
  ...Object.values(doc.environment?.features ?? {}).map(f => f.boundary),
  ...castleOutpostReserve(doc),
  ...Object.values(doc.environment?.defenses ?? {}).flatMap(defenseReservations),
  ...(doc.environment?.harbor ? harborReservations(doc.environment.harbor) : []),
  ...Object.values(doc.environment?.ferries ?? {}).flatMap(ferryReservations),
  ...Object.values(doc.environment?.monasteries ?? {}).flatMap(monasteryReservations),
  ...guildReservations(doc),
  ...innReservations(doc),
  ...commerceReservations(doc),
  ...watermillReservations(doc),
  ...openLandmarkReservations(doc),
  ...sogamaeReservations(doc),
  ...forestReservations(doc),
  ...(doc.environment?.landscape
    ? [
        ...doc.environment.landscape.parks.flatMap(p => p.lawns),
        ...doc.environment.landscape.farms.map(f => f.polygon),
        ...doc.environment.landscape.cemeteries.map(c => ({ outer: c.boundary, holes: [] }))
      ]
    : [])
];
