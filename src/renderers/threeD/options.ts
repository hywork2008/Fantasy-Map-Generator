/** Settings of the 3D views, kept while the view is closed; the 3D options dialog edits them through the renderer. */
export interface ThreeDOptions {
  scale: number;
  lightness: number;
  shadow: number;
  sun: { x: number; y: number; z: number };
  rotateMesh: number;
  rotateGlobe: number;
  skyColor: string;
  waterColor: string;
  sunColor: string;
  extendedWater: number;
  labels3d: number;
  wireframe: number;
  resolution: number;
  resolutionScale: number;
  subdivide: number;
  erosion: boolean;
  erosionDetail: number;
  erosionStrength: number;
  erosionRiverDepth: number;
  erosionOctaves: number;
  satellite: boolean;
  sceneOnly: boolean;
  nightscapeBeamEnabled: boolean;
  nightscapeBeamReversed: boolean;
  nightscapeRouteGlowEnabled: boolean;
  isOn?: boolean;
  isGlobe?: boolean;
}

export interface TimeOfDayPreset {
  sun: { x: number; y: number; z: number };
  sunColor: string;
  lightness: number;
  skyColor: string;
  waterColor: string;
}

export const DEFAULT_THREE_D_OPTIONS: Readonly<ThreeDOptions> = {
  scale: 50,
  lightness: 0.6,
  shadow: 0.5,
  sun: { x: 100, y: 800, z: 1000 },
  rotateMesh: 0,
  rotateGlobe: 0.5,
  skyColor: "#9ecef5",
  waterColor: "#466eab",
  sunColor: "#cccccc",
  extendedWater: 0,
  labels3d: 0,
  wireframe: 0,
  resolution: 2,
  resolutionScale: 2048,
  subdivide: 0,
  erosion: false,
  // Erosion also runs a CPU river-bed correction pass. Start at a density that remains
  // responsive with the hybrid Deck context alive; higher densities remain available in 3D
  // options for users who need them.
  erosionDetail: 512,
  erosionStrength: 30,
  erosionRiverDepth: 10,
  erosionOctaves: 2,
  satellite: false,
  sceneOnly: false,
  nightscapeBeamEnabled: true,
  nightscapeBeamReversed: false,
  nightscapeRouteGlowEnabled: false
};

export const TIME_OF_DAY_PRESETS: Record<string, TimeOfDayPreset> = {
  dawn: {
    sun: { x: -500, y: 400, z: 800 },
    sunColor: "#ff9a56",
    lightness: 0.4,
    skyColor: "#ffccaa",
    waterColor: "#2d4d6b"
  },
  noon: {
    sun: { x: 100, y: 800, z: 1000 },
    sunColor: "#cccccc",
    lightness: 0.6,
    skyColor: "#9ecef5",
    waterColor: "#466eab"
  },
  evening: {
    sun: { x: 500, y: 400, z: 800 },
    sunColor: "#ff6b35",
    lightness: 0.5,
    skyColor: "#ff8c42",
    waterColor: "#1e3a52"
  },
  night: {
    sun: { x: 0, y: -500, z: 1000 },
    sunColor: "#4a5568",
    lightness: 0.2,
    skyColor: "#1a1a2e",
    waterColor: "#0f1419"
  }
};
