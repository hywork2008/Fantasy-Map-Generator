/** The 3D forest's limits by quality tier: kept apart from the forest meshes so editor panels can list them without
 * loading the 3D code. */
export const FOREST_3D_BUDGET = {
  light: { trees: 2000, triangles: 100000, calls: 64, shadowTriangles: 0 },
  standard: { trees: 8000, triangles: 300000, calls: 128, shadowTriangles: 50000 },
  high: { trees: 20000, triangles: 800000, calls: 256, shadowTriangles: 150000 }
} as const;
