import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { treeQualityAtDistance } from "@/buildings/landscape/treeQuality";
import { createLandscapeTree, type TreeSpecies } from "@/buildings/landscape/trees";
import { adoptedTree, CE_ADOPTION, drawableTree, sceneVariants } from "@/city3d/adoption";
import { createForestTreeDetails, type ForestTreeSite } from "./forestTreeDetails";
import { createForestTreeTiles } from "./forestTreeTiles";

it("limits simultaneously selected species, evicts inactive prototypes and admits species from later views", () => {
  const parent = new THREE.Group();
  const details = createForestTreeDetails(parent);
  const geometry = new THREE.BoxGeometry(1, 10, 1);
  const material = new THREE.MeshLambertMaterial();
  const base = new THREE.InstancedMesh(geometry, material, 5);
  const species: TreeSpecies[] = [
    "mediterranean_cypress",
    "oriental_evergreen",
    "sacred_bodhi_and_fig",
    "peaceful_willow",
    "sacred_yew"
  ];
  const sites = species.map((species, index): ForestTreeSite => {
    base.setMatrixAt(index, new THREE.Matrix4().makeScale(3, 1, 3));
    return { id: String(index), point: [0, 0], radius: 3, size: 1, species, mesh: base, index };
  });
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
  camera.position.set(0, 5, 70);
  camera.lookAt(0, 5, 0);
  const budget = { triangles: Infinity, calls: Infinity, shadowTriangles: 0 };
  try {
    const first = details.update(camera, 720, sites, budget);
    expect(first.trees).toBe(4);
    expect(first.species).not.toContain("sacred_yew");
    const firstMesh = parent
      .getObjectByName("forest-bv-trees")!
      .children.find(
        object =>
          object instanceof THREE.InstancedMesh &&
          object.count > 0 &&
          object.userData.forestSpecies === "mediterranean_cypress"
      ) as THREE.InstancedMesh;
    expect(firstMesh).toBeDefined();
    const freedGeometry = vi.spyOn(firstMesh.geometry, "dispose");
    const freedInstance = vi.spyOn(firstMesh, "dispose");
    details.reset();
    expect(details.update(camera, 720, sites.slice(4), budget).species).toEqual(["sacred_yew"]);
    expect(freedGeometry).toHaveBeenCalledOnce();
    expect(freedInstance).toHaveBeenCalledOnce();
    expect(firstMesh.parent).toBeNull();
    details.reset();
    expect(details.update(camera, 720, sites.slice(0, 1), budget).species).toEqual(["mediterranean_cypress"]);
    expect(parent.getObjectByName(firstMesh.name)).not.toBe(firstMesh);
    details.dispose();
    expect(freedGeometry).toHaveBeenCalledOnce();
    expect(freedInstance).toHaveBeenCalledOnce();
  } finally {
    details.dispose();
    base.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it("prioritizes an on-screen crown over a closer off-screen tree and restores its base instance", () => {
  const parent = new THREE.Group(),
    details = createForestTreeDetails(parent);
  const geometry = new THREE.BoxGeometry(1, 10, 1),
    material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 2);
  parent.add(mesh);
  const matrices = [
    new THREE.Matrix4().makeScale(3, 1, 3).setPosition(5, 0, 26),
    new THREE.Matrix4().makeScale(3, 1, 3)
  ];
  matrices.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
  });
  const sites: ForestTreeSite[] = matrices.map((m, index) => ({
    id: String(index),
    point: [m.elements[12], -m.elements[14]],
    radius: 3,
    size: 1,
    species: "sacred_yew",
    mesh,
    index
  }));
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  camera.position.set(0, 7, 30);
  camera.lookAt(0, 7, 0);
  camera.updateMatrixWorld(true);
  const source = createLandscapeTree("sacred_yew");
  let triangles = 0;
  source.group.traverse(o => {
    if (o instanceof THREE.Mesh)
      triangles += (o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3;
  });
  source.dispose();
  const result = details.update(camera, 720, sites, { triangles, calls: 2, shadowTriangles: 0 });
  expect(result.trees).toBe(1);
  const first = new THREE.Matrix4(),
    second = new THREE.Matrix4();
  mesh.getMatrixAt(0, first);
  mesh.getMatrixAt(1, second);
  expect(first.elements).toEqual(matrices[0].elements);
  expect(new THREE.Vector3().setFromMatrixScale(second).length()).toBe(0);
  details.reset();
  mesh.getMatrixAt(1, second);
  expect(second.elements).toEqual(matrices[1].elements);
  details.dispose();
  geometry.dispose();
  material.dispose();
  mesh.dispose();
});

it("grows full-detail instance buffers without losing transforms or leaking shared geometry", () => {
  const group = new THREE.Group();
  const details = createForestTreeDetails(group);
  const geometry = new THREE.BoxGeometry(1, 10, 1);
  const material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 40);
  const sites: ForestTreeSite[] = Array.from({ length: 40 }, (_, index) => {
    mesh.setMatrixAt(index, new THREE.Matrix4().makeTranslation(index * 0.1, 0, 0));
    return { id: String(index), point: [index * 0.1, 0], radius: 3, size: 1, species: "garden_parkland", mesh, index };
  });
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 20000);
  camera.position.set(0, 10000, 1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const budget = { triangles: Infinity, calls: Infinity, shadowTriangles: Infinity };
  expect(details.update(camera, 720, sites.slice(0, 20), budget, false).trees).toBe(20);
  const old = group.getObjectByName("forest-bv-garden_parkland-ultra-shadow") as THREE.InstancedMesh;
  let freed = 0;
  old.geometry.addEventListener("dispose", () => freed++);
  details.reset();
  expect(details.update(camera, 720, sites, budget, false).trees).toBe(40);
  const grown = group.getObjectByName("forest-bv-garden_parkland-ultra-shadow") as THREE.InstancedMesh;
  expect(grown).not.toBe(old);
  expect(grown.geometry).toBe(old.geometry);
  expect(grown.count).toBe(40);
  expect(grown.instanceMatrix.count).toBeGreaterThanOrEqual(40);
  expect(freed).toBe(0);
  details.reset();
  const restored = new THREE.Matrix4();
  mesh.getMatrixAt(39, restored);
  expect(restored.elements[12]).toBeCloseTo(3.9);
  details.dispose();
  details.dispose();
  expect(freed).toBe(1);
  geometry.dispose();
  material.dispose();
  mesh.dispose();
});

it("switches an adopted medium variant without reusing the previous author's cached model", () => {
  const group = new THREE.Group();
  const details = createForestTreeDetails(group);
  const geometry = new THREE.BoxGeometry(1, 10, 1);
  const material = new THREE.MeshLambertMaterial();
  const base = new THREE.InstancedMesh(geometry, material, 1);
  base.setMatrixAt(0, new THREE.Matrix4().makeScale(3, 1, 3));
  const site: ForestTreeSite = {
    id: "lime",
    point: [0, 0],
    radius: 3,
    size: 1,
    species: "garden_parkland",
    mesh: base,
    index: 0
  };
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  camera.position.set(0, 5, 200);
  camera.lookAt(0, 5, 0);
  const budget = { triangles: Infinity, calls: Infinity, shadowTriangles: 0 };
  const adoption = CE_ADOPTION["tree.garden-parkland"].medium;
  const original = adoption.variant;
  try {
    expect(details.update(camera, 720, [site], budget).tiers.medium).toBe(1);
    // Without a renderer the adopted model is not loaded, so its stand-in by another author is drawn.
    expect(sceneVariants(group)).toEqual([drawableTree("garden_parkland", "medium").variant.id]);
    adoption.variant = "tree.garden-parkland@medium#codex-gpt-6.1-sol";
    details.reset();
    expect(details.update(camera, 720, [site], budget).tiers.medium).toBe(1);
    expect(sceneVariants(group)).toEqual([adoption.variant]);
  } finally {
    adoption.variant = original;
    details.dispose();
    base.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it("keeps the exact distance tier for every lime despite size variation, geometry budgets and the old 256-tree cap", () => {
  const group = new THREE.Group();
  const details = createForestTreeDetails(group);
  const geometry = new THREE.BoxGeometry(1, 10, 1);
  const material = new THREE.MeshLambertMaterial();
  const base = new THREE.InstancedMesh(geometry, material, 270);
  const sites: ForestTreeSite[] = Array.from({ length: 270 }, (_, index) => {
    const size = index % 2 ? 0.8 : 1.2;
    base.setMatrixAt(index, new THREE.Matrix4().makeScale(3, size, 3).setPosition(index * 0.001, 0, 0));
    return {
      id: String(index),
      point: [index * 0.001, 0],
      radius: 3,
      size,
      species: "garden_parkland",
      mesh: base,
      index
    };
  });
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
  try {
    for (const [distance, tier] of [
      [35, "ultra"],
      [70, "high"],
      [200, "medium"],
      [500, "low"],
      [35, "ultra"]
    ] as const) {
      details.reset();
      camera.position.set(0, 5, distance);
      camera.lookAt(0, 5, 0);
      const stats = details.update(camera, 720, sites, { triangles: 1, calls: 0, shadowTriangles: 0 });
      expect(stats.trees).toBe(270);
      expect(stats.tiers[tier]).toBe(270);
      expect(stats.shadowTriangles).toBe(0);
    }
  } finally {
    details.dispose();
    base.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it.each(["kapok", "red_mangrove"] as const)(
  "preserves the %s ground datum and buried roots while fitting every adopted tier",
  species => {
    const group = new THREE.Group();
    const details = createForestTreeDetails(group);
    const geometry = new THREE.BoxGeometry(1, 10, 1);
    const material = new THREE.MeshLambertMaterial();
    const base = new THREE.InstancedMesh(geometry, material, 1);
    base.setMatrixAt(0, new THREE.Matrix4());
    const site: ForestTreeSite = { id: "rooted", point: [0, 0], radius: 1, size: 1, species, mesh: base, index: 0 };
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
    try {
      for (const [distance, quality] of [
        [35, "ultra"],
        [70, "high"],
        [200, "medium"],
        [500, "low"]
      ] as const) {
        details.reset();
        camera.position.set(0, 5, distance);
        camera.lookAt(0, 5, 0);
        const source =
          quality === "low" ? adoptedTree(species, quality).create() : createLandscapeTree(species, quality);
        const bounds = new THREE.Box3().setFromObject(source.group),
          // A shell stands for a crown whose ragged edge reaches further, so it states that size.
          extent = source.pickables[0].geometry.userData.treeExtent as { height: number } | undefined,
          height = extent?.height ?? bounds.max.y;
        source.dispose();
        expect(
          details.update(camera, 720, [site], { triangles: Infinity, calls: Infinity, shadowTriangles: 0 }).trees
        ).toBe(1);
        const model = group.getObjectByName(`forest-bv-${species}-${quality}-plain`) as THREE.InstancedMesh;
        model.geometry.computeBoundingBox();
        const fitted = model.geometry.boundingBox!;
        expect(fitted.max.y).toBeCloseTo((bounds.max.y * 10) / height, 5);
        expect(fitted.min.y).toBeCloseTo((bounds.min.y * 10) / height, 5);
        expect(fitted.min.y).toBeLessThan(0);
      }
    } finally {
      details.dispose();
      base.dispose();
      geometry.dispose();
      material.dispose();
    }
  }
);

describe("tile selection", () => {
  const budget = { triangles: Infinity, calls: Infinity, shadowTriangles: 0 };
  /** Rows of limes on a square field, as one generic mesh. */
  function field(side: number, spacing: number, species: TreeSpecies = "garden_parkland") {
    const geometry = new THREE.BoxGeometry(1, 10, 1),
      material = new THREE.MeshLambertMaterial();
    const mesh = new THREE.InstancedMesh(geometry, material, side * side);
    const sites = Array.from({ length: side * side }, (_, index): ForestTreeSite => {
      const x = (index % side) * spacing,
        z = -Math.floor(index / side) * spacing;
      mesh.setMatrixAt(index, new THREE.Matrix4().makeScale(3, 1, 3).setPosition(x, 0, z));
      return { id: String(index), point: [x, -z], radius: 3, size: 1, species, mesh, index };
    });
    const free = () => {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    };
    return { mesh, sites, free };
  }
  function drawn(group: THREE.Group) {
    const tiers = new Map<string, string>();
    group.traverseVisible(object => {
      if (!(object instanceof THREE.InstancedMesh) || !object.name.startsWith("forest-bv-")) return;
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix);
        const key = `${matrix.elements[12]},${matrix.elements[14]}`;
        expect(tiers.has(key)).toBe(false);
        tiers.set(key, object.userData.treeQuality);
      }
    });
    return tiers;
  }
  /** What a visit to every single tree selects. */
  function expected(sites: readonly ForestTreeSite[], camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    const tiers = new Map<string, string>();
    for (const { point } of sites) {
      const center = new THREE.Vector3(point[0], 5, -point[1]);
      if (frustum.intersectsSphere(new THREE.Sphere(center, Math.hypot(3, 5))))
        tiers.set(`${point[0]},${-point[1]}`, treeQualityAtDistance(camera.position.distanceTo(center)));
    }
    return tiers;
  }

  it("matches a tree-by-tree selection for tiles in one band, across bands and cut by the view", () => {
    const { sites, free } = field(40, 16);
    const group = new THREE.Group(),
      details = createForestTreeDetails(group);
    const tiles = createForestTreeTiles(sites);
    const camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 5000);
    try {
      for (const [position, target] of [
        [
          [320, 1200, -320],
          [320, 0, -321]
        ],
        [
          [320, 12, 40],
          [320, 4, -300]
        ],
        [
          [322, 12, 40],
          [322, 4, -300]
        ],
        [
          [100, 6, -100],
          [600, 6, -500]
        ],
        [
          [320, 90, -100],
          [320, 0, -320]
        ]
      ]) {
        camera.position.fromArray(position);
        camera.lookAt(new THREE.Vector3().fromArray(target));
        details.reset();
        const stats = details.update(camera, 720, tiles, budget);
        const wanted = expected(sites, camera);
        expect(wanted.size).toBeGreaterThan(0);
        expect(drawn(group)).toEqual(wanted);
        expect(stats.trees).toBe(wanted.size);
      }
    } finally {
      details.dispose();
      free();
    }
  });

  it("casts shadows from the nearest trees that fit the budget and keeps every tree once", () => {
    const { sites, free } = field(20, 16);
    const group = new THREE.Group(),
      details = createForestTreeDetails(group);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    camera.position.set(150, 900, 700);
    camera.lookAt(150, 0, -150);
    try {
      const tiles = createForestTreeTiles(sites);
      const all = details.update(camera, 720, tiles, budget);
      expect(all.tiers.low).toBe(400);
      details.reset();
      const each = all.triangles / all.trees;
      const stats = details.update(camera, 720, tiles, { ...budget, shadowTriangles: each * 30.5 });
      expect(stats.shadowTriangles).toBe(each * 30);
      const center = new THREE.Vector3();
      const nearest = sites
        .map(({ id, point }) => {
          center.set(point[0], 5, -point[1]);
          const distance = camera.position.distanceTo(center);
          const { x, y } = center.project(camera);
          return { id, rank: distance * (1 + 0.15 * (x * x + y * y)) };
        })
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 30);
      expect(
        stats.shadowKey
          .split("|")
          .map(key => key.split(":")[0])
          .sort()
      ).toEqual(nearest.map(({ id }) => id).sort());
      expect(drawn(group).size).toBe(400);
    } finally {
      details.dispose();
      free();
    }
  });

  it("uploads nothing while the visible tiles keep their tiers, and only the changed end otherwise", () => {
    const { sites, free } = field(20, 16);
    const group = new THREE.Group(),
      details = createForestTreeDetails(group);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    const look = (x: number, y: number) => {
      camera.position.set(x, y, -150);
      camera.lookAt(x, 0, -151);
      details.reset();
      return details.update(camera, 720, tiles, budget);
    };
    const tiles = createForestTreeTiles(sites);
    try {
      look(150, 1000);
      const mesh = group.getObjectByName("forest-bv-garden_parkland-low-plain") as THREE.InstancedMesh;
      const { version } = mesh.instanceMatrix;
      mesh.instanceMatrix.clearUpdateRanges(); // As the renderer does after an upload.
      expect(look(152, 1001).trees).toBe(400);
      expect(mesh.count).toBe(400);
      expect(mesh.instanceMatrix.version).toBe(version);
      // A view that cuts the field keeps the whole tiles in front of the buffer.
      const cut = look(320, 420);
      expect(cut.trees).toBeLessThan(400);
      expect(drawn(group)).toEqual(expected(sites, camera));
    } finally {
      details.dispose();
      free();
    }
  });

  it("masks and restores the drawn generic mesh, and leaves an undrawn one alone", () => {
    const { mesh, sites, free } = field(4, 10, "sacred_yew");
    const group = new THREE.Group(),
      details = createForestTreeDetails(group);
    group.add(mesh);
    const original = mesh.instanceMatrix.array.slice();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    camera.position.set(15, 30, 60);
    camera.lookAt(15, 0, -15);
    const tiles = createForestTreeTiles(sites);
    try {
      expect(details.update(camera, 720, tiles, budget).trees).toBe(16);
      for (let i = 0; i < 16; i++) expect(mesh.instanceMatrix.array[i * 16]).toBe(0);
      details.reset();
      expect(mesh.instanceMatrix.array).toEqual(original);
      mesh.visible = false;
      expect(details.update(camera, 720, tiles, budget).trees).toBe(16);
      expect(mesh.instanceMatrix.array).toEqual(original);
    } finally {
      details.dispose();
      free();
    }
  });
});
