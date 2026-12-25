/**
 * Map markers: the points of interest and their notes.
 *
 * This file is the public entry and keeps what the markers share between calls; the table of kinds, the
 * placement and the kinds themselves are in `markers/`.
 */

import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import type { MarkerConfig } from "@/types/MarkerConfig";
import type { Marker } from "@/types/models";
import type { WorldState } from "@/types/WorldState";
import { last } from "@/utils";
import type { MarkerHost } from "./markers/markerHost";
import { addMarker, placeMarkerTypes } from "./markers/markerPlacement";
import { createDefaultMarkerConfig } from "./markers/markerTypes";

class MarkersModule implements MarkerHost {
  worldContext: WorldContext = worldContext;
  viewContext: Readonly<ViewContext> = viewContext;
  appServices: AppServices = appServices;
  private config: MarkerConfig[];
  occupied: boolean[];

  constructor() {
    this.config = createDefaultMarkerConfig(this);
    this.occupied = [];
  }

  getConfig() {
    return this.config;
  }

  setConfig(newConfig: MarkerConfig[]) {
    this.config = newConfig;
  }

  generate(
    worldContext: WorldContext,
    viewContext: Readonly<ViewContext>,
    appServices: AppServices,
    state: WorldState
  ) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    const { pack } = state;
    this.config = createDefaultMarkerConfig(this);
    if (!pack.markers) pack.markers = [];
    else
      pack.markers.forEach(m => {
        this.occupied[m.cell] = true;
      });
    placeMarkerTypes(this, this.config);
  }

  regenerate() {
    const { pack, notes } = this.worldContext;
    pack.markers = pack.markers.filter(({ i, lock, cell, type }) => {
      // Preserve fantasy system markers owned by Threats / Dungeons generators.
      if (lock || type === "monster" || type === "dungeon-site") {
        this.occupied[cell] = true;
        return true;
      }
      const id = `marker${i}`;
      const index = notes.findIndex(note => note.id === id);
      if (index !== -1) notes.splice(index, 1);
      return false;
    });

    placeMarkerTypes(this, this.config);
  }

  add(marker: Marker) {
    const { pack } = this.worldContext;
    const base = this.config.find(c => c.type === marker.type);
    if (base) {
      const { icon, type, dx, dy, px } = base;
      marker = addMarker(this, { icon, type, dx, dy, px }, marker)!;
      base.add(`marker${marker.i}`, marker.cell);
      return marker;
    }

    const i = last(pack.markers)?.i + 1 || 0;
    pack.markers.push({ ...marker, i });
    this.occupied[marker.cell] = true;
    return { ...marker, i };
  }

  deleteMarker(markerId: number) {
    const noteId = `marker${markerId}`;
    this.worldContext.notes = this.worldContext.notes.filter(note => note.id !== noteId);
    this.worldContext.pack.markers = this.worldContext.pack.markers.filter(m => m.i !== markerId);
  }
}

export const Markers = new MarkersModule();
